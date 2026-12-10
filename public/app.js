import { createRtc, clearTempFiles } from './rtc.js';
import { takeShares } from './idb.js';

// ================================================================ utilitaires
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rid = (n = 16) => {
  const a = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fmtSize = (b) => {
  if (b == null) return '';
  const u = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b < 10 && i ? b.toFixed(1) : Math.round(b)} ${u[i]}`.replace('.', ',');
};
const timeAgo = (t) => {
  if (!t) return 'jamais vu';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'vu à l\'instant';
  if (s < 3600) return `vu il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `vu il y a ${Math.round(s / 3600)} h`;
  return `vu il y a ${Math.round(s / 86400)} j`;
};
const isUrl = (t) => /^https?:\/\/\S+$/i.test(t.trim());

const ICONS = {
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>',
  tablet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="2.5" width="16" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>',
  desktop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
};

// ================================================================ identité de l'appareil
const ua = navigator.userAgent;
function guessKind() {
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
  if (/Android|iPhone|iPod|Mobile/i.test(ua)) return 'phone';
  return 'desktop';
}
function guessName() {
  const os = /Android/i.test(ua) ? 'Android' : /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad'
    : /Windows/i.test(ua) ? 'PC Windows' : /Mac OS X/i.test(ua) ? 'Mac' : /CrOS/i.test(ua) ? 'Chromebook' : /Linux/i.test(ua) ? 'PC Linux' : 'Appareil';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /SamsungBrowser/.test(ua) ? 'Samsung' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return br ? `${os} · ${br}` : os;
}

const LS_KEY = 'tossy:v1';
const store = (() => {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch { /* vide */ }
  s.deviceId ||= rid(16);
  s.name ||= guessName();
  s.kind ||= guessKind();
  s.autoSave ??= true;
  s.seenDrops ||= [];
  return s;
})();
const save = () => localStorage.setItem(LS_KEY, JSON.stringify(store));
save();

// ================================================================ état
let ws = null;
let connected = false;
let retry = 0;
let devices = [];          // autres appareils du groupe
let members = [];          // tous les appareils du groupe (dont celui-ci)
let devicesKnown = false;  // première liste reçue
let iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
let maxDropBytes = Infinity;
let pendingPairCode = null;
let pendingShare = null;
let transfers = [];

fetch('/api/config').then((r) => r.json()).then((c) => {
  if (c.iceServers) iceServers = c.iceServers;
  if (c.maxDropBytes) maxDropBytes = c.maxDropBytes;
}).catch(() => {});

const hashPair = location.hash.match(/pair=([A-Za-z0-9]+)/);
if (hashPair) {
  pendingPairCode = hashPair[1];
  history.replaceState(null, '', location.pathname + location.search);
}

