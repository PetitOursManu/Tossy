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

async function api(url, body, method) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  const r = await fetch(url, {
    method: method || (body ? 'POST' : 'GET'),
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    signal: ctrl.signal,
  }).catch((e) => { throw new Error(e.name === 'AbortError' ? 'Le serveur ne répond pas' : 'Serveur injoignable'); })
    .finally(() => clearTimeout(timer));
  let data = {};
  try { data = await r.json(); } catch { /* vide */ }
  if (!r.ok) throw Object.assign(new Error(data.error || `Erreur ${r.status}`), { status: r.status });
  return data;
}

const svg = (inner, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${inner}</svg>`;
const ICONS = {
  phone: svg('<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
  tablet: svg('<rect x="4.5" y="2.5" width="15" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
  desktop: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  up: svg('<path d="M12 19V5M6 11l6-6 6 6"/>', 'stroke-width="2.4"'),
  down: svg('<path d="M12 5v14M6 13l6 6 6-6"/>', 'stroke-width="2.4"'),
  link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  note: svg('<path d="M4 7V5h16v2M9 19h6M12 5v14"/>'),
  clip: svg('<path d="m21 11-8.6 8.6a5 5 0 0 1-7-7l8.5-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.3-2.4l7.9-7.9"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 'stroke-width="2.4"'),
  bolt: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/></svg>',
  cloud: svg('<path d="M17.5 19H7a5 5 0 1 1 1-9.9A6 6 0 0 1 19.5 11 4 4 0 0 1 17.5 19Z"/>', 'stroke-width="2.4"'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>'),
};
const KIND_LABEL = { phone: 'Téléphone', tablet: 'Tablette', desktop: 'Ordinateur' };

// ================================================================ identité de l'appareil
// Dans l'appli Android, la page dispose d'un pont vers Android (enregistrement, partages, notifications).
const android = window.TossyAndroid || null;
const ua = navigator.userAgent;
function guessKind() {
  if (android) return android.deviceKind();
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
  if (/Android|iPhone|iPod|Mobile/i.test(ua)) return 'phone';
  return 'desktop';
}
function guessName() {
  if (android) return android.deviceName();
  const os = /Android/i.test(ua) ? 'Android' : /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad'
    : /Windows/i.test(ua) ? 'PC Windows' : /Mac OS X/i.test(ua) ? 'Mac' : /CrOS/i.test(ua) ? 'Chromebook' : /Linux/i.test(ua) ? 'PC Linux' : 'Appareil';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /SamsungBrowser/.test(ua) ? 'Samsung' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return br ? `${os} · ${br}` : os;
}

const LS_KEY = 'tossy:v1';
const store = (() => {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch { /* vide ou inaccessible */ }
  s.deviceId ||= rid(16);
  s.name ||= guessName();
  s.kind ||= guessKind();
  s.autoSave ??= true;
  s.seenDrops ||= [];
  delete s.groupId; // ancienne version (jumelage sans compte)
  return s;
})();
const save = () => { try { localStorage.setItem(LS_KEY, JSON.stringify(store)); } catch { /* stockage indisponible (navigation privée…) */ } };
save();

// ================================================================ état
let me = null;             // compte connecté {username, admin}
let ws = null;
let stopped = false;       // déconnecté du compte : plus de reconnexion
let retry = 0;
let devices = [];          // autres appareils du compte
let members = [];          // tous les appareils du compte (dont celui-ci)
let devicesKnown = false;  // première liste reçue
let iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
let maxDropBytes = Infinity;
let pendingShare = null;
let transfers = [];

// Liens reçus : #link=CODE (QR d'un appareil connecté) ou #invite=CODE (invitation).
const hashParams = new URLSearchParams(location.hash.slice(1));
const hashLink = hashParams.get('link') || hashParams.get('pair');
const hashInvite = hashParams.get('invite');
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
if (new URLSearchParams(location.search).has('r')) history.replaceState(null, '', '/'); // après « Réparer et recharger »

// ================================================================ connexion au compte
let authMode = 'login';
const AUTH_MODES = {
  login: { title: 'Connexion', submit: 'Se connecter', alt: true },
  setup: {
    title: 'Bienvenue sur ton Tossy',
    intro: 'Crée le compte administrateur. Le code de configuration est affiché dans les logs du serveur (dans Coolify : ta ressource → Logs).',
    submit: 'Créer mon compte',
  },
  register: {
    title: 'Créer ton compte',
    intro: 'Tu as été invité sur ce Tossy. Choisis un identifiant et un mot de passe.',
    submit: 'Créer mon compte',
  },
  link: {
    title: 'Code d\'appareil',
    intro: 'Tape le code affiché sous le QR code, sur ton appareil déjà connecté.',
    submit: 'Connecter cet appareil',
    back: true,
  },
};

function ready() {
  window.tossyBooted = true;
  $('#splash').hidden = true;
}

function showAuth(mode, error) {
  ready();
  authMode = mode;
  const m = AUTH_MODES[mode];
  $('#appView').hidden = true;
  $('#authView').hidden = false;
  $('#authTitle').textContent = m.title;
  $('#authIntro').textContent = m.intro || '';
  $('#authIntro').hidden = !m.intro;
  $('#authSubmit').textContent = m.submit;
  $('#authBack').hidden = !m.back;
  $('#authAlt').hidden = !m.alt;
  $('#authError').textContent = error || '';
  document.querySelectorAll('#authForm [data-for]').forEach((el) => { el.hidden = !el.dataset.for.split(' ').includes(mode); });
  $('#password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  const first = { login: '#username', setup: '#setupCode', register: '#username', link: '#linkCode' }[mode];
  setTimeout(() => $(first)?.focus(), 30);
}

$('#authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#authSubmit');
  $('#authError').textContent = '';
  const username = $('#username').value.trim();
  const password = $('#password').value;
  let url, body;
  if (authMode === 'link') {
    const code = $('#linkCode').value.trim();
    if (code.length < 4) { $('#authError').textContent = 'Tape le code à 6 caractères'; return; }
    url = '/api/auth/link'; body = { code };
  } else {
    if (!username || !password) { $('#authError').textContent = 'Remplis l\'identifiant et le mot de passe'; return; }
    url = `/api/auth/${authMode}`;
    body = { username, password };
    if (authMode === 'setup') body.setupCode = $('#setupCode').value;
    if (authMode === 'register') body.invite = hashInvite;
  }
  btn.disabled = true;
  try {
    const r = await api(url, body);
    $('#password').value = '';
    startApp(r.user);
  } catch (err) {
    $('#authError').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});
$('#useLinkBtn').addEventListener('click', () => showAuth('link'));
$('#authBack').addEventListener('click', () => showAuth('login'));
$('#pwToggle').addEventListener('click', () => {
  const show = $('#password').type === 'password';
  $('#password').type = show ? 'text' : 'password';
  $('#pwToggle').textContent = show ? 'Masquer' : 'Afficher';
});

function startApp(user) {
  ready();
  me = user;
  stopped = false;
  android?.sessionChanged?.();
  $('#authView').hidden = true;
  $('#appView').hidden = false;
  renderAccount();
  api('/api/config').then((c) => {
    if (c.iceServers) iceServers = c.iceServers;
    if (c.maxDropBytes) maxDropBytes = c.maxDropBytes;
  }).catch(() => {});
  render();
  connect();
  loadShare();
}

function signedOut(message) {
  stopped = true;
  me = null;
  devices = []; members = []; devicesKnown = false;
  try { ws?.close(); } catch { /* déjà fermé */ }
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  showAuth('login', message);
}

// ================================================================ serveur (WebSocket)
function wsSend(msg) {
  if (ws?.readyState === 1) { ws.send(JSON.stringify(msg)); return true; }
  return false;
}

function connect() {
  if (stopped) return;
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws = sock;
  sock.onopen = () => {
    retry = 0;
    wsSend({ type: 'hello', deviceId: store.deviceId, name: store.name, kind: store.kind });
  };
  sock.onmessage = (e) => { try { onServer(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  sock.onclose = (e) => {
    if (ws !== sock) return;
    setConnected(false);
    if (stopped) return;
    if (e.code === 4401) { signedOut('Cet appareil a été déconnecté de ton compte.'); return; }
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
      if (m.user) { me = m.user; renderAccount(); }
      setConnected(true);
      break;
    case 'devices':
      members = m.devices;
      devices = m.devices.filter((d) => d.id !== store.deviceId);
      devicesKnown = true;
      render();
      if (pendingShare && devices.length) flushShare();
      break;
    case 'link-code':
      showLinkCode(m.code, m.expires);
      break;
    case 'linked':
      if ($('#linkDlg').open) $('#linkDlg').close();
      toast(`« ${m.name} » est connecté ✓`);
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
      if (t && t.status === 'sending') update(t, { status: m.online ? 'done' : 'waiting', dropId: m.id });
      break;
    }
  }
}

function setConnected(on) {
  $('#statusDot').classList.toggle('on', on);
  $('#meBtn').title = on ? 'Connecté' : 'Connexion au serveur…';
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
      onProgress: (i, bytes) => items[i] && progress(items[i], bytes),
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
function progress(t, bytes) {
  const now = performance.now();
  if (!t.startAt) { t.startAt = now; t.startBytes = bytes; }
  const secs = (now - t.startAt) / 1000;
  if (secs > 0.5) t.rate = (bytes - t.startBytes) / secs;
  update(t, { done: bytes });
}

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
        onProgress: (i, b) => progress(items[i], b),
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
    update(t, { mode: 'relay', status: 'sending', done: 0, startAt: 0, rate: 0 });
    const x = new XMLHttpRequest();
    x.open('POST', '/api/drop');
    x.setRequestHeader('X-Tossy-From', store.deviceId);
    x.setRequestHeader('X-Tossy-To', dev.id);
    x.setRequestHeader('X-Tossy-Name', encodeURIComponent(file.name || 'fichier'));
    x.setRequestHeader('X-Tossy-Type', file.type || 'application/octet-stream');
    x.upload.onprogress = (e) => progress(t, e.loaded);
    x.onload = () => {
      let r = {};
      try { r = JSON.parse(x.responseText); } catch { /* vide */ }
      if (x.status === 200) update(t, { status: r.online ? 'relayed' : 'waiting', dropId: r.id, done: file.size });
      else update(t, { status: 'error', error: r.error || `erreur ${x.status}` });
      if (x.status === 401) signedOut('Ta session a expiré, reconnecte-toi.');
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
  if (android) {
    androidSave(t);
    return;
  }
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

// Enregistre un fichier reçu dans Téléchargements/Tossy (appli Android).
async function androidSave(t, open = false) {
  t.saved = true;
  if (t.dropId && t.dir === 'in') markSeen(t.dropId);
  scheduleRender();
  try {
    if (!t.local) {
      android.downloadUrl(new URL(t.url, location.href).href, t.name || 'fichier', '');
      return;
    }
    const blob = await (await fetch(t.url)).blob();
    const id = android.beginFile(t.name || 'fichier', blob.type || 'application/octet-stream');
    if (!id) throw new Error('écriture impossible');
    const CHUNK = 768 * 1024;
    for (let o = 0; o < blob.size; o += CHUNK) {
      const buf = new Uint8Array(await blob.slice(o, o + CHUNK).arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      if (!android.writeChunk(id, btoa(bin))) throw new Error('écriture impossible');
    }
    android.endFile(id, open);
  } catch (err) {
    toast(`Enregistrement impossible : ${err.message}`);
  }
}

async function copyText(text, silent) {
  if (android) {
    android.copy(text);
    toast(silent ? 'Texte reçu et copié dans le presse-papiers ✓' : 'Copié ✓');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast(silent ? 'Texte reçu et copié dans le presse-papiers ✓' : 'Copié ✓');
  } catch {
    if (!silent) toast('Copie impossible : sélectionne le texte à la main');
  }
}

// ================================================================ choix de l'appareil cible
let pickResolve = null;
function pickItem(d) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `pick-item${d.online ? ' online' : ''}`;
  el.dataset.id = d.id;
  el.innerHTML = `<span class="tile">${ICONS[d.kind] || ICONS.desktop}</span>
    <span class="dev-text"><span class="dev-name"><h3>${esc(d.name)}</h3></span>
    <span class="dev-state">${d.online ? 'En ligne' : esc(`Hors ligne · ${timeAgo(d.lastSeen)}`)}</span></span>`;
  return el;
}

function chooseTarget(what) {
  if (!devices.length) {
    toast('Ajoute d\'abord un autre appareil');
    openLink();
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
      const el = pickItem(d);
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
  let files = [];
  let text = '';
  if (android) {
    // Partage reçu par l'appli : liste via le pont, contenu servi par l'appli à /__tossy_share/<id>.
    const s = JSON.parse(android.takeShare() || 'null');
    if (!s) return;
    try {
      files = await Promise.all(s.files.map(async (f) => {
        const r = await fetch(`/__tossy_share/${encodeURIComponent(f.id)}`);
        if (!r.ok) throw new Error(f.name);
        return new File([await r.blob()], f.name, { type: f.mime });
      }));
    } catch (err) {
      toast(`Lecture impossible : ${err.message}`);
      return;
    }
    text = s.text || '';
  } else {
    if (!new URLSearchParams(location.search).has('share')) return;
    history.replaceState(null, '', '/');
    const shares = await takeShares().catch(() => []);
    files = shares.flatMap((sh) => sh.files || []);
    text = shares.map((sh) => sh.text).filter(Boolean).join('\n');
  }
  if (!files.length && !text) return;
  pendingShare = { files, text };
  if (devicesKnown) flushShare();
}

window.tossyAndroidShare = () => { if (me) loadShare(); };

async function flushShare() {
  const s = pendingShare;
  if (!s) return;
  if (!devices.length) { openLink(); toast('Ajoute un appareil : l\'envoi partira juste après'); return; }
  pendingShare = null;
  const sent = await sendAnything(s.files, s.text);
  if (sent && devices.length === 1) toast(`Envoi vers ${devices[0].name}…`);
}

// ================================================================ ajout d'un appareil (QR code)
let linkTimer = null;
function openLink() {
  $('#linkCodeShow').textContent = '······';
  $('#qr').innerHTML = '';
  $('#linkInfo').textContent = '';
  if (!$('#linkDlg').open) $('#linkDlg').showModal();
  if (!wsSend({ type: 'link-create' })) $('#linkInfo').textContent = 'Pas de connexion au serveur, réessaie dans un instant.';
}

function showLinkCode(code, expires) {
  $('#linkCodeShow').textContent = code;
  const url = `${location.origin}/#link=${code}`;
  if (window.qrcode) {
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    $('#qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }
  clearInterval(linkTimer);
  const tick = () => {
    const left = Math.max(0, Math.round((expires - Date.now()) / 1000));
    $('#linkInfo').textContent = left
      ? `Ou ouvre ${location.host}, touche « Utiliser un code d'appareil » et tape ce code. Valable ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}.`
      : 'Code expiré — ferme et rouvre cette fenêtre.';
    if (!left || !$('#linkDlg').open) clearInterval(linkTimer);
  };
  tick();
  linkTimer = setInterval(tick, 1000);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-link]')) openLink(); });

// ================================================================ rendu
let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  // requestAnimationFrame peut être suspendu (onglet ou fenêtre cachés) : un minuteur prend le relais.
  let done = false;
  const run = () => { if (done) return; done = true; renderQueued = false; renderTransfers(); };
  requestAnimationFrame(run);
  setTimeout(run, 250);
}

function deviceCard(d) {
  const last = d.id === store.lastTarget && devices.length > 1;
  return `<article class="card device ${d.online ? 'online' : 'offline'}${last ? ' last' : ''}" data-id="${esc(d.id)}">
    <div class="dev-head">
      <div class="tile">${ICONS[d.kind] || ICONS.desktop}</div>
      <div class="dev-text">
        <div class="dev-name"><h3>${esc(d.name)}</h3>${last ? '<span class="tag">Dernier</span>' : ''}</div>
        <p class="dev-sub">${KIND_LABEL[d.kind] || 'Appareil'}</p>
        <p class="dev-state">${d.online ? 'En ligne' : esc(`Hors ligne · ${timeAgo(d.lastSeen)} — recevra à sa prochaine ouverture`)}</p>
      </div>
    </div>
    <div class="dev-actions">
      <button class="btn primary" data-act="files">${ICONS.clip} Envoyer un fichier</button>
      <button class="btn soft" data-act="text">${ICONS.note} Texte</button>
    </div>
  </article>`;
}

function render() {
  $('#meName').textContent = store.name;
  const has = devices.length > 0;
  $('#emptyState').hidden = has || !devicesKnown;
  const sorted = [...devices].sort((a, b) => (b.id === store.lastTarget) - (a.id === store.lastTarget) || b.online - a.online);
  $('#devices').innerHTML = has
    ? sorted.map(deviceCard).join('') + `<button class="add-device" data-link>${ICONS.plus} Ajouter un appareil</button>`
    : '';
  $('#devices').hidden = !has;
  const mobile = store.kind !== 'desktop';
  $('#hint').innerHTML = android
    ? 'Depuis n\'importe quelle appli, fais <b>Partager → Tossy</b>.'
    : mobile
    ? 'Depuis n\'importe quelle appli, fais <b>Partager → Tossy</b> (installe l\'appli d\'abord).'
    : 'Glisse des fichiers ici, colle avec <kbd>Ctrl+V</kbd>, ou fais <b>Partager → Tossy</b> sur Android.';
  $('#hint').hidden = !has;
  renderMembers();
  renderTransfers();
}

const MODE = {
  lan: `<span class="badge lan">${ICONS.bolt} Réseau local</span>`,
  p2p: '<span class="badge p2p">Direct</span>',
  turn: `<span class="badge turn">${ICONS.cloud} Relais</span>`,
  relay: `<span class="badge relay">${ICONS.cloud} Via le serveur</span>`,
};

function statusHtml(t, pct) {
  switch (t.status) {
    case 'connecting': return '<span class="status">Connexion…</span>';
    case 'sending':
    case 'receiving': return t.size ? `<span class="status">${pct} %</span>` : '<span class="status">…</span>';
    case 'done': return t.dir === 'in' && t.kind !== 'text' ? '' : '<span class="status ok">✓ Terminé</span>';
    case 'relayed': return '<span class="status ok">✓ Envoyé</span>';
    case 'waiting': return '<span class="status">En attente<br>de récupération</span>';
    case 'delivered': return '<span class="status ok">✓ Récupéré</span>';
    case 'error': return '<span class="status error">Échec</span>';
    default: return '';
  }
}

function renderTransfers() {
  $('#activitySection').hidden = !transfers.length;
  $('#transfers').innerHTML = transfers.map((t) => {
    const active = ['sending', 'receiving', 'connecting'].includes(t.status) && t.size;
    const pct = active ? Math.min(100, Math.round((t.done / t.size) * 100) || 0) : 0;
    const who = t.dir === 'in' ? `De ${esc(t.peer)}` : `À ${esc(t.peer)}`;
    const isText = t.kind === 'text';
    const meta = [
      isText ? `${isUrl(t.text) ? 'Lien' : 'Texte'} ${t.dir === 'in' ? 'de' : 'pour'} ${esc(t.peer)}` : who,
      t.size != null ? fmtSize(t.size) : '',
      active && t.rate ? `<span class="speed">${fmtSize(t.rate)}/s</span>` : '',
      t.mode && MODE[t.mode] ? MODE[t.mode] : '',
      t.error ? `<span class="status error">${esc(t.error)}</span>` : '',
    ].filter(Boolean).join(' · ').replace(/ · (<span class="badge)/g, ' $1');
    let acts = '';
    if (isText) {
      acts = `<button class="btn" data-copy="${t.id}">Copier</button>${isUrl(t.text) ? `<a class="btn dark" href="${esc(t.text.trim())}" target="_blank" rel="noopener noreferrer">Ouvrir</a>` : ''}`;
    } else if (t.dir === 'in' && t.url && t.status === 'done') {
      acts = `<a class="btn ${t.saved ? '' : 'primary'}" href="${esc(t.url)}" download="${esc(t.name)}">${t.saved ? 'Enregistrer à nouveau' : 'Enregistrer'}</a>${t.local ? `<a class="btn dark" href="${esc(t.url)}" target="_blank" rel="noopener" data-open="${t.id}">Ouvrir</a>` : ''}`;
    }
    return `<li class="tr ${t.dir}${isText ? ' text' : ''}">
      <div class="tr-row">
        <div class="ic">${isText ? (isUrl(t.text) ? ICONS.link : ICONS.note) : t.dir === 'in' ? ICONS.down : ICONS.up}</div>
        <div class="tr-text">
          <p class="tr-title">${esc(isText ? t.text.replace(/^https?:\/\//, '') : t.name)}</p>
          <p class="tr-meta">${meta}</p>
        </div>
        ${statusHtml(t, pct)}
      </div>
      ${active ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}
      ${acts ? `<div class="tr-acts">${acts}</div>` : ''}
    </li>`;
  }).join('');
}

$('#transfers').addEventListener('click', (e) => {
  const c = e.target.closest('[data-copy]');
  if (c) copyText(transfers.find((t) => t.id === c.dataset.copy)?.text || '');
  const o = e.target.closest('[data-open]');
  if (o && android) {
    e.preventDefault();
    const t = transfers.find((x) => x.id === o.dataset.open);
    if (t) androidSave(t, true);
    return;
  }
  const a = e.target.closest('a[download]');
  if (a) {
    const t = transfers.find((x) => x.url === a.getAttribute('href'));
    if (android) {
      e.preventDefault();
      if (t) androidSave(t);
      return;
    }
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
  if (!e.target.closest('[data-act="files"]')) return;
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
  if (!hasFiles(e) || !me || !devices.length) return;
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
  document.querySelectorAll('#dropTargets .pick-item').forEach((c) => c.classList.toggle('dragover', c.contains(e.target)));
});
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $('#dropOverlay').hidden = true;
  const files = e.dataTransfer.files;
  if (!files.length || !me || !devices.length) return;
  const card = e.target.closest?.('#dropTargets .pick-item');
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
    for (const d of devices) box.append(pickItem(d));
  }
  $('#dropOverlay').hidden = false;
}

document.addEventListener('paste', (e) => {
  if (!me || e.target.closest?.('input, textarea, [contenteditable]') || document.querySelector('dialog[open]')) return;
  const files = [...(e.clipboardData?.files || [])];
  const text = e.clipboardData?.getData('text/plain') || '';
  if (!files.length && !text.trim()) return;
  e.preventDefault();
  sendAnything(files, text);
});

// ================================================================ réglages
$('#settingsBtn').innerHTML = ICONS.gear;
$('#settingsBtn').addEventListener('click', () => openSettings('device'));
$('#meBtn').addEventListener('click', () => openSettings('device'));

function showTab(name) {
  document.querySelectorAll('#settingsDlg .tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
  document.querySelectorAll('#settingsDlg .panel').forEach((p) => { p.hidden = p.dataset.panel !== name; });
  if (name === 'members') loadUsers();
}
$('#settingsDlg .tabs').addEventListener('click', (e) => {
  const t = e.target.closest('.tab');
  if (t) showTab(t.dataset.tab);
});

function openSettings(tab) {
  $('#androidGroup').hidden = !android;
  if (android) $('#serverName').textContent = android.server().replace(/^https:\/\//, '');
  $('#nameInput').value = store.name;
  $('#autoSaveInput').checked = store.autoSave;
  renderNotif();
  $('#pwError').textContent = '';
  $('#pwForm').closest('details').open = false;
  renderAccount();
  renderMembers();
  showTab(tab);
  $('#settingsDlg').showModal();
}

function renderAccount() {
  if (!me) return;
  $('#accountName').textContent = me.username;
  $('#accountAvatar').textContent = (me.username[0] || '?').toUpperCase();
  $('#accountRole').textContent = me.admin ? 'Administrateur de ce Tossy' : 'Membre';
  $('#membersTab').hidden = !me.admin;
}

function renderNotif() {
  const supported = 'Notification' in window;
  const perm = android ? android.notifState() : supported ? Notification.permission : 'unsupported';
  $('#notifBtn').hidden = perm !== 'default';
  $('#notifState').textContent = {
    granted: 'Activées : tu es prévenu quand quelque chose arrive.',
    denied: android ? 'Bloquées dans les réglages d\'Android (Applis → Tossy).' : 'Bloquées dans les réglages du navigateur.',
    default: 'Être prévenu quand quelque chose arrive.',
    unsupported: 'Non disponibles sur ce navigateur.',
  }[perm];
}

$('#nameInput').addEventListener('change', () => {
  const name = $('#nameInput').value.trim().slice(0, 40);
  if (!name) return;
  store.name = name; save();
  wsSend({ type: 'rename', name });
  render();
});
$('#autoSaveInput').addEventListener('change', () => { store.autoSave = $('#autoSaveInput').checked; save(); });
$('#changeServerBtn').addEventListener('click', () => android?.changeServer());
$('#notifBtn').addEventListener('click', async () => { await askNotifications(); renderNotif(); });

function renderMembers() {
  const box = $('#memberList');
  if (!members.length) { box.innerHTML = '<div class="row-item"><span class="ri-sub">Aucun appareil pour l\'instant.</span></div>'; return; }
  const sorted = [...members].sort((a, b) => (b.id === store.deviceId) - (a.id === store.deviceId) || b.online - a.online);
  box.innerHTML = sorted.map((d) => {
    const self = d.id === store.deviceId;
    const state = self ? 'Cet appareil' : d.online ? 'En ligne' : timeAgo(d.lastSeen).replace(/^./, (c) => c.toUpperCase());
    return `<div class="row-item${d.online || self ? ' online' : ''}">
      <span class="mini-tile">${ICONS[d.kind] || ICONS.desktop}</span>
      <span class="ri-text"><span class="ri-title">${esc(d.name)}</span><span class="ri-sub">${esc(state)}</span></span>
      ${self ? '' : `<button class="btn small danger" data-forget="${esc(d.id)}">Retirer</button>`}
    </div>`;
  }).join('');
}
$('#memberList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-forget]');
  if (!b) return;
  const d = members.find((x) => x.id === b.dataset.forget);
  if (d && confirm(`Retirer « ${d.name} » ? Il sera déconnecté de ton compte.`)) wsSend({ type: 'forget', deviceId: d.id });
});

$('#pwForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#pwError').textContent = '';
  try {
    await api('/api/auth/password', { current: $('#pwCurrent').value, next: $('#pwNext').value });
    $('#pwCurrent').value = ''; $('#pwNext').value = '';
    $('#pwForm').closest('details').open = false;
    toast('Mot de passe changé ✓');
  } catch (err) {
    $('#pwError').textContent = err.message;
  }
});

