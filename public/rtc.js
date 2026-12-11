// Transferts directs entre appareils via WebRTC (canal de données).
// Une connexion par envoi : simple, pas de conflit de négociation.
// Même réseau → connexion locale (rapide). Réseaux différents → connexion
// directe à travers Internet si possible ; sinon l'appelant bascule sur le relais.

const DEFAULT_CHUNK = 64 * 1024;
const MAX_CHUNK = 256 * 1024;
const READ_BLOCK = 4 * 1024 * 1024;
const HIGH_WATER = 8 * 1024 * 1024;
const LOW_WATER = 1 * 1024 * 1024;
const CONNECT_TIMEOUT = 10_000;
const FINISH_TIMEOUT = 120_000;

const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(36).padStart(2, '0')).join('');

export async function detectMode(pc) {
  try {
    const stats = await pc.getStats();
    let pair;
    stats.forEach((r) => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = stats.get(r.selectedCandidatePairId); });
    if (!pair) stats.forEach((r) => { if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r; });
    const l = stats.get(pair.localCandidateId);
    const r = stats.get(pair.remoteCandidateId);
    if (l.candidateType === 'relay' || r.candidateType === 'relay') return 'turn';
    if (l.candidateType === 'host' && r.candidateType === 'host') return 'lan';
    return 'p2p';
  } catch {
    return 'p2p';
  }
}

function waitOpen(dc, pc, timeout) {
  return new Promise((resolve, reject) => {
    if (dc.readyState === 'open') return resolve();
    const t = setTimeout(() => fail(new Error('Connexion directe impossible')), timeout);
    const fail = (e) => { clearTimeout(t); reject(e); };
    dc.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
    dc.addEventListener('close', () => fail(new Error('Canal fermé')), { once: true });
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed') fail(new Error('Connexion directe échouée'));
    });
  });
}

function waitLow(dc) {
  return new Promise((resolve) => {
    const done = () => { dc.removeEventListener('bufferedamountlow', done); dc.removeEventListener('close', done); resolve(); };
    dc.addEventListener('bufferedamountlow', done);
    dc.addEventListener('close', done);
  });
}

// Écriture du fichier reçu : sur disque (OPFS) quand c'est possible, pour
// supporter les gros fichiers sans tout garder en mémoire ; sinon en mémoire.
async function createSink(meta) {
  if (navigator.storage?.getDirectory) {
    try {
      const root = await navigator.storage.getDirectory();
      const fh = await root.getFileHandle('rx-' + rid(), { create: true });
      const w = await fh.createWritable();
      return {
        write: (d) => w.write(d),
        finish: async () => {
          await w.close();
          const file = new File([await fh.getFile()], meta.name, { type: meta.type || '' });
          // Le navigateur peut garder ce fichier par simple référence (dans l'activité, IndexedDB) :
          // son nom permet de ne pas l'effacer tant qu'il y figure.
          file.tossyTemp = fh.name;
          return file;
        },
        abort: () => { w.abort?.().catch(() => {}); root.removeEntry(fh.name).catch(() => {}); },
      };
    } catch { /* repli mémoire */ }
  }
  const parts = [];
  return {
    write: (d) => { parts.push(d); },
    finish: async () => new File(parts, meta.name, { type: meta.type || '' }),
    abort: () => { parts.length = 0; },
  };
}

/** Efface les fichiers reçus temporaires, sauf ceux de `keep` (encore dans l'activité). */
export async function clearTempFiles(keep = new Set()) {
  try {
    const root = await navigator.storage.getDirectory();
    const names = [];
    for await (const name of root.keys()) if (name.startsWith('rx-') && !keep.has(name)) names.push(name);
    for (const name of names) await root.removeEntry(name).catch(() => {});
  } catch { /* pas d'OPFS */ }
}

export async function removeTempFile(name) {
  if (!name || !name.startsWith('rx-')) return;
  try { await (await navigator.storage.getDirectory()).removeEntry(name); } catch { /* déjà effacé */ }
}

/**
 * @param {{getIceServers: () => RTCIceServer[], sendSignal: (to: string, data: any) => void,
 *          onIncoming: (from: string) => ({onStart, onProgress, onFile, onError})}} opts
 */
