// Tossy — serveur : fichiers statiques, appairage, signalisation WebRTC
// et relais de secours (dépôt temporaire) quand la connexion directe échoue.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { WebSocketServer } from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const DROPS_DIR = path.join(DATA_DIR, 'drops');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_DROP_BYTES = Number(process.env.MAX_DROP_MB || 4096) * 1024 * 1024;
const DROP_TTL_MS = Number(process.env.DROP_TTL_HOURS || 24) * 3600 * 1000;
const PAIR_CODE_TTL_MS = 10 * 60 * 1000;
const PAIR_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

fs.mkdirSync(DROPS_DIR, { recursive: true });

// ---------------------------------------------------------------- état

/** @type {{groups: Record<string, {devices: Record<string, {name:string, kind:string, lastSeen:number}>}>, drops: Record<string, any>}} */
let state = { groups: {}, drops: {} };
try {
  state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) };
} catch { /* premier lancement */ }

let saveTimer = null;
function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fsp.writeFile(STATE_FILE + '.tmp', JSON.stringify(state))
      .then(() => fsp.rename(STATE_FILE + '.tmp', STATE_FILE))
      .catch((e) => console.error('Sauvegarde impossible :', e.message));
  }, 300);
}

const randomId = (bytes = 16) => crypto.randomBytes(bytes).toString('base64url');
const isId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(s);
const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || 'Appareil';
const cleanKind = (s) => (['phone', 'tablet', 'desktop'].includes(s) ? s : 'desktop');

/** deviceId -> ws */
const clients = new Map();
/** code -> {groupId, issuer, expires} */
const pairCodes = new Map();

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function groupDevices(groupId) {
  const g = state.groups[groupId];
  if (!g) return [];
  return Object.entries(g.devices).map(([id, d]) => {
    const ws = clients.get(id);
    return { id, name: d.name, kind: d.kind, lastSeen: d.lastSeen, online: !!ws && ws.groupId === groupId };
  });
}

function broadcastDevices(groupId) {
  if (!groupId) return;
  const devices = groupDevices(groupId);
  for (const d of devices) if (d.online) send(clients.get(d.id), { type: 'devices', devices });
}

function joinGroup(ws, groupId) {
  const old = ws.groupId;
  if (old && old !== groupId && state.groups[old]) {
    delete state.groups[old].devices[ws.deviceId];
    if (!Object.keys(state.groups[old].devices).length) delete state.groups[old];
    broadcastDevices(old);
  }
  if (!state.groups[groupId]) state.groups[groupId] = { devices: {} };
  state.groups[groupId].devices[ws.deviceId] = { name: ws.name, kind: ws.kind, lastSeen: Date.now() };
  ws.groupId = groupId;
  saveState();
  send(ws, { type: 'group', groupId });
  broadcastDevices(groupId);
  deliverPending(ws);
}

function sameGroup(ws, otherId) {
  return !!ws.groupId && !!state.groups[ws.groupId]?.devices[otherId];
}

function publicDrop(id, d) {
  return { id, kind: d.kind, from: d.from, fromName: d.fromName, name: d.name, size: d.size, mime: d.mime, text: d.text, created: d.created };
}

function deliverPending(ws) {
  for (const [id, d] of Object.entries(state.drops)) {
    if (d.to === ws.deviceId && d.groupId === ws.groupId && !d.deliveredAt) send(ws, { type: 'drop', drop: publicDrop(id, d) });
  }
}

function removeDrop(id) {
  const d = state.drops[id];
  if (!d) return;
  delete state.drops[id];
  if (d.kind === 'file') fsp.rm(path.join(DROPS_DIR, id), { force: true }).catch(() => {});
  saveState();
}

// Nettoyage : dépôts expirés, codes d'appairage périmés, fichiers orphelins.
setInterval(() => {
  const now = Date.now();
  for (const [id, d] of Object.entries(state.drops)) {
    if (now - d.created > DROP_TTL_MS || (d.deliveredAt && now - d.deliveredAt > 10 * 60 * 1000)) removeDrop(id);
  }
  for (const [code, p] of pairCodes) if (p.expires < now) pairCodes.delete(code);
}, 60 * 1000).unref();

for (const f of fs.readdirSync(DROPS_DIR)) {
  if (!state.drops[f]) fs.rmSync(path.join(DROPS_DIR, f), { force: true });
}