$('#logoutBtn').addEventListener('click', async () => {
  if (!confirm('Se déconnecter ? Cet appareil sera retiré de ton compte.')) return;
  try { await api('/api/auth/logout', {}); } catch { /* on se déconnecte quand même */ }
  signedOut();
});

async function loadUsers() {
  const box = $('#userList');
  try {
    const { users } = await api('/api/admin/users');
    box.innerHTML = users.map((u) => `<div class="row-item">
      <span class="avatar small">${esc((u.username[0] || '?').toUpperCase())}</span>
      <span class="ri-text"><span class="ri-title">${esc(u.username)}${u.me ? ' <span class="tag">toi</span>' : ''}</span>
        <span class="ri-sub">${u.admin ? 'Administrateur · ' : ''}${u.devices} appareil${u.devices > 1 ? 's' : ''}</span></span>
      ${u.me ? '' : `<button class="btn small danger" data-del-user="${esc(u.id)}" data-name="${esc(u.username)}">Supprimer</button>`}
    </div>`).join('');
  } catch (err) {
    box.innerHTML = `<div class="row-item"><span class="ri-sub">${esc(err.message)}</span></div>`;
  }
}
$('#userList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-del-user]');
  if (!b || !confirm(`Supprimer le compte « ${b.dataset.name} » ? Ses appareils seront déconnectés et ses envois en attente effacés.`)) return;
  try { await api(`/api/admin/users/${b.dataset.delUser}`, null, 'DELETE'); loadUsers(); } catch (err) { toast(err.message); }
});