// ================================================================ serveur (WebSocket)
function wsSend(msg) {
  if (ws?.readyState === 1) { ws.send(JSON.stringify(msg)); return true; }
  return false;
}

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => {
    retry = 0;
    wsSend({ type: 'hello', deviceId: store.deviceId, name: store.name, kind: store.kind, groupId: store.groupId });
  };
  ws.onmessage = (e) => { try { onServer(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = (e) => {
    setConnected(false);
    if (e.code === 4001) {
      showBanner('Tossy est ouvert ailleurs (un autre onglet ?).', 'Utiliser ici', () => { hideBanner(); connect(); });
      return;
    }
    setTimeout(connect, Math.min(1000 * 2 ** retry++, 15000));
  };
}

function onServer(m) {
  switch (m.type) {
    case 'welcome':
      if (m.iceServers) iceServers = m.iceServers;
      setConnected(true);
      if (pendingPairCode) { wsSend({ type: 'pair-redeem', code: pendingPairCode }); pendingPairCode = null; }
      break;
    case 'group':
      store.groupId = m.groupId || undefined;
      save();
      break;
    case 'devices':
      members = m.devices;
      devices = m.devices.filter((d) => d.id !== store.deviceId);
      devicesKnown = true;
      render();
      if (pendingShare && devices.length) flushShare();
      break;
    case 'pair-code':
      showPairCode(m.code, m.expires);
      break;
    case 'pair-error':
      $('#pairError').textContent = m.error;
      if (!$('#pairDlg').open) { openPair('enter'); $('#pairError').textContent = m.error; }
      break;
    case 'paired':
      $('#pairDlg').close();
      toast(m.name ? `Jumelé avec « ${m.name} » ✓` : 'Appareil jumelé ✓');
      askNotifications();
      break;
    case 'signal':
      rtc.handleSignal(m.from, m.data);
      break;
    case 'drop':
      onDrop(m.drop);
      break;
    case 'drop-delivered': {
      const t = transfers.find((x) => x.dropId === m.id);
      if (t) update(t, { status: 'delivered' });
      break;
    }
    case 'text-queued': {
      const t = transfers.find((x) => x.ref === m.ref);
      if (t) update(t, { status: m.online ? 'done' : 'waiting' });
      break;
    }
  }
}

function setConnected(on) {
  connected = on;
  $('#statusDot').classList.toggle('on', on);
  $('#meBtn').title = on ? 'Connecté' : 'Connexion au serveur…';
  render();
}

// ================================================================ transferts
const rtc = createRtc({
  getIceServers: () => iceServers,
  sendSignal: (to, data) => wsSend({ type: 'signal', to, data }),
  onIncoming: (from) => {
    const peer = members.find((d) => d.id === from)?.name || 'Appareil';
    let items = [];
    let mode = null;
    return {
      onMode: (md) => { mode = md; items.forEach((t) => update(t, { mode })); },
      onStart: (metas) => {
        items = metas.map((f) => addTransfer({ dir: 'in', peer, name: f.name, size: f.size, done: 0, status: 'receiving', mode }));
      },
      onProgress: (i, bytes) => items[i] && update(items[i], { done: bytes }),
      onFile: (i, file) => {
        const t = items[i];
        if (!t) return;
        update(t, { status: 'done', done: t.size, url: URL.createObjectURL(file), local: true });
        if (store.autoSave) download(t);
        notify('Fichier reçu', `${t.name} — de ${peer}`);
      },
      onError: (err, i) => items.slice(i).forEach((t) => t.status !== 'done' && update(t, { status: 'error', error: err.message })),
    };
  },
});

function addTransfer(t) {
  t.id = rid(6);
  t.at = Date.now();
  transfers.unshift(t);
  if (transfers.length > 60) transfers.length = 60;
  scheduleRender();
  return t;
}
function update(t, patch) { Object.assign(t, patch); scheduleRender(); }

async function sendFilesTo(dev, fileList) {
  const files = [...fileList];
  if (!files.length) return;
  store.lastTarget = dev.id; save();
  const items = files.map((f) => addTransfer({ dir: 'out', peer: dev.name, name: f.name, size: f.size, done: 0, status: 'connecting' }));
  let start = 0;
  const live = devices.find((d) => d.id === dev.id);
  if (live?.online && 'RTCPeerConnection' in window) {
    try {
      await rtc.sendFiles(dev.id, files, {
        onMode: (mode) => items.forEach((t) => update(t, { mode, status: 'sending' })),
        onProgress: (i, b) => update(items[i], { done: b }),
        onFileDone: (i) => update(items[i], { status: 'done', done: files[i].size }),
      });
      return;
    } catch (e) {
      start = e.confirmed || 0;
      console.warn('Transfert direct impossible, passage par le serveur :', e.message);
    }
  }
  for (let i = start; i < files.length; i++) await uploadDrop(dev, files[i], items[i]);
}

function uploadDrop(dev, file, t) {
  return new Promise((resolve) => {
    if (file.size > maxDropBytes) {
      update(t, { status: 'error', error: `trop gros pour le relais (max ${fmtSize(maxDropBytes)})` });
      return resolve();
    }
    update(t, { mode: 'relay', status: 'sending', done: 0 });
    const x = new XMLHttpRequest();
    x.open('POST', '/api/drop');
    x.setRequestHeader('X-Tossy-Group', store.groupId || '');
    x.setRequestHeader('X-Tossy-From', store.deviceId);
    x.setRequestHeader('X-Tossy-To', dev.id);
    x.setRequestHeader('X-Tossy-Name', encodeURIComponent(file.name || 'fichier'));
    x.setRequestHeader('X-Tossy-Type', file.type || 'application/octet-stream');
    x.upload.onprogress = (e) => update(t, { done: e.loaded });
    x.onload = () => {
      let r = {};
      try { r = JSON.parse(x.responseText); } catch { /* vide */ }
      if (x.status === 200) update(t, { status: r.online ? 'relayed' : 'waiting', dropId: r.id, done: file.size });
      else update(t, { status: 'error', error: r.error || `erreur ${x.status}` });
      resolve();
    };
    x.onerror = () => { update(t, { status: 'error', error: 'réseau indisponible' }); resolve(); };
    x.send(file);
  });
}

function sendTextTo(dev, text) {
  text = text.trim();
  if (!text) return;
  store.lastTarget = dev.id; save();
  const ref = rid(6);
  const t = addTransfer({ dir: 'out', kind: 'text', peer: dev.name, text, status: 'sending', ref });
  if (!wsSend({ type: 'text', to: dev.id, text, ref })) update(t, { status: 'error', error: 'hors connexion' });
}

function markSeen(id) {
  store.seenDrops = [...store.seenDrops.slice(-199), id];
  save();
}

function onDrop(d) {
  if (store.seenDrops.includes(d.id) || transfers.some((t) => t.dropId === d.id)) {
    if (d.kind === 'text') wsSend({ type: 'drop-ack', id: d.id });
    return;
  }
  if (d.kind === 'text') {
    markSeen(d.id);
    addTransfer({ dir: 'in', kind: 'text', peer: d.fromName, text: d.text, status: 'done' });
    wsSend({ type: 'drop-ack', id: d.id });
    copyText(d.text, true);
    notify(`Texte de ${d.fromName}`, d.text.slice(0, 120));
    return;
  }
  const t = addTransfer({ dir: 'in', peer: d.fromName, name: d.name, size: d.size, done: d.size, status: 'done', mode: 'relay', url: `/api/drop/${d.id}`, dropId: d.id });
  if (store.autoSave) download(t);
  notify('Fichier reçu', `${d.name} — de ${d.fromName}`);
}

function download(t) {
  const a = document.createElement('a');
  a.href = t.url;
  a.download = t.name || 'fichier';
  document.body.append(a);
  a.click();
  a.remove();
  t.saved = true;
  if (t.dropId && t.dir === 'in') markSeen(t.dropId);
  scheduleRender();
}

async function copyText(text, silent) {
  try {
    await navigator.clipboard.writeText(text);
    toast(silent ? 'Texte reçu et copié dans le presse-papiers ✓' : 'Copié ✓');
  } catch {
    if (!silent) toast('Copie impossible : sélectionne le texte à la main');
  }
}

// ================================================================ choix de l'appareil cible
let pickResolve = null;
function chooseTarget(what) {
  if (!devices.length) {
    toast('Jumelle d\'abord un autre appareil');
    openPair('show');
    return Promise.resolve(null);
  }
  if (devices.length === 1) return Promise.resolve(devices[0]);
  return new Promise((resolve) => {
    pickResolve = resolve;
    $('#pickWhat').textContent = what || '';
    const list = $('#pickList');
    list.innerHTML = '';
    const sorted = [...devices].sort((a, b) => (b.id === store.lastTarget) - (a.id === store.lastTarget) || b.online - a.online);
    for (const d of sorted) {
      const el = deviceCard(d, false);
      el.addEventListener('click', () => { pickResolve = null; $('#pickDlg').close(); resolve(d); });
      list.append(el);
    }
    $('#pickDlg').showModal();
  });
}
$('#pickDlg').addEventListener('close', () => { pickResolve?.(null); pickResolve = null; });

function describe(files, text) {
  if (files?.length) return files.length === 1 ? `${files[0].name} (${fmtSize(files[0].size)})` : `${files.length} fichiers`;
  return text ? `« ${text.slice(0, 60)}${text.length > 60 ? '…' : ''} »` : '';
}

async function sendAnything(files, text, dev) {
  dev ||= await chooseTarget(describe(files, text));
  if (!dev) return false;
  if (files?.length) sendFilesTo(dev, files);
  else if (text) sendTextTo(dev, text);
  return true;
}

// ================================================================ menu « Partager » (Android)
async function loadShare() {
  if (!new URLSearchParams(location.search).has('share')) return;
  history.replaceState(null, '', '/');
  const shares = await takeShares().catch(() => []);
  const files = shares.flatMap((s) => s.files || []);
  const text = shares.map((s) => s.text).filter(Boolean).join('\n');
  if (!files.length && !text) return;
  pendingShare = { files, text };
  if (devicesKnown) flushShare();
}

async function flushShare() {
  const s = pendingShare;
  if (!s) return;
  if (!devices.length) { openPair('show'); toast('Jumelle un appareil : l\'envoi partira juste après'); return; }
  pendingShare = null;
  const sent = await sendAnything(s.files, s.text);
  if (sent && devices.length === 1) toast(`Envoi vers ${devices[0].name}…`);
}

// ================================================================ appairage
let pairTimer = null;
function openPair(focus) {
  $('#pairError').textContent = '';
  $('#pairInput').value = '';
  $('#pairCode').textContent = '······';
  $('#qr').innerHTML = '';
  $('#pairInfo').textContent = '';
  if (!$('#pairDlg').open) $('#pairDlg').showModal();
  wsSend({ type: 'pair-create' });
  if (focus === 'enter') setTimeout(() => $('#pairInput').focus(), 50);
}

function showPairCode(code, expires) {
  $('#pairCode').textContent = code;
  const url = `${location.origin}/#pair=${code}`;
  if (window.qrcode) {
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    $('#qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }
  clearInterval(pairTimer);
  const tick = () => {
    const left = Math.max(0, Math.round((expires - Date.now()) / 1000));
    $('#pairInfo').textContent = left
      ? `Ou ouvre ${location.host} et tape ce code. Valable ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}.`
      : 'Code expiré — ferme et rouvre cette fenêtre.';
    if (!left || !$('#pairDlg').open) clearInterval(pairTimer);
  };
  tick();
  pairTimer = setInterval(tick, 1000);
}

$('#pairForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = $('#pairInput').value.trim();
  if (code.length < 4) { $('#pairError').textContent = 'Tape le code à 6 caractères'; return; }
  $('#pairError').textContent = '';
  if (!wsSend({ type: 'pair-redeem', code })) $('#pairError').textContent = 'Pas de connexion au serveur';
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-pair]');
  if (b) openPair(b.dataset.pair);
});

// ================================================================ rendu
let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  // requestAnimationFrame est suspendu dans un onglet caché : on passe par un minuteur.
  const run = () => { renderQueued = false; renderTransfers(); };
  if (document.hidden) setTimeout(run, 250); else requestAnimationFrame(run);
}

function deviceCard(d, withActions) {
  const el = document.createElement(withActions ? 'div' : 'button');
  el.className = `device${d.online ? ' online' : ''}`;
  el.dataset.id = d.id;
  el.innerHTML = `
    <div class="ico">${ICONS[d.kind] || ICONS.desktop}</div>
    <div class="name">${esc(d.name)}</div>
    <div class="state">${d.online ? '● En ligne' : esc(timeAgo(d.lastSeen))}</div>
    ${withActions ? `<div class="actions">
      <button class="btn primary small" data-act="files">Fichiers</button>
      <button class="btn small" data-act="text">Texte</button>
    </div>` : ''}`;
  return el;
}

function render() {
  $('#meName').textContent = store.name;
  const paired = devices.length > 0;
  $('#onboarding').hidden = paired || (!devicesKnown && !!store.groupId);
  $('#devicesSection').hidden = !paired;
  const box = $('#devices');
  box.innerHTML = '';
  for (const d of devices) box.append(deviceCard(d, true));
  const mobile = store.kind !== 'desktop';
  $('#hint').textContent = mobile
    ? 'Astuce : depuis n\'importe quelle appli, touche « Partager » puis Tossy (installe l\'appli d\'abord).'
    : 'Astuce : glisse des fichiers dans la fenêtre ou colle-les (Ctrl+V).';
  renderMembers();
  renderTransfers();
}

const STATUS = {
  connecting: ['Connexion…', ''],
  sending: ['Envoi…', ''],
  receiving: ['Réception…', ''],
  done: ['Terminé', 'st-ok'],
  relayed: ['Envoyé via le serveur', 'st-ok'],
  waiting: ['En attente : sera livré à sa prochaine connexion', 'st-wait'],
  delivered: ['Récupéré ✓', 'st-ok'],
  error: ['Échec', 'st-error'],
};
const MODE = { lan: ['⚡ Réseau local', 'lan'], p2p: ['Direct', 'p2p'], turn: ['Relais TURN', 'turn'], relay: ['Via serveur', 'relay'] };

function renderTransfers() {
  $('#activitySection').hidden = !transfers.length;
  const ul = $('#transfers');
  ul.innerHTML = transfers.map((t) => {
    const [label, cls] = STATUS[t.status] || ['', ''];
    const mode = t.mode && MODE[t.mode] ? `<span class="badge ${MODE[t.mode][1]}">${MODE[t.mode][0]}</span>` : '';
    const active = ['sending', 'receiving', 'connecting'].includes(t.status) && t.size;
    const pct = active ? Math.min(100, Math.round((t.done / t.size) * 100) || 0) : 0;
    const who = t.dir === 'in' ? `de ${esc(t.peer)}` : `vers ${esc(t.peer)}`;
    let acts = '';
    if (t.kind === 'text') {
      acts = `<button class="btn small" data-copy="${t.id}">Copier</button>${isUrl(t.text) ? `<a class="btn small" href="${esc(t.text.trim())}" target="_blank" rel="noopener">Ouvrir</a>` : ''}`;
    } else if (t.dir === 'in' && t.url && t.status === 'done') {
      acts = `<a class="btn small${t.saved ? '' : ' primary'}" href="${esc(t.url)}" download="${esc(t.name)}">Enregistrer</a>${t.local ? `<a class="btn small" href="${esc(t.url)}" target="_blank" rel="noopener">Ouvrir</a>` : ''}`;
    }
    return `<li class="tr ${t.dir}">
      <div class="dir">${t.dir === 'in' ? ICONS.down : ICONS.up}</div>
      <div class="title${t.kind === 'text' ? ' text' : ''}">${esc(t.kind === 'text' ? t.text : t.name)}</div>
      <div class="acts">${acts}</div>
      <div class="meta">${who}${t.size != null ? ` · ${fmtSize(t.size)}` : ''} ${mode}
        <span class="${cls}">${label}${active ? ` ${pct} %` : ''}${t.error ? ` : ${esc(t.error)}` : ''}</span></div>
      ${active ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}
    </li>`;
  }).join('');
}

$('#transfers').addEventListener('click', (e) => {
  const c = e.target.closest('[data-copy]');
  if (c) copyText(transfers.find((t) => t.id === c.dataset.copy)?.text || '');
  const a = e.target.closest('a[download]');
  if (a) {
    const t = transfers.find((x) => x.url === a.getAttribute('href'));
    if (t) { t.saved = true; if (t.dropId) markSeen(t.dropId); scheduleRender(); }
  }
});
$('#clearBtn').addEventListener('click', () => {
  transfers = transfers.filter((t) => ['sending', 'receiving', 'connecting'].includes(t.status));
  render();
});

// Actions sur les cartes d'appareils
let pickTarget = null;
$('#devices').addEventListener('click', (e) => {
  const card = e.target.closest('.device');
  if (!card) return;
  const dev = devices.find((d) => d.id === card.dataset.id);
  if (!dev) return;
  if (e.target.closest('[data-act="text"]')) return openText(dev);
  pickTarget = dev;
  $('#filePick').value = '';
  $('#filePick').click();
});
$('#filePick').addEventListener('change', () => {
  if (pickTarget && $('#filePick').files.length) sendFilesTo(pickTarget, $('#filePick').files);
});

let textTarget = null;
function openText(dev) {
  textTarget = dev;
  $('#textTitle').textContent = `Envoyer un texte à ${dev.name}`;
  $('#textInput').value = '';
  $('#textDlg').showModal();
  $('#textInput').focus();
}
$('#textForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (textTarget) sendTextTo(textTarget, $('#textInput').value);
  $('#textDlg').close();
});
$('#textInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('#textForm').requestSubmit();
});

