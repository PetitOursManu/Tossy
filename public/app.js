import { createRtc, clearTempFiles, removeTempFile } from './rtc.js';
import { takeShares } from './idb.js';
import { loadHistory, putItem, deleteItems, clearHistory } from './history.js';
import { t, tn, lang, locale, LANGS, langPref, setLangPref, browserLang, translatePage } from './i18n.js';

translatePage();
const tr = t; // même fonction, pour les endroits où « t » désigne un transfert

// ================================================================ utilitaires
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rid = (n = 16) => {
  const a = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fmtSize = (b) => {
  if (b == null) return '';
  const u = lang === 'fr' ? ['o', 'Ko', 'Mo', 'Go', 'To'] : ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  const s = `${b < 10 && i ? b.toFixed(1) : Math.round(b)} ${u[i]}`;
  return lang === 'fr' ? s.replace('.', ',') : s;
};
const timeAgo = (t) => {
  if (!t) return tr('jamais vu');
  const s = (Date.now() - t) / 1000;
  if (s < 60) return tr('vu à l\'instant');
  if (s < 3600) return tr('vu il y a {n} min', { n: Math.round(s / 60) });
  if (s < 86400) return tr('vu il y a {n} h', { n: Math.round(s / 3600) });
  return tr('vu il y a {n} j', { n: Math.round(s / 86400) });
};
const isUrl = (t) => /^https?:\/\/\S+$/i.test(t.trim());
const extOf = (name) => (/\.([a-z0-9]{1,12})$/i.exec(name || '')?.[1] || '').toLowerCase();

// Aperçus : type d'après le type MIME connu, sinon d'après l'extension.
const TYPES = {
  image: { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp' },
  audio: { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', weba: 'audio/webm' },
  video: { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg' },
  pdf: { pdf: 'application/pdf' },
  text: { txt: 'text/plain', md: 'text/plain', csv: 'text/plain', tsv: 'text/plain', json: 'text/plain', log: 'text/plain', ini: 'text/plain',
    yml: 'text/plain', yaml: 'text/plain', toml: 'text/plain', sh: 'text/plain', py: 'text/plain', js: 'text/plain', ts: 'text/plain',
    css: 'text/plain', c: 'text/plain', h: 'text/plain', cpp: 'text/plain', java: 'text/plain', kt: 'text/plain', sql: 'text/plain', srt: 'text/plain' },
};
function mimeOf(name) {
  const e = extOf(name);
  for (const map of Object.values(TYPES)) if (map[e]) return map[e];
  return '';
}
function previewKind(t) {
  if (!t.blob || t.kind === 'text') return null;
  const e = extOf(t.name);
  const m = String(t.mime || t.blob.type || '').toLowerCase();
  for (const kind of ['image', 'audio', 'video', 'pdf']) if (TYPES[kind][e] || (m && Object.values(TYPES[kind]).includes(m))) return kind;
  if ((TYPES.text[e] || m.startsWith('text/plain')) && t.blob.size <= 2 * 1024 * 1024) return 'text';
  return null;
}

async function api(url, body, method) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  const r = await fetch(url, {
    method: method || (body ? 'POST' : 'GET'),
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    signal: ctrl.signal,
  }).catch((e) => { throw new Error(t(e.name === 'AbortError' ? 'Le serveur ne répond pas' : 'Serveur injoignable')); })
    .finally(() => clearTimeout(timer));
  let data = {};
  try { data = await r.json(); } catch { /* vide */ }
  if (!r.ok) throw Object.assign(new Error(data.error ? t(data.error) : t('Erreur {status}', { status: r.status })), { status: r.status });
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
  send: svg('<path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4 20-7Z"/>'),
  share: svg('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>'),
  eye: svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'),
  open: svg('<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  save: svg('<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>'),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>'),
  crafty: svg('<path d="M4 20 14 10"/><path d="m14 4 6 6-4 4-6-6Z"/><path d="M4 16l4 4"/>'),
  bolt: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/></svg>',
  cloud: svg('<path d="M17.5 19H7a5 5 0 1 1 1-9.9A6 6 0 0 1 19.5 11 4 4 0 0 1 17.5 19Z"/>', 'stroke-width="2.4"'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>'),
};
const KIND_LABEL = { phone: t('Téléphone'), tablet: t('Tablette'), desktop: t('Ordinateur') };

// ================================================================ identité de l'appareil
// Dans l'appli Android, la page dispose d'un pont vers Android (enregistrement, partages, notifications).
const android = window.TossyAndroid || null;
// Dans l'appli Windows (zone de notification), un pont équivalent : dossier de réception, presse-papiers, notifications.
const desktop = window.TossyDesktop || null;
// Les styles propres à l'appli Windows (pas de barres de défilement, réglages en plein cadre) s'appuient sur cette classe.
if (desktop) document.documentElement.classList.add('in-desktop');
const ua = navigator.userAgent;
function guessKind() {
  if (android) return android.deviceKind();
  if (desktop) return 'desktop';
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
  if (/Android|iPhone|iPod|Mobile/i.test(ua)) return 'phone';
  return 'desktop';
}
function guessName() {
  if (android) return android.deviceName();
  if (desktop) return desktop.deviceName();
  const os = /Android/i.test(ua) ? 'Android' : /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad'
    : /Windows/i.test(ua) ? t('PC Windows') : /Mac OS X/i.test(ua) ? 'Mac' : /CrOS/i.test(ua) ? 'Chromebook' : /Linux/i.test(ua) ? t('PC Linux') : t('Appareil');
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
// Réglages du serveur (choisis par l'administrateur) : durée de l'activité, Crafty.
let settings = { historyHours: store.historyHours || 24, craftyUrl: '', craftyExts: [] };

// Liens reçus : #link=CODE (QR d'un appareil connecté) ou #invite=CODE (invitation).
const hashParams = new URLSearchParams(location.hash.slice(1));
const hashLink = hashParams.get('link') || hashParams.get('pair');
const hashInvite = hashParams.get('invite');
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
if (new URLSearchParams(location.search).has('r')) history.replaceState(null, '', '/'); // après « Réparer et recharger »

// ================================================================ connexion au compte
let authMode = 'login';
const AUTH_MODES = {
  login: { title: t('Connexion'), submit: t('Se connecter'), alt: true },
  setup: {
    title: t('Bienvenue sur ton Tossy'),
    intro: t('Crée le compte administrateur. Le code de configuration est affiché dans les logs du serveur (dans Coolify : ta ressource → Logs).'),
    submit: t('Créer mon compte'),
  },
  register: {
    title: t('Créer ton compte'),
    intro: t('Tu as été invité sur ce Tossy. Choisis un identifiant et un mot de passe.'),
    submit: t('Créer mon compte'),
  },
  link: {
    title: t('Code d\'appareil'),
    intro: t('Tape le code affiché sous le QR code, sur ton appareil déjà connecté.'),
    submit: t('Connecter cet appareil'),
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
    if (code.length < 4) { $('#authError').textContent = t('Tape le code à 6 caractères'); return; }
    url = '/api/auth/link'; body = { code };
  } else {
    if (!username || !password) { $('#authError').textContent = t('Remplis l\'identifiant et le mot de passe'); return; }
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
  $('#pwToggle').textContent = t(show ? 'Masquer' : 'Afficher');
});

function startApp(user) {
  ready();
  me = user;
  stopped = false;
  android?.sessionChanged?.();
  $('#authView').hidden = true;
  $('#appView').hidden = false;
  renderAccount();
  render();
  // La durée de l'activité vient du serveur : on la connaît avant de relire l'activité gardée.
  api('/api/config').then((c) => {
    if (c.iceServers) iceServers = c.iceServers;
    if (c.maxDropBytes) maxDropBytes = c.maxDropBytes;
    if (c.settings) applySettings(c.settings);
  }).catch(() => { /* hors ligne : dernière durée connue */ })
    .then(restoreHistory)
    .finally(() => {
      connect();
      loadShare();
    });
}

function applySettings(s) {
  const hoursChanged = s.historyHours !== settings.historyHours;
  settings = { ...settings, ...s };
  if (store.historyHours !== settings.historyHours) { store.historyHours = settings.historyHours; save(); }
  if (hoursChanged) pruneHistory();
  scheduleRender();
}

function signedOut(message) {
  stopped = true;
  me = null;
  devices = []; members = []; devicesKnown = false;
  // L'activité (fichiers reçus compris) ne reste pas sur un appareil déconnecté.
  transfers.forEach(dropUrl);
  transfers = [];
  clearHistory().catch(() => {});
  clearTempFiles();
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
    if (e.code === 4401) { signedOut(t('Cet appareil a été déconnecté de ton compte.')); return; }
    if (e.code === 4001) {
      showBanner(t('Tossy est ouvert ailleurs (un autre onglet ?).'), t('Utiliser ici'), () => { hideBanner(); connect(); });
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
      if (m.settings) applySettings(m.settings);
      setConnected(true);
      break;
    case 'devices':
      members = m.devices;
      devices = m.devices.filter((d) => d.id !== store.deviceId);
      devicesKnown = true;
      render();
      if (pendingShare && devices.length) flushShare();
      break;
    case 'settings':
      applySettings(m.settings);
      break;
    case 'link-code':
      showLinkCode(m.code, m.expires);
      break;
    case 'linked':
      if ($('#linkDlg').open) $('#linkDlg').close();
      toast(t('« {name} » est connecté ✓', { name: m.name }));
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
  $('#meBtn').title = t(on ? 'Connecté' : 'Connexion au serveur…');
}

// ================================================================ transferts
const rtc = createRtc({
  getIceServers: () => iceServers,
  sendSignal: (to, data) => wsSend({ type: 'signal', to, data }),
  onIncoming: (from) => {
    const peer = members.find((d) => d.id === from)?.name || tr('Appareil');
    let items = [];
    let mode = null;
    return {
      onMode: (md) => { mode = md; items.forEach((t) => update(t, { mode })); },
      onStart: (metas) => {
        items = metas.map((f) => addTransfer({ dir: 'in', peer, name: f.name, size: f.size, mime: f.type, done: 0, status: 'receiving', mode }));
      },
      onProgress: (i, bytes) => items[i] && progress(items[i], bytes),
      onFile: (i, file) => {
        const t = items[i];
        if (!t) return;
        update(t, { status: 'done', done: t.size, temp: file.tossyTemp, ...withBlob(file) });
        if (store.autoSave) download(t);
        notify(tr('Fichier reçu'), tr('{name} — de {peer}', { name: t.name, peer }));
      },
      onError: (err, i) => items.slice(i).forEach((t) => t.status !== 'done' && update(t, { status: 'error', error: tr(err.message) })),
    };
  },
});

let lastAt = 0;
function addTransfer(t) {
  t.id = rid(8);
  t.at = lastAt = Math.max(Date.now(), lastAt + 1); // ordre stable même pour plusieurs fichiers du même envoi
  transfers.unshift(t);
  if (transfers.length > 100) transfers.splice(100).forEach(forget);
  scheduleRender();
  persist(t);
  return t;
}
function update(t, patch) { Object.assign(t, patch); scheduleRender(); persist(t); }

// ---- activité gardée sur l'appareil (voir history.js)
const ACTIVE = ['sending', 'receiving', 'connecting'];
const KEEP_MAX = 512 * 1024 * 1024; // au-delà, le fichier n'est pas recopié dans le stockage de l'appareil
const FIELDS = ['id', 'at', 'dir', 'kind', 'peer', 'name', 'size', 'mime', 'text', 'mode', 'status', 'saved', 'dropId', 'error', 'url', 'local', 'temp'];

function persist(t) {
  if (ACTIVE.includes(t.status)) return; // seulement une fois terminé (ou échoué)
  const item = {};
  for (const k of FIELDS) if (t[k] !== undefined) item[k] = t[k];
  if (t.local) delete item.url; // adresse blob: valable seulement dans cette page
  if (t.blob && t.blob.size <= KEEP_MAX) item.blob = t.blob;
  putItem(item).catch(() => { /* stockage plein ou indisponible : l'activité reste en mémoire */ });
}

// Types qui s'exécuteraient dans la page s'ils étaient ouverts tels quels : servis comme fichier brut.
const UNSAFE_TYPE = /html|xml|svg|javascript|ecmascript/i;
function withBlob(blob) {
  const raw = blob.type || mimeOf(blob.name || '');
  const type = UNSAFE_TYPE.test(raw) ? 'application/octet-stream' : raw;
  const shown = type === blob.type ? blob : new Blob([blob], { type });
  return { blob, url: URL.createObjectURL(shown), local: true };
}
function dropUrl(t) { if (t.local && t.url?.startsWith('blob:')) URL.revokeObjectURL(t.url); }
function forget(t) { dropUrl(t); removeTempFile(t.temp); deleteItems([t.id]).catch(() => {}); }

async function restoreHistory() {
  const keep = new Set();
  try {
    const items = await loadHistory(settings.historyHours * 3600_000);
    const known = new Set(transfers.map((t) => t.id));
    for (const it of items) {
      if (known.has(it.id)) continue;
      if (it.temp) keep.add(it.temp);
      if (it.blob) Object.assign(it, withBlob(it.blob));
      else if (it.local) { it.local = false; it.gone = it.kind !== 'text'; }
      if (ACTIVE.includes(it.status)) Object.assign(it, { status: 'error', error: tr('interrompu') });
      transfers.push(it);
    }
    transfers.sort((a, b) => b.at - a.at);
  } catch { /* pas d'IndexedDB (navigation privée…) : activité en mémoire seulement */ }
  for (const t of transfers) if (t.temp) keep.add(t.temp);
  clearTempFiles(keep);
  scheduleRender();
}

function pruneHistory() {
  const limit = Date.now() - settings.historyHours * 3600_000;
  const old = transfers.filter((t) => t.at < limit && !ACTIVE.includes(t.status));
  if (!old.length) return;
  transfers = transfers.filter((t) => !old.includes(t));
  old.forEach(forget);
  scheduleRender();
}
setInterval(pruneHistory, 60_000);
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
  const items = files.map((f) => addTransfer({ dir: 'out', peer: dev.name, name: f.name, size: f.size, mime: f.type, done: 0, status: 'connecting', ...withBlob(f) }));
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
      update(t, { status: 'error', error: tr('trop gros pour le relais (max {size})', { size: fmtSize(maxDropBytes) }) });
      return resolve();
    }
    update(t, { mode: 'relay', status: 'sending', done: 0, startAt: 0, rate: 0 });
    const x = new XMLHttpRequest();
    x.open('POST', '/api/drop');
    x.setRequestHeader('X-Tossy-From', store.deviceId);
    x.setRequestHeader('X-Tossy-To', dev.id);
    x.setRequestHeader('X-Tossy-Name', encodeURIComponent(file.name || tr('fichier')));
    x.setRequestHeader('X-Tossy-Type', file.type || 'application/octet-stream');
    x.upload.onprogress = (e) => progress(t, e.loaded);
    x.onload = () => {
      let r = {};
      try { r = JSON.parse(x.responseText); } catch { /* vide */ }
      if (x.status === 200) update(t, { status: r.online ? 'relayed' : 'waiting', dropId: r.id, done: file.size });
      else update(t, { status: 'error', error: r.error ? tr(r.error) : tr('erreur {status}', { status: x.status }) });
      if (x.status === 401) signedOut(tr('Ta session a expiré, reconnecte-toi.'));
      resolve();
    };
    x.onerror = () => { update(t, { status: 'error', error: tr('réseau indisponible') }); resolve(); };
    x.send(file);
  });
}

function sendTextTo(dev, text) {
  text = text.trim();
  if (!text) return;
  store.lastTarget = dev.id; save();
  const ref = rid(6);
  const t = addTransfer({ dir: 'out', kind: 'text', peer: dev.name, text, status: 'sending', ref });
  if (!wsSend({ type: 'text', to: dev.id, text, ref })) update(t, { status: 'error', error: tr('hors connexion') });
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
    notify(tr('Texte de {peer}', { peer: d.fromName }), d.text.slice(0, 120));
    return;
  }
  const fetchMax = android ? 200 * 1024 * 1024 : KEEP_MAX;
  if (d.size > fetchMax) {
    // Très gros fichier : il reste sur le serveur jusqu'à ce qu'on l'enregistre.
    const t = addTransfer({ dir: 'in', peer: d.fromName, name: d.name, size: d.size, mime: d.mime, done: d.size, status: 'done', mode: 'relay', url: `/api/drop/${d.id}`, dropId: d.id });
    if (store.autoSave) download(t);
    notify(tr('Fichier reçu'), tr('{name} — de {peer}', { name: d.name, peer: d.fromName }));
    return;
  }
  // Sinon il est rapatrié sur l'appareil : aperçu, renvoi et activité gardée après un rechargement.
  const t = addTransfer({ dir: 'in', peer: d.fromName, name: d.name, size: d.size, mime: d.mime, done: 0, status: 'receiving', mode: 'relay', dropId: d.id });
  const x = new XMLHttpRequest();
  x.open('GET', `/api/drop/${encodeURIComponent(d.id)}`);
  x.responseType = 'blob';
  x.onprogress = (e) => progress(t, e.loaded);
  x.onload = () => {
    if (x.status !== 200) { update(t, { status: 'error', error: x.status === 404 ? tr('expiré ou déjà récupéré') : tr('erreur {status}', { status: x.status }) }); return; }
    markSeen(d.id);
    const file = new File([x.response], d.name, { type: d.mime || x.response.type || '' });
    update(t, { status: 'done', done: d.size, ...withBlob(file) });
    if (store.autoSave) download(t);
    notify(tr('Fichier reçu'), tr('{name} — de {peer}', { name: d.name, peer: d.fromName }));
  };
  x.onerror = () => update(t, { status: 'error', error: tr('réseau indisponible') });
  x.send();
}

function download(t) {
  if (android) {
    androidSave(t);
    return;
  }
  const a = document.createElement('a');
  a.href = t.url;
  a.download = t.name || tr('fichier');
  document.body.append(a);
  a.click();
  a.remove();
  if (t.dropId && t.dir === 'in') markSeen(t.dropId);
  update(t, { saved: true });
}

// Enregistre un fichier reçu dans Téléchargements/Tossy (appli Android).
async function androidSave(t, open = false) {
  if (t.dropId && t.dir === 'in') markSeen(t.dropId);
  update(t, { saved: true });
  try {
    if (!t.blob) {
      android.downloadUrl(new URL(t.url, location.href).href, t.name || tr('fichier'), '');
      return;
    }
    const blob = t.blob;
    const id = android.beginFile(t.name || tr('fichier'), blob.type || mimeOf(t.name || '') || 'application/octet-stream');
    if (!id) throw new Error(tr('écriture impossible'));
    const CHUNK = 768 * 1024;
    for (let o = 0; o < blob.size; o += CHUNK) {
      const buf = new Uint8Array(await blob.slice(o, o + CHUNK).arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      if (!android.writeChunk(id, btoa(bin))) throw new Error(tr('écriture impossible'));
    }
    android.endFile(id, open);
  } catch (err) {
    toast(tr('Enregistrement impossible : {error}', { error: err.message }));
  }
}

async function copyText(text, silent) {
  if (android || desktop) {
    (android || desktop).copy(text);
    toast(t(silent ? 'Texte reçu et copié dans le presse-papiers ✓' : 'Copié ✓'));
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast(t(silent ? 'Texte reçu et copié dans le presse-papiers ✓' : 'Copié ✓'));
  } catch {
    if (!silent) toast(t('Copie impossible : sélectionne le texte à la main'));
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
    <span class="dev-state">${d.online ? t('En ligne') : esc(t('Hors ligne · {seen}', { seen: timeAgo(d.lastSeen) }))}</span></span>`;
  return el;
}

function chooseTarget(what) {
  if (!devices.length) {
    toast(t('Ajoute d\'abord un autre appareil'));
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
  if (files?.length) return files.length === 1 ? `${files[0].name} (${fmtSize(files[0].size)})` : tn(files.length, '{n} fichier', '{n} fichiers');
  const short = `${text.slice(0, 60)}${text.length > 60 ? '…' : ''}`;
  return text ? (lang === 'fr' ? `« ${short} »` : `“${short}”`) : '';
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
  if (android || desktop) {
    // Partage reçu par l'appli (menu Partager d'Android, « Envoyer vers » de Windows) : liste via le pont,
    // contenu servi par l'appli à /__tossy_share/<id>.
    const s = JSON.parse((android || desktop).takeShare() || 'null');
    if (!s) return;
    try {
      files = await Promise.all(s.files.map(async (f) => {
        const r = await fetch(`/__tossy_share/${encodeURIComponent(f.id)}`);
        if (!r.ok) throw new Error(f.name);
        return new File([await r.blob()], f.name, { type: f.mime });
      }));
    } catch (err) {
      toast(t('Lecture impossible : {error}', { error: err.message }));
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
window.tossyDesktopShare = window.tossyAndroidShare;

async function flushShare() {
  const s = pendingShare;
  if (!s) return;
  if (!devices.length) { openLink(); toast(t('Ajoute un appareil : l\'envoi partira juste après')); return; }
  pendingShare = null;
  const sent = await sendAnything(s.files, s.text);
  if (sent && devices.length === 1) toast(t('Envoi vers {name}…', { name: devices[0].name }));
}

// ================================================================ ajout d'un appareil (QR code)
let linkTimer = null;
function openLink() {
  $('#linkCodeShow').textContent = '······';
  $('#qr').innerHTML = '';
  $('#linkInfo').textContent = '';
  if (!$('#linkDlg').open) $('#linkDlg').showModal();
  if (!wsSend({ type: 'link-create' })) $('#linkInfo').textContent = t('Pas de connexion au serveur, réessaie dans un instant.');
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
      ? t('Ou ouvre {host}, touche « Utiliser un code d\'appareil » et tape ce code. Valable {time}.', { host: location.host, time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` })
      : t('Code expiré — ferme et rouvre cette fenêtre.');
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
      <svg class="target" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18"/><circle cx="20" cy="20" r="10"/><circle cx="20" cy="20" r="3.5"/></svg>
      <div class="dev-text">
        <div class="dev-name"><h3>${esc(d.name)}</h3>${last ? `<span class="tag">${t('Dernier')}</span>` : ''}</div>
        <p class="dev-sub">${KIND_LABEL[d.kind] || t('Appareil')}</p>
        <p class="dev-state">${d.online ? t('En ligne') : esc(t('Hors ligne · {seen} — recevra à sa prochaine ouverture', { seen: timeAgo(d.lastSeen) }))}</p>
      </div>
    </div>
    <div class="dev-actions">
      <button class="btn primary" data-act="files">${ICONS.clip} ${t('Envoyer un fichier')}</button>
      <button class="btn soft" data-act="text" title="${t('Texte')}" aria-label="${t('Texte')}">${ICONS.note}<span>${t('Texte')}</span></button>
    </div>
  </article>`;
}

function render() {
  $('#meName').textContent = store.name;
  const has = devices.length > 0;
  $('#emptyState').hidden = has || !devicesKnown;
  const sorted = [...devices].sort((a, b) => (b.id === store.lastTarget) - (a.id === store.lastTarget) || b.online - a.online);
  $('#devices').innerHTML = has
    ? sorted.map(deviceCard).join('') + `<button class="add-device" data-link>${ICONS.plus}<span>${t('Ajouter un appareil')}</span><small>${t('un QR code à scanner, sans mot de passe')}</small></button>`
    : '';
  $('#devices').hidden = !has;
  const mobile = store.kind !== 'desktop';
  $('#hint').innerHTML = android
    ? t('Depuis n\'importe quelle appli, fais <b>Partager → Tossy</b>.')
    : desktop
    ? t('Glisse des fichiers ici, colle avec <kbd>Ctrl+V</kbd>, ou fais un clic droit sur un fichier → <b>Envoyer vers → Tossy</b>.')
    : mobile
    ? t('Depuis n\'importe quelle appli, fais <b>Partager → Tossy</b> (installe l\'appli d\'abord).')
    : t('Glisse des fichiers ici, colle avec <kbd>Ctrl+V</kbd>, ou fais <b>Partager → Tossy</b> sur Android.');
  $('#hint').hidden = !has;
  renderMembers();
  renderTransfers();
}

const MODE = {
  lan: `<span class="badge lan">${ICONS.bolt} ${t('Réseau local')}</span>`,
  p2p: `<span class="badge p2p">${t('Direct')}</span>`,
  turn: `<span class="badge turn">${ICONS.cloud} ${t('Relais')}</span>`,
  relay: `<span class="badge relay">${ICONS.cloud} ${t('Via le serveur')}</span>`,
};

function statusHtml(t, pct) {
  switch (t.status) {
    case 'connecting': return `<span class="status">${tr('Connexion…')}</span>`;
    case 'sending':
    case 'receiving': return t.size ? `<span class="status">${pct} %</span>` : '<span class="status">…</span>';
    case 'done': return t.dir === 'in' && t.kind !== 'text' ? '' : `<span class="status ok">${tr('✓ Terminé')}</span>`;
    case 'relayed': return `<span class="status ok">${tr('✓ Envoyé')}</span>`;
    case 'waiting': return `<span class="status">${tr('En attente<br>de récupération')}</span>`;
    case 'delivered': return `<span class="status ok">${tr('✓ Récupéré')}</span>`;
    case 'error': return `<span class="status error">${tr('Échec')}</span>`;
    default: return '';
  }
}

// Chaque ligne n'est recréée que si son contenu a changé : une musique en cours de lecture
// ou une miniature ne sont pas interrompues par la progression d'un autre transfert.
const rowCache = new Map();
function renderTransfers() {
  $('#activityEmpty').hidden = transfers.length > 0;
  $('#clearBtn').hidden = !transfers.length;
  const next = new Map();
  const nodes = transfers.map((t) => {
    const html = rowHtml(t);
    let c = rowCache.get(t.id);
    if (!c || c.html !== html) {
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      c = { html, el: tpl.content.firstElementChild };
    }
    next.set(t.id, c);
    return c.el;
  });
  rowCache.clear();
  for (const [k, v] of next) rowCache.set(k, v);
  $('#transfers').replaceChildren(...nodes);
}

function rowHtml(t) {
  const active = ACTIVE.includes(t.status) && t.size;
  const pct = active ? Math.min(100, Math.round((t.done / t.size) * 100) || 0) : 0;
  const who = tr(t.dir === 'in' ? 'De {peer}' : 'À {peer}', { peer: esc(t.peer) });
  const isText = t.kind === 'text';
  const pv = previewKind(t);
  const meta = [
    isText ? tr(`${isUrl(t.text) ? 'Lien' : 'Texte'} ${t.dir === 'in' ? 'de' : 'pour'} {peer}`, { peer: esc(t.peer) }) : who,
    t.size != null ? fmtSize(t.size) : '',
    active && t.rate ? `<span class="speed">${fmtSize(t.rate)}/s</span>` : '',
    !ACTIVE.includes(t.status) ? `<span>${esc(clock(t.at))}</span>` : '',
    t.mode && MODE[t.mode] ? MODE[t.mode] : '',
    t.error ? `<span class="status error">${esc(t.error)}</span>` : '',
    t.gone ? `<span>${tr('plus disponible ici')}</span>` : '',
  ].filter(Boolean).join(' · ').replace(/ · (<span class="badge)/g, ' $1');

  const acts = [];
  const b = (act, icon, fr, cls = '') => { const label = tr(fr); return `<button class="btn ${cls}" data-act="${act}" data-id="${t.id}" title="${label}" aria-label="${label}">${ICONS[icon]}<span>${label}</span></button>`; };
  const open = tr('Ouvrir');
  if (isText) {
    acts.push(b('copy', 'copy', 'Copier'));
    if (isUrl(t.text)) acts.push(`<a class="btn dark" href="${esc(t.text.trim())}" target="_blank" rel="noopener noreferrer" title="${open}" aria-label="${open}">${ICONS.open}<span>${open}</span></a>`);
    acts.push(b('resend', 'send', 'Renvoyer'));
  } else if (t.status === 'done' || (t.dir === 'out' && t.blob && !ACTIVE.includes(t.status))) {
    if (t.dir === 'in' && t.url) {
      acts.push(`<a class="btn ${t.saved ? '' : 'primary'}" href="${esc(t.url)}" download="${esc(t.name)}" data-id="${t.id}">${ICONS.save}<span>${tr(t.saved ? 'Réenregistrer' : 'Enregistrer')}</span></a>`);
    }
    if (t.blob) {
      if (pv && pv !== 'audio' && !(pv === 'pdf' && android)) acts.push(b('view', 'eye', 'Aperçu'));
      if (t.dir === 'in') acts.push(android || desktop ? b('open', 'open', 'Ouvrir') : `<a class="btn" href="${esc(t.url)}" target="_blank" rel="noopener" title="${open}" aria-label="${open}">${ICONS.open}<span>${open}</span></a>`);
      acts.push(b('reshare', 'send', t.dir === 'in' ? 'Repartager' : 'Renvoyer'));
      if (craftyFor(t)) acts.push(`<button class="btn crafty" data-act="crafty" data-id="${t.id}" title="${tr('Ouvrir dans Crafty')}" aria-label="${tr('Ouvrir dans Crafty')}"><img class="crafty-logo" src="${esc(settings.craftyUrl)}/brand/crafty-64.png" alt="">${ICONS.crafty}<span>${tr('Ouvrir dans Crafty')}</span></button>`);
      if (!android && canShareFile(t)) acts.push(b('share', 'share', 'Partager'));
    }
  }
  const icon = pv === 'image'
    ? `<button class="ic thumb" data-act="view" data-id="${t.id}" aria-label="${tr('Aperçu de {name}', { name: esc(t.name) })}"><img src="${esc(t.url)}" alt="" loading="lazy"></button>`
    : `<div class="ic">${isText ? (isUrl(t.text) ? ICONS.link : ICONS.note) : t.dir === 'in' ? ICONS.down : ICONS.up}</div>`;
  return `<li class="tr ${t.dir}${isText ? ' text' : ''}">
    <div class="tr-row">
      ${icon}
      <div class="tr-text">
        <p class="tr-title${isText ? ' selectable' : ''}">${esc(isText ? t.text.replace(/^https?:\/\//, '') : t.name)}</p>
        <p class="tr-meta">${meta}</p>
      </div>
      ${statusHtml(t, pct)}
    </div>
    ${active ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}
    ${pv === 'audio' ? `<audio class="player" controls preload="metadata" src="${esc(t.url)}" data-for="${t.id}"></audio>` : ''}
    ${acts.length ? `<div class="tr-acts">${acts.join('')}</div>` : ''}
  </li>`.trim();
}

const clock = (at) => {
  const d = new Date(at);
  const hm = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return new Date().toDateString() === d.toDateString() ? hm : `${d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} ${hm}`;
};
const fileOf = (t) => (t.blob instanceof File && t.blob.name === t.name ? t.blob : new File([t.blob], t.name || tr('fichier'), { type: t.blob.type || mimeOf(t.name) }));
const canShareFile = (t) => !!navigator.canShare && t.blob.size < 200 * 1024 * 1024 && (() => { try { return navigator.canShare({ files: [fileOf(t)] }); } catch { return false; } })();
const craftyFor = (t) => !!settings.craftyUrl && settings.craftyExts.includes(extOf(t.name));

// logo de Crafty pris sur son serveur ; s'il ne charge pas, le bouton garde son icône dessinée.
$('#transfers').addEventListener('error', (e) => {
  if (e.target.classList?.contains('crafty-logo')) e.target.closest('.btn')?.classList.add('no-logo');
}, true);
$('#transfers').addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act], a[download]');
  if (!el) return;
  const t = transfers.find((x) => x.id === el.dataset.id);
  if (el.matches('a[download]')) {
    if (android) { e.preventDefault(); if (t) androidSave(t); return; }
    if (t) { t.saved = true; if (t.dropId) markSeen(t.dropId); update(t, {}); }
    return;
  }
  if (!t) return;
  switch (el.dataset.act) {
    case 'copy': copyText(t.text || ''); break;
    case 'resend': { const dev = await chooseTarget(describe(null, t.text)); if (dev) sendTextTo(dev, t.text); break; }
    case 'reshare': { const f = fileOf(t); const dev = await chooseTarget(describe([f])); if (dev) sendFilesTo(dev, [f]); break; }
    case 'open': if (android) androidSave(t, true); else desktop?.open(t.url); break;
    case 'view': openViewer(t); break;
    case 'crafty': openInCrafty(t); break;
    case 'share':
      try { await navigator.share({ files: [fileOf(t)], title: t.name }); } catch (err) { if (err.name !== 'AbortError') toast(tr('Partage impossible')); }
      break;
  }
});

// ---- aperçu en grand (image, vidéo, PDF, texte)
async function openViewer(t) {
  const box = $('#viewBody');
  const kind = previewKind(t);
  $('#viewTitle').textContent = t.name;
  box.className = `viewer ${kind}`;
  box.innerHTML = '';
  if (kind === 'image') box.innerHTML = `<img src="${esc(t.url)}" alt="${esc(t.name)}">`;
  else if (kind === 'video') box.innerHTML = `<video src="${esc(t.url)}" controls autoplay playsinline></video>`;
  else if (kind === 'pdf') box.innerHTML = `<iframe src="${esc(t.url)}" title="${esc(t.name)}"></iframe>`;
  else if (kind === 'text') {
    const pre = document.createElement('pre');
    pre.textContent = await t.blob.text();
    box.append(pre);
  } else return;
  $('#viewDlg').showModal();
}
$('#viewDlg').addEventListener('close', () => { if (!$('#viewDlg').open) $('#viewBody').innerHTML = ''; }); // arrête une vidéo en cours

// ---- ouvrir dans Crafty
// Crafty (une autre appli, sur son propre serveur) ouvre sa page /import dans une nouvelle fenêtre ;
// cette page annonce qu'elle est prête, Tossy lui passe le fichier par postMessage, et Crafty demande
// confirmation avant de l'enregistrer dans l'espace de la personne et de l'ouvrir dans la bonne application.
// La fenêtre est ouverte tout de suite (au clic), sinon le navigateur la bloquerait.
function openInCrafty(t) {
  const origin = settings.craftyUrl;
  const win = window.open(`${origin}/import`, 'tossy-crafty');
  if (!win) { toast(tr('Fenêtre bloquée : autorise les fenêtres pour ce site')); return; }
  const file = fileOf(t);
  let sent = false;
  const onMsg = (e) => {
    if (e.source !== win || e.origin !== origin || !e.data || typeof e.data !== 'object') return;
    if (e.data.type === 'crafty-import:ready' && !sent) {
      sent = true;
      win.postMessage({ type: 'crafty-import:file', v: 1, from: 'Tossy', name: file.name, file }, origin);
    } else if (e.data.type === 'crafty-import:done') stop();
  };
  const timer = setInterval(() => { if (win.closed) stop(); }, 1500);
  const limit = setTimeout(stop, 20 * 60_000); // le temps de se connecter à Crafty si besoin
  function stop() { window.removeEventListener('message', onMsg); clearInterval(timer); clearTimeout(limit); }
  window.addEventListener('message', onMsg);
}

$('#clearBtn').addEventListener('click', () => {
  const gone = transfers.filter((t) => !ACTIVE.includes(t.status));
  transfers = transfers.filter((t) => ACTIVE.includes(t.status));
  gone.forEach((t) => { dropUrl(t); removeTempFile(t.temp); });
  deleteItems(gone.map((t) => t.id)).catch(() => {});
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
  $('#textTitle').textContent = t('Envoyer un texte à {name}', { name: dev.name });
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
  else toast(t('Lâche les fichiers sur l\'appareil de destination'));
});

function showDropOverlay() {
  const box = $('#dropTargets');
  box.innerHTML = '';
  if (devices.length === 1) {
    $('#dropTitle').textContent = t('Lâche pour envoyer à {name}', { name: devices[0].name });
  } else {
    $('#dropTitle').textContent = t('Lâche sur l\'appareil de destination');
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
  if (name === 'members') { loadUsers(); loadAdminSettings(); }
}
$('#settingsDlg .tabs').addEventListener('click', (e) => {
  const t = e.target.closest('.tab');
  if (t) showTab(t.dataset.tab);
});

function openSettings(tab) {
  $('#androidGroup').hidden = !android;
  if (android) $('#serverName').textContent = android.server().replace(/^https:\/\//, '');
  $('#desktopGroup').hidden = $('#folderRow').hidden = !desktop;
  if (desktop) $('#autoSaveSub').textContent = t('Les fichiers reçus vont dans le dossier ci-dessous dès leur arrivée.');
  renderDesktop();
  $('#nameInput').value = store.name;
  $('#autoSaveInput').checked = store.autoSave;
  $('#langSelect').value = langPref();
  $('#themeSelect').value = themePref();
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
  $('#accountRole').textContent = t(me.admin ? 'Administrateur de ce Tossy' : 'Membre');
  $('#membersTab').hidden = !me.admin;
}

function renderNotif() {
  const supported = 'Notification' in window;
  const perm = android ? android.notifState() : desktop ? 'granted' : supported ? Notification.permission : 'unsupported';
  $('#notifBtn').hidden = perm !== 'default';
  $('#notifState').textContent = {
    granted: t(desktop ? 'Affichées par Windows quand Tossy est caché.' : 'Activées : tu es prévenu quand quelque chose arrive.'),
    denied: t(android ? 'Bloquées dans les réglages d\'Android (Applis → Tossy).' : 'Bloquées dans les réglages du navigateur.'),
    default: t('Être prévenu quand quelque chose arrive.'),
    unsupported: t('Non disponibles sur ce navigateur.'),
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
// Langue : « Automatique » suit le navigateur ; changer de langue recharge la page.
$('#langSelect').innerHTML = [['auto', t('Automatique ({lang})', { lang: LANGS[browserLang()] })], ...Object.entries(LANGS)]
  .map(([v, label]) => `<option value="${v}">${esc(label)}</option>`).join('');
$('#langSelect').addEventListener('change', () => { setLangPref($('#langSelect').value); location.reload(); });
// Thème : clair par défaut (comme les maquettes), sombre, ou celui de l'appareil. Appliqué tout de suite.
const THEME_KEY = 'tossy:theme';
const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
const themePref = () => { try { return localStorage.getItem(THEME_KEY) || 'light'; } catch { return 'light'; } };
function applyTheme() {
  const p = themePref();
  const dark = p === 'dark' || (p === 'auto' && !!darkQuery?.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
darkQuery?.addEventListener?.('change', applyTheme);
$('#themeSelect').addEventListener('change', () => {
  try { localStorage.setItem(THEME_KEY, $('#themeSelect').value); } catch { /* stockage indisponible */ }
  applyTheme();
});
applyTheme();
$('#changeServerBtn').addEventListener('click', () => android?.changeServer());

// Appli Windows : dossier de réception, lancement au démarrage, serveur.
function renderDesktop() {
  if (!desktop) return;
  // Le chemin passe à la ligne après un « \ » plutôt qu'au milieu d'un nom de dossier.
  const folder = desktop.folder(), name = $('#folderName');
  name.replaceChildren();
  name.title = folder;
  folder.split(/(?<=[\\/])/).forEach((part, i) => { if (i) name.append(document.createElement('wbr')); name.append(part); });
  $('#autostartInput').checked = desktop.autostart();
  $('#desktopServerName').textContent = desktop.server().replace(/^https:\/\//, '');
}
window.tossyDesktopState = renderDesktop;
// « Ouvrir » un fichier pas encore enregistré : l'appli demande de l'enregistrer d'abord, puis l'ouvre.
window.tossyDesktopOpenMissing = (url) => {
  const t = transfers.find((x) => x.url && new URL(x.url, location.href).href === url);
  if (t) download(t);
};
$('#openFolderBtn').addEventListener('click', () => desktop?.openFolder());
$('#pickFolderBtn').addEventListener('click', () => desktop?.pickFolder());
$('#autostartInput').addEventListener('change', () => desktop?.setAutostart($('#autostartInput').checked));
$('#desktopServerBtn').addEventListener('click', () => desktop?.changeServer());
$('#notifBtn').addEventListener('click', async () => { await askNotifications(); renderNotif(); });

function renderMembers() {
  const box = $('#memberList');
  if (!members.length) { box.innerHTML = `<div class="row-item"><span class="ri-sub">${t('Aucun appareil pour l\'instant.')}</span></div>`; return; }
  const sorted = [...members].sort((a, b) => (b.id === store.deviceId) - (a.id === store.deviceId) || b.online - a.online);
  box.innerHTML = sorted.map((d) => {
    const self = d.id === store.deviceId;
    const state = self ? t('Cet appareil') : d.online ? t('En ligne') : timeAgo(d.lastSeen).replace(/^./, (c) => c.toUpperCase());
    return `<div class="row-item${d.online || self ? ' online' : ''}">
      <span class="mini-tile">${ICONS[d.kind] || ICONS.desktop}</span>
      <span class="ri-text"><span class="ri-title">${esc(d.name)}</span><span class="ri-sub">${esc(state)}</span></span>
      ${self ? '' : `<button class="btn small danger" data-forget="${esc(d.id)}">${t('Retirer')}</button>`}
    </div>`;
  }).join('');
}
$('#memberList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-forget]');
  if (!b) return;
  const d = members.find((x) => x.id === b.dataset.forget);
  if (d && confirm(t('Retirer « {name} » ? Il sera déconnecté de ton compte.', { name: d.name }))) wsSend({ type: 'forget', deviceId: d.id });
});

$('#pwForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#pwError').textContent = '';
  try {
    await api('/api/auth/password', { current: $('#pwCurrent').value, next: $('#pwNext').value });
    $('#pwCurrent').value = ''; $('#pwNext').value = '';
    $('#pwForm').closest('details').open = false;
    toast(t('Mot de passe changé ✓'));
  } catch (err) {
    $('#pwError').textContent = err.message;
  }
});

$('#logoutBtn').addEventListener('click', async () => {
  if (!confirm(t('Se déconnecter ? Cet appareil sera retiré de ton compte.'))) return;
  try { await api('/api/auth/logout', {}); } catch { /* on se déconnecte quand même */ }
  signedOut();
});

async function loadUsers() {
  const box = $('#userList');
  try {
    const { users } = await api('/api/admin/users');
    box.innerHTML = users.map((u) => `<div class="row-item">
      <span class="avatar small">${esc((u.username[0] || '?').toUpperCase())}</span>
      <span class="ri-text"><span class="ri-title">${esc(u.username)}${u.me ? ` <span class="tag">${t('toi')}</span>` : ''}</span>
        <span class="ri-sub">${u.admin ? `${t('Administrateur')} · ` : ''}${tn(u.devices, '{n} appareil', '{n} appareils')}</span></span>
      ${u.me ? '' : `<span class="ri-btns">
        <button class="btn small soft" data-pw-user="${esc(u.id)}" data-name="${esc(u.username)}">${t('Mot de passe')}</button>
        <button class="btn small danger" data-del-user="${esc(u.id)}" data-name="${esc(u.username)}">${t('Supprimer')}</button></span>`}
    </div>`).join('');
  } catch (err) {
    box.innerHTML = `<div class="row-item"><span class="ri-sub">${esc(err.message)}</span></div>`;
  }
}
$('#userList').addEventListener('click', async (e) => {
  const pw = e.target.closest('[data-pw-user]');
  if (pw) return openUserDlg({ id: pw.dataset.pwUser, username: pw.dataset.name });
  const b = e.target.closest('[data-del-user]');
  if (!b || !confirm(t('Supprimer le compte « {name} » ? Ses appareils seront déconnectés et ses envois en attente effacés.', { name: b.dataset.name }))) return;
  try { await api(`/api/admin/users/${b.dataset.delUser}`, null, 'DELETE'); loadUsers(); } catch (err) { toast(err.message); }
});

// Création d'un compte permanent (ou nouveau mot de passe d'un compte existant).
let userDlgFor = null;
function openUserDlg(user) {
  userDlgFor = user;
  $('#userDlgTitle').textContent = user ? t('Nouveau mot de passe pour {name}', { name: user.username }) : t('Créer un compte');
  $('#userDlgIntro').textContent = user
    ? t('Choisis-en un nouveau et donne-le à la personne : elle pourra le changer dans l\'onglet Compte. Ses appareils restent connectés.')
    : t('Le compte est permanent (pas d\'invitation qui expire). Donne l\'identifiant et le mot de passe à la personne : elle pourra changer de mot de passe ensuite.');
  $('#newUserName').closest('.field').hidden = !!user;
  $('#newUserAdminRow').hidden = !!user;
  $('#newUserName').value = '';
  $('#newUserPw').value = '';
  $('#newUserAdmin').checked = false;
  $('#userDlgError').textContent = '';
  $('#userDlgSubmit').textContent = t(user ? 'Enregistrer' : 'Créer le compte');
  $('#userDlg').showModal();
  setTimeout(() => (user ? $('#newUserPw') : $('#newUserName')).focus(), 30);
}
$('#createUserBtn').addEventListener('click', () => openUserDlg(null));
$('#newUserGen').addEventListener('click', () => {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const r = crypto.getRandomValues(new Uint8Array(14));
  $('#newUserPw').value = Array.from(r, (x) => abc[x % abc.length]).join('');
  $('#newUserPw').type = 'text';
});
$('#userForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#userDlgError').textContent = '';
  const btn = $('#userDlgSubmit');
  btn.disabled = true;
  try {
    if (userDlgFor) {
      await api(`/api/admin/users/${userDlgFor.id}/password`, { password: $('#newUserPw').value });
      toast(t('Mot de passe changé ✓'));
    } else {
      await api('/api/admin/users', { username: $('#newUserName').value.trim(), password: $('#newUserPw').value, admin: $('#newUserAdmin').checked });
      toast(t('Compte créé ✓'));
    }
    $('#userDlg').close();
    loadUsers();
  } catch (err) {
    $('#userDlgError').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

// Réglages du serveur : durée de l'activité, Crafty.
async function loadAdminSettings() {
  try {
    const s = await api('/api/admin/settings');
    $('#historyHours').value = String(s.historyHours);
    $('#craftyUrl').value = s.craftyUrl;
    $('#craftyExts').value = s.craftyExts.join(', ');
    $('#craftyError').textContent = '';
  } catch (err) { toast(err.message); }
}
async function saveAdminSettings(patch, okMsg) {
  const s = await api('/api/admin/settings', patch, 'PUT');
  applySettings(s);
  toast(okMsg);
  return s;
}
$('#historyHours').addEventListener('change', () => {
  saveAdminSettings({ historyHours: Number($('#historyHours').value) }, t('Durée enregistrée ✓')).catch((err) => toast(err.message));
});
$('#craftyForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#craftyError').textContent = '';
  try {
    const s = await saveAdminSettings({ craftyUrl: $('#craftyUrl').value, craftyExts: $('#craftyExts').value }, t('Crafty enregistré ✓'));
    $('#craftyUrl').value = s.craftyUrl;
    $('#craftyExts').value = s.craftyExts.join(', ');
  } catch (err) { $('#craftyError').textContent = err.message; }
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
  if (desktop) return;
  if (android) {
    if (android.notifState() === 'default') android.requestNotifications();
    return;
  }
  if (!('Notification' in window) || Notification.permission !== 'default') return;
  try { await Notification.requestPermission(); } catch { /* refusé */ }
}
async function notify(title, body) {
  if (android || desktop) { (android || desktop).notify(title, body); return; }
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
  let status;
  try {
    status = await api('/api/auth/status');
  } catch {
    showAuth('login', t('Serveur injoignable. Réessaie dans un instant.'));
    setTimeout(boot, 5000);
    return;
  }
  if (status.user) {
    if (hashInvite || hashLink) toast(t('Tu es déjà connecté sur cet appareil'));
    return startApp(status.user);
  }
  if (hashLink) {
    try { return startApp((await api('/api/auth/link', { code: hashLink })).user); } catch (err) {
      showAuth('link', t('{error}. Demande un nouveau QR code.', { error: err.message }));
      return;
    }
  }
  if (hashInvite) return showAuth('register');
  showAuth(status.setup ? 'setup' : 'login');
}
boot().catch((err) => { console.error(err); window.tossyFail?.(t('Erreur au démarrage : {error}', { error: err.message })); });
setInterval(() => { if (me && devices.some((d) => !d.online)) render(); }, 60_000);