$('#inviteBtn').addEventListener('click', async () => {
  try {
    const { code } = await api('/api/admin/invites', {});
    $('#inviteUrl').value = `${location.origin}/#invite=${code}`;
    $('#inviteDlg').showModal();
    $('#inviteUrl').select();
  } catch (err) { toast(err.message); }
});
$('#inviteCopy').addEventListener('click', () => copyText($('#inviteUrl').value));

// ================================================================ notifications, bannière, toasts
window.tossyAndroidNotif = () => renderNotif();
async function askNotifications() {
  if (android) {
    if (android.notifState() === 'default') android.requestNotifications();
    return;
  }
  if (!('Notification' in window) || Notification.permission !== 'default') return;
  try { await Notification.requestPermission(); } catch { /* refusé */ }
}
async function notify(title, body) {
  if (android) { android.notify(title, body); return; }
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
  b.innerHTML = `<span>${esc(text)}</span>${action ? `<button class="btn small soft">${esc(action)}</button>` : ''}`;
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
  navigator.serviceWorker.register(`/sw.js?v=${document.querySelector('meta[name="tossy-build"]')?.content || 'dev'}`).catch((e) => console.warn('SW', e));
}

// ================================================================ en-tête
const onScroll = () => $('.top').classList.toggle('scrolled', window.scrollY > 4);
window.addEventListener('scroll', onScroll, { passive: true });

// ================================================================ démarrage
async function boot() {
  clearTempFiles();
  let status;
  try {
    status = await api('/api/auth/status');
  } catch {
    showAuth('login', 'Serveur injoignable. Réessaie dans un instant.');
    setTimeout(boot, 5000);
    return;
  }
  if (status.user) {
    if (hashInvite || hashLink) toast('Tu es déjà connecté sur cet appareil');
    return startApp(status.user);
  }
  if (hashLink) {
    try { return startApp((await api('/api/auth/link', { code: hashLink })).user); } catch (err) {
      showAuth('link', `${err.message}. Demande un nouveau QR code.`);
      return;
    }
  }
  if (hashInvite) return showAuth('register');
  showAuth(status.setup ? 'setup' : 'login');
}
boot().catch((err) => { console.error(err); window.tossyFail?.(`Erreur au démarrage : ${err.message}`); });
setInterval(() => { if (me && devices.some((d) => !d.online)) render(); }, 60_000);