// ================================================================ glisser-déposer & coller
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e) || !devices.length) return;
  e.preventDefault();
  if (dragDepth++ === 0) showDropOverlay();
});
window.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  if (--dragDepth <= 0) { dragDepth = 0; $('#dropOverlay').hidden = true; }
});
window.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  document.querySelectorAll('#dropTargets .device').forEach((c) => c.classList.toggle('dragover', c.contains(e.target)));
});
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $('#dropOverlay').hidden = true;
  const files = e.dataTransfer.files;
  if (!files.length || !devices.length) return;
  const card = e.target.closest?.('#dropTargets .device');
  const dev = card ? devices.find((d) => d.id === card.dataset.id) : devices.length === 1 ? devices[0] : null;
  if (dev) sendFilesTo(dev, files);
  else toast('Lâche les fichiers sur l\'appareil de destination');
});

function showDropOverlay() {
  const box = $('#dropTargets');
  box.innerHTML = '';
  if (devices.length === 1) {
    $('#dropTitle').textContent = `Lâche pour envoyer à ${devices[0].name}`;
  } else {
    $('#dropTitle').textContent = 'Lâche sur l\'appareil de destination';
    for (const d of devices) box.append(deviceCard(d, false));
  }
  $('#dropOverlay').hidden = false;
}