// ---------------------------------------------------------------- HTTP

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const STATIC_ALIASES = {
  '/vendor/qrcode.js': path.join(ROOT, 'node_modules', 'qrcode-generator', 'dist', 'qrcode.js'),
};

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function iceServers() {
  const list = [{ urls: (process.env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun.cloudflare.com:3478').split(',') }];
  if (process.env.TURN_URLS) {
    list.push({ urls: process.env.TURN_URLS.split(','), username: process.env.TURN_USERNAME, credential: process.env.TURN_PASSWORD });
  }
  return list;
}

async function serveStatic(req, res, pathname) {
  let file = STATIC_ALIASES[pathname];
  if (!file) {
    if (pathname === '/') pathname = '/index.html';
    file = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(pathname)));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return json(res, 403, { error: 'forbidden' });
  }
  try {
    const st = await fsp.stat(file);
    if (!st.isFile()) throw new Error('not a file');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      ...(pathname === '/sw.js' ? { 'Service-Worker-Allowed': '/' } : {}),
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  } catch {
    json(res, 404, { error: 'not found' });
  }
}

// Dépôt d'un fichier sur le serveur (relais de secours / appareil hors ligne).
async function handleDropUpload(req, res) {
  const groupId = req.headers['x-tossy-group'];
  const from = req.headers['x-tossy-from'];
  const to = req.headers['x-tossy-to'];
  const g = state.groups[groupId];
  if (!isId(groupId) || !g || !g.devices[from] || !g.devices[to]) return json(res, 403, { error: 'Appareils non jumelés' });
  const size = Number(req.headers['content-length']);
  if (!Number.isFinite(size)) return json(res, 411, { error: 'Taille requise' });
  if (size > MAX_DROP_BYTES) return json(res, 413, { error: 'Fichier trop gros pour le relais' });

  let name = 'fichier';
  try { name = decodeURIComponent(req.headers['x-tossy-name'] || 'fichier'); } catch { /* garde le défaut */ }
  name = name.replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 200) || 'fichier';
  const mime = String(req.headers['x-tossy-type'] || 'application/octet-stream').slice(0, 100);

  const id = randomId();
  const dest = path.join(DROPS_DIR, id);
  try {
    await pipeline(req, fs.createWriteStream(dest));
    const written = (await fsp.stat(dest)).size;
    if (written !== size) throw new Error('Transfert incomplet');
  } catch (e) {
    await fsp.rm(dest, { force: true });
    if (!res.headersSent) json(res, 400, { error: e.message });
    return;
  }
  state.drops[id] = { kind: 'file', groupId, from, fromName: g.devices[from].name, to, name, size, mime, created: Date.now() };
  saveState();
  const target = clients.get(to);
  if (target?.groupId === groupId) send(target, { type: 'drop', drop: publicDrop(id, state.drops[id]) });
  json(res, 200, { id, online: !!target });
}

async function handleDropDownload(req, res, id) {
  const d = state.drops[id];
  if (!d || d.kind !== 'file') return json(res, 404, { error: 'Fichier expiré ou déjà récupéré' });
  const file = path.join(DROPS_DIR, id);
  const encoded = encodeURIComponent(d.name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16));
  res.writeHead(200, {
    'Content-Type': d.mime || 'application/octet-stream',
    'Content-Length': d.size,
    'Content-Disposition': `attachment; filename="${d.name.replace(/[^\x20-\x7e]|"/g, '_')}"; filename*=UTF-8''${encoded}`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(file);
  stream.on('error', () => res.destroy());
  res.on('finish', () => {
    if (!state.drops[id]) return;
    state.drops[id].deliveredAt = Date.now(); // supprimé 10 min plus tard (laisse une seconde chance)
    saveState();
    const sender = clients.get(d.from);
    send(sender, { type: 'drop-delivered', id, name: d.name });
  });
  stream.pipe(res);
}

async function onRequest(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/api/health') return json(res, 200, { ok: true, clients: clients.size });
    if (p === '/api/config' && req.method === 'GET') return json(res, 200, { iceServers: iceServers(), maxDropBytes: MAX_DROP_BYTES });
    if (p === '/api/drop' && req.method === 'POST') return await handleDropUpload(req, res);
    const m = p.match(/^\/api\/drop\/([A-Za-z0-9_-]{8,64})$/);
    if (m && (req.method === 'GET' || req.method === 'HEAD')) return await handleDropDownload(req, res, m[1]);
    if (p.startsWith('/api/')) return json(res, 404, { error: 'not found' });
    if (req.method === 'GET' || req.method === 'HEAD') return await serveStatic(req, res, p);
    json(res, 405, { error: 'method not allowed' });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: 'server error' });
  }
}

const server = process.env.TLS_CERT && process.env.TLS_KEY
  ? https.createServer({ cert: fs.readFileSync(process.env.TLS_CERT), key: fs.readFileSync(process.env.TLS_KEY) }, onRequest)
  : http.createServer(onRequest);