export function createRtc({ getIceServers, sendSignal, onIncoming }) {
  const sessions = new Map();

  function newSession(sid, pc, handle) {
    const s = { pc, handle, queue: Promise.resolve() };
    sessions.set(sid, s);
    pc.addEventListener('connectionstatechange', () => {
      if (['failed', 'closed'].includes(pc.connectionState)) sessions.delete(sid);
    });
    return s;
  }

  function handleSignal(from, data) {
    if (!data || typeof data.sid !== 'string') return;
    let s = sessions.get(data.sid);
    if (!s) {
      if (data.kind !== 'offer') return;
      s = acceptOffer(from, data.sid);
    }
    // Traitement en série : un candidat ICE ne doit pas passer avant l'offre.
    s.queue = s.queue.then(() => s.handle(data)).catch((e) => console.warn('signal', e));
  }

  // ------------------------------------------------ côté réception
  function acceptOffer(from, sid) {
    const pc = new RTCPeerConnection({ iceServers: getIceServers() });
    pc.onicecandidate = (e) => { if (e.candidate) sendSignal(from, { sid, kind: 'ice', candidate: e.candidate.toJSON() }); };
    const s = newSession(sid, pc, async (d) => {
      if (d.kind === 'offer') {
        await pc.setRemoteDescription(d.sdp);
        await pc.setLocalDescription(await pc.createAnswer());
        sendSignal(from, { sid, kind: 'answer', sdp: pc.localDescription.toJSON() });
      } else if (d.kind === 'ice' && d.candidate) {
        await pc.addIceCandidate(d.candidate).catch(() => {});
      }
    });
    const giveUp = setTimeout(() => { if (!s.gotChannel) { pc.close(); sessions.delete(sid); } }, 30_000);
    pc.ondatachannel = (e) => {
      s.gotChannel = true;
      clearTimeout(giveUp);
      receive(e.channel, pc, onIncoming(from), () => { sessions.delete(sid); setTimeout(() => pc.close(), 500); });
    };
    return s;
  }

  function receive(dc, pc, h, cleanup) {
    dc.binaryType = 'arraybuffer';
    let metas = null;
    let cur = null;
    let chain = Promise.resolve();
    let finished = false;
    const fail = (e) => { if (finished) return; finished = true; cur?.sink?.abort(); h.onError?.(e, cur?.i ?? 0); cleanup(); };

    const reportMode = async () => h.onMode?.(await detectMode(pc));
    if (dc.readyState === 'open') reportMode(); else dc.onopen = reportMode;
    dc.onclose = () => { if (!finished) fail(new Error('Connexion interrompue')); };
    dc.onmessage = (e) => {
      if (typeof e.data === 'string') {
        const m = JSON.parse(e.data);
        if (m.t === 'meta') {
          metas = m.files;
          h.onStart?.(metas);
        } else if (m.t === 'file') {
          const c = { i: m.i, received: 0, sink: null };
          cur = c;
          chain = chain.then(async () => { c.sink = await createSink(metas[c.i]); });
        } else if (m.t === 'end') {
          const c = cur;
          chain = chain.then(async () => {
            const file = await c.sink.finish();
            h.onFile?.(c.i, file);
            dc.send(JSON.stringify({ t: 'got', i: c.i }));
          }).catch(fail);
        } else if (m.t === 'done') {
          finished = true;
          chain.then(cleanup, cleanup);
        }
        return;
      }
      const c = cur;
      if (!c) return;
      c.received += e.data.byteLength;
      h.onProgress?.(c.i, c.received);
      const data = e.data;
      chain = chain.then(() => c.sink.write(data)).catch(fail);
    };
  }

  // ------------------------------------------------ côté envoi
  /**
   * Envoie des fichiers. En cas d'échec, l'erreur porte `.confirmed` : le
   * nombre de fichiers bien reçus (l'appelant peut relayer le reste).
   */
  async function sendFiles(to, files, cb = {}) {
    const sid = rid();
    const pc = new RTCPeerConnection({ iceServers: getIceServers() });
    const dc = pc.createDataChannel('tossy', { ordered: true });
    dc.binaryType = 'arraybuffer';
    pc.onicecandidate = (e) => { if (e.candidate) sendSignal(to, { sid, kind: 'ice', candidate: e.candidate.toJSON() }); };
    newSession(sid, pc, async (d) => {
      if (d.kind === 'answer') await pc.setRemoteDescription(d.sdp);
      else if (d.kind === 'ice' && d.candidate) await pc.addIceCandidate(d.candidate).catch(() => {});
    });

    let confirmed = 0;
    let closed = false;
    let onAllConfirmed = null;
    dc.onclose = () => { closed = true; onAllConfirmed?.(); };
    dc.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      const m = JSON.parse(e.data);
      if (m.t === 'got') {
        confirmed = Math.max(confirmed, m.i + 1);
        cb.onFileDone?.(m.i);
        if (confirmed >= files.length) onAllConfirmed?.();
      }
    };

    try {
      await pc.setLocalDescription(await pc.createOffer());
      sendSignal(to, { sid, kind: 'offer', sdp: pc.localDescription.toJSON() });
      await waitOpen(dc, pc, CONNECT_TIMEOUT);
      cb.onMode?.(await detectMode(pc));

      const max = pc.sctp?.maxMessageSize;
      const chunk = max && max > 0 ? Math.min(max, MAX_CHUNK) : DEFAULT_CHUNK;
      dc.bufferedAmountLowThreshold = LOW_WATER;
      dc.send(JSON.stringify({ t: 'meta', files: files.map((f) => ({ name: f.name, size: f.size, type: f.type })) }));

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        dc.send(JSON.stringify({ t: 'file', i }));
        let off = 0;
        while (off < f.size) {
          const buf = await f.slice(off, off + READ_BLOCK).arrayBuffer();
          for (let p = 0; p < buf.byteLength; p += chunk) {
            if (dc.bufferedAmount > HIGH_WATER) {
              await waitLow(dc);
              cb.onProgress?.(i, Math.max(0, off + p - dc.bufferedAmount));
            }
            if (closed || dc.readyState !== 'open') throw new Error('Connexion interrompue');
            dc.send(new Uint8Array(buf, p, Math.min(chunk, buf.byteLength - p)));
          }
          off += buf.byteLength;
          cb.onProgress?.(i, Math.max(0, off - dc.bufferedAmount));
        }
        dc.send(JSON.stringify({ t: 'end', i }));
      }

      if (confirmed < files.length) {
        await new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(new Error('Pas de confirmation de réception')), FINISH_TIMEOUT);
          onAllConfirmed = () => { clearTimeout(t); confirmed >= files.length ? resolve() : reject(new Error('Connexion interrompue')); };
        });
      }
      dc.send(JSON.stringify({ t: 'done' }));
      return confirmed;
    } catch (e) {
      e.confirmed = confirmed;
      throw e;
    } finally {
      sessions.delete(sid);
      setTimeout(() => { try { dc.close(); pc.close(); } catch { /* déjà fermé */ } }, 1000);
    }
  }

  return { handleSignal, sendFiles };
}