document.addEventListener('paste', (e) => {
  if (e.target.closest?.('input, textarea, [contenteditable]') || document.querySelector('dialog[open]')) return;
  const files = [...(e.clipboardData?.files || [])];
  const text = e.clipboardData?.getData('text/plain') || '';
  if (!files.length && !text.trim()) return;
  e.preventDefault();
  sendAnything(files, text);
});

// ================================================================ réglages
$('#settingsBtn').innerHTML = ICONS.gear;
$('#settingsBtn').addEventListener('click', openSettings);
$('#meBtn').addEventListener('click', openSettings);
function openSettings() {
  $('#nameInput').value = store.name;
  $('#autoSaveInput').checked = store.autoSave;
  $('#notifBtn').hidden = !('Notification' in window) || Notification.permission !== 'default';
  renderMembers();
  $('#settingsDlg').showModal();
}
$('#nameInput').addEventListener('change', () => {
  const name = $('#nameInput').value.trim().slice(0, 40);
  if (!name) return;
  store.name = name; save();
  wsSend({ type: 'rename', name });
  render();
});
$('#autoSaveInput').addEventListener('change', () => { store.autoSave = $('#autoSaveInput').checked; save(); });
$('#notifBtn').addEventListener('click', async () => { await askNotifications(); $('#notifBtn').hidden = true; });