// ---------------------------------------------------------------- WebSocket

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw, isBinary) => {
    if (isBinary) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!ws.deviceId && msg.type !== 'hello') return;

    switch (msg.type) {
      case 'hello': {
        if (!isId(msg.deviceId)) return ws.close(4000, 'bad device id');
        const prev = clients.get(msg.deviceId);
        if (prev && prev !== ws) { prev.replaced = true; prev.close(4001, 'replaced'); }
        ws.deviceId = msg.deviceId;
        ws.name = cleanName(msg.name);
        ws.kind = cleanKind(msg.kind);
        clients.set(ws.deviceId, ws);
        send(ws, { type: 'welcome', iceServers: iceServers() });
        const g = isId(msg.groupId) ? state.groups[msg.groupId] : null;
        // Un appareil ne revient dans un groupe que s'il en est membre (un appareil
        // « oublié » ne peut pas revenir). Groupe inconnu = état serveur perdu : on le recrée.
        if (g && g.devices[ws.deviceId]) joinGroup(ws, msg.groupId);
        else if (isId(msg.groupId) && !g) joinGroup(ws, msg.groupId);
        else {
          if (msg.groupId) send(ws, { type: 'group', groupId: null });
          send(ws, { type: 'devices', devices: [] });
        }
        break;
      }

      case 'rename': {
        ws.name = cleanName(msg.name);
        const d = state.groups[ws.groupId]?.devices[ws.deviceId];
        if (d) { d.name = ws.name; saveState(); broadcastDevices(ws.groupId); }
        break;
      }

      case 'pair-create': {
        if (!ws.groupId) joinGroup(ws, randomId());
        let code;
        do {
          code = Array.from(crypto.randomBytes(6), (b) => PAIR_ALPHABET[b % PAIR_ALPHABET.length]).join('');
        } while (pairCodes.has(code));
        const expires = Date.now() + PAIR_CODE_TTL_MS;
        pairCodes.set(code, { groupId: ws.groupId, issuer: ws.deviceId, expires });
        send(ws, { type: 'pair-code', code, expires });
        break;
      }

      case 'pair-redeem': {
        const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        const p = pairCodes.get(code);
        if (!p || p.expires < Date.now() || !state.groups[p.groupId]) {
          send(ws, { type: 'pair-error', error: 'Code invalide ou expiré' });
          break;
        }
        pairCodes.delete(code);
        if (ws.groupId === p.groupId) { send(ws, { type: 'paired', name: null }); break; }
        joinGroup(ws, p.groupId);
        send(ws, { type: 'paired', name: state.groups[p.groupId].devices[p.issuer]?.name || null });
        send(clients.get(p.issuer), { type: 'paired', name: ws.name });
        break;
      }

      case 'forget': {
        if (!ws.groupId || !sameGroup(ws, msg.deviceId)) break;
        const groupId = ws.groupId;
        delete state.groups[groupId].devices[msg.deviceId];
        for (const [id, d] of Object.entries(state.drops)) if (d.groupId === groupId && (d.to === msg.deviceId || d.from === msg.deviceId)) removeDrop(id);
        const target = clients.get(msg.deviceId);
        if (target && target.groupId === groupId) { target.groupId = null; send(target, { type: 'group', groupId: null }); send(target, { type: 'devices', devices: [] }); }
        if (!Object.keys(state.groups[groupId].devices).length) delete state.groups[groupId];
        saveState();
        broadcastDevices(groupId);
        break;
      }

      case 'signal': {
        if (!sameGroup(ws, msg.to)) break;
        send(clients.get(msg.to), { type: 'signal', from: ws.deviceId, data: msg.data });
        break;
      }

      case 'text': {
        // Texte / lien : petit, donc il passe toujours par le serveur (livré plus tard si hors ligne).
        if (!sameGroup(ws, msg.to)) break;
        const text = String(msg.text || '').slice(0, 100_000);
        if (!text) break;
        const id = randomId();
        state.drops[id] = { kind: 'text', groupId: ws.groupId, from: ws.deviceId, fromName: ws.name, to: msg.to, text, created: Date.now() };
        saveState();
        const target = clients.get(msg.to);
        if (target?.groupId === ws.groupId) send(target, { type: 'drop', drop: publicDrop(id, state.drops[id]) });
        send(ws, { type: 'text-queued', ref: msg.ref, online: !!target });
        break;
      }

      case 'drop-ack': {
        const d = state.drops[msg.id];
        if (d && d.to === ws.deviceId && d.kind === 'text') removeDrop(msg.id);
        break;
      }
    }
  });

  ws.on('close', () => {
    if (clients.get(ws.deviceId) === ws) clients.delete(ws.deviceId);
    const d = state.groups[ws.groupId]?.devices[ws.deviceId];
    if (d) { d.lastSeen = Date.now(); saveState(); }
    if (!ws.replaced) broadcastDevices(ws.groupId);
  });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30 * 1000).unref();

server.listen(PORT, HOST, () => {
  const proto = server instanceof https.Server ? 'https' : 'http';
  console.log(`Tossy écoute sur ${proto}://localhost:${PORT}`);
});