function renderMembers() {
  const ul = $('#memberList');
  if (!members.length) { ul.innerHTML = '<li class="muted">Aucun appareil jumelé pour l\'instant.</li>'; return; }
  ul.innerHTML = members.map((d) => `<li>
    <span>${esc(d.name)}${d.id === store.deviceId ? ' <span class="muted small">(cet appareil)</span>' : ''}</span>
    ${d.id === store.deviceId ? '' : `<button class="btn small danger" data-forget="${esc(d.id)}">Retirer</button>`}
  </li>`).join('');
}
$('#memberList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-forget]');
  if (!b) return;
  const d = members.find((x) => x.id === b.dataset.forget);
  if (d && confirm(`Retirer « ${d.name} » ? Il ne pourra plus échanger avec tes appareils.`)) wsSend({ type: 'forget', deviceId: d.id });
});

// ================================================================ notifications, bannière, toasts
async function askNotifications() {
  if (!('Notification' in window) || Notification.permission !== 'default') return;
  try { await Notification.requestPermission(); } catch { /* refusé */ }
}
async function notify(title, body) {
  if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) reg.showNotification(title, { body, icon: '/icons/icon-192.png', tag: 'tossy' });
    else new Notification(title, { body, icon: '/icons/icon-192.png' });
  } catch { /* pas grave */ }
}

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 3500);
}
function showBanner(text, action, onAction) {
  const b = $('#banner');
  b.innerHTML = `<span>${esc(text)}</span>${action ? `<button class="btn small">${esc(action)}</button>` : ''}`;
  b.querySelector('button')?.addEventListener('click', onAction);
  b.hidden = false;
}
function hideBanner() { $('#banner').hidden = true; }

// ================================================================ installation (PWA)
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('#installBtn').hidden = false;
});
$('#installBtn').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $('#installBtn').hidden = true;
});

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('SW', e));
}

// ================================================================ démarrage
clearTempFiles();
render();
connect();
loadShare();
setInterval(() => { if (devices.some((d) => !d.online)) render(); }, 60_000);
