// Tossy — serveur : comptes, fichiers statiques, signalisation WebRTC
// et relais de secours (dépôt temporaire) quand la connexion directe échoue.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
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
const LINK_CODE_TTL_MS = 10 * 60 * 1000;
const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;
const SESSION_TTL_MS = 400 * 24 * 3600 * 1000; // durée max d'un cookie dans les navigateurs
const SESSION_COOKIE = 'tossy_session';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const STATE_VERSION = 2;

fs.mkdirSync(DROPS_DIR, { recursive: true });

// ---------------------------------------------------------------- état

/**
 * users    : userId -> {username, salt, hash, admin, created, devices: {deviceId -> {name, kind, lastSeen}}}
 * sessions : sha256(jeton) -> {userId, deviceId, created, lastUsed, linkIssuer?}
 * invites  : code -> {by, created, expires}
 * drops    : dropId -> {kind, userId, from, fromName, to, ...}
 */
const emptyState = () => ({ version: STATE_VERSION, users: {}, sessions: {}, invites: {}, drops: {}, settings: {} });
let state = emptyState();
try {
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  // Ancienne version (jumelage sans compte) : on repart de zéro.
  if (saved.version === STATE_VERSION) state = { ...state, ...saved };
} catch { /* premier lancement */ }

// Réglages du serveur, modifiables par l'administrateur.
// historyHours : durée pendant laquelle chaque appareil garde son activité (fichiers reçus compris).
// crafty      : adresse d'une instance Crafty où ouvrir les fichiers reçus, et extensions concernées.
const HISTORY_CHOICES = [1, 6, 24, 72, 168, 720];
const DEFAULT_CRAFTY_EXTS = ['pdf', 'docx', 'doc', 'odt', 'rtf', 'txt', 'md', 'xlsx', 'xls', 'ods', 'csv', 'tsv', 'pptx', 'dxf', 'dwg', 'psd'];
function settings() {
  const s = state.settings || {};
  return {
    historyHours: HISTORY_CHOICES.includes(s.historyHours) ? s.historyHours : 24,
    craftyUrl: typeof s.craftyUrl === 'string' ? s.craftyUrl : '',
    craftyExts: Array.isArray(s.craftyExts) ? s.craftyExts : DEFAULT_CRAFTY_EXTS,
  };
}
function cleanOrigin(v) {
  const t = String(v || '').trim();
  if (!t) return '';
  let u;
  try { u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); } catch { throw new HttpError(400, 'Adresse invalide'); }
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) throw new HttpError(400, 'Adresse invalide');
  return u.origin;
}
function cleanExts(v) {
  const list = (Array.isArray(v) ? v : String(v || '').split(/[\s,;]+/))
    .map((e) => String(e).trim().toLowerCase().replace(/^\./, ''))
    .filter((e) => /^[a-z0-9]{1,12}$/.test(e));
  return [...new Set(list)].slice(0, 100);
}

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
const randomCode = (n) => Array.from(crypto.randomBytes(n), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('base64url');
const isId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(s);
const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || 'Appareil';
const cleanKind = (s) => (['phone', 'tablet', 'desktop'].includes(s) ? s : 'desktop');
const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// Code de première configuration : seul celui qui lit les logs du serveur peut créer le compte admin.
let SETUP_CODE = null;
function refreshSetupCode() {
  if (Object.keys(state.users).length) { SETUP_CODE = null; return; }
  SETUP_CODE = randomCode(8);
  console.log('\n  ==================================================');
  console.log(`   Code de première configuration : ${SETUP_CODE.slice(0, 4)}-${SETUP_CODE.slice(4)}`);
  console.log('   (à saisir pour créer le compte administrateur)');
  console.log('  ==================================================\n');
}

// ---------------------------------------------------------------- mots de passe et sessions

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

async function hashPassword(password, salt = crypto.randomBytes(16).toString('base64')) {
  const hash = (await scrypt(password, salt, 64, SCRYPT)).toString('base64');
  return { salt, hash };
}
async function checkPassword(user, password) {
  const { hash } = await hashPassword(password, user.salt);
  const a = Buffer.from(hash), b = Buffer.from(user.hash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function validUsername(u) { return typeof u === 'string' && /^[A-Za-z0-9._-]{3,32}$/.test(u); }
function validPassword(p) { return typeof p === 'string' && p.length >= 8 && p.length <= 200; }
function findUser(username) {
  const u = String(username || '').toLowerCase();
  return Object.entries(state.users).find(([, x]) => x.username.toLowerCase() === u) || [null, null];
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
function isHttps(req) {
  return !!req.socket.encrypted || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}
function setSessionCookie(req, res, token, maxAgeMs = SESSION_TTL_MS) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${isHttps(req) ? '; Secure' : ''}`);
}

/** Session de la requête, ou null. */
function getSession(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const key = sha256(token);
  const s = state.sessions[key];
  if (!s || !state.users[s.userId] || Date.now() - s.lastUsed > SESSION_TTL_MS) return null;
  return { key, token, session: s, userId: s.userId, user: state.users[s.userId] };
}

function createSession(req, res, userId, extra = {}) {
  const token = randomId(32);
  state.sessions[sha256(token)] = { userId, deviceId: null, created: Date.now(), lastUsed: Date.now(), ...extra };
  saveState();
  setSessionCookie(req, res, token);
}

// Limite les essais (mot de passe, codes) par adresse IP : 20 échecs par quart d'heure.
const failures = new Map();
function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
}
function isBlocked(req) {
  const f = failures.get(clientIp(req));
  return !!f && f.reset > Date.now() && f.n >= 20;
}
function recordFailure(req) {
  const ip = clientIp(req), now = Date.now();
  let f = failures.get(ip);
  if (!f || f.reset < now) f = { n: 0, reset: now + 15 * 60 * 1000 };
  f.n++;
  failures.set(ip, f);
}

// ---------------------------------------------------------------- appareils connectés

/** deviceId -> ws */
const clients = new Map();
/** code -> {userId, issuer, expires} : ajout d'un appareil sans mot de passe */
const linkCodes = new Map();

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function userDevices(userId) {
  const u = state.users[userId];
  if (!u) return [];
  return Object.entries(u.devices).map(([id, d]) => {
    const ws = clients.get(id);
    return { id, name: d.name, kind: d.kind, lastSeen: d.lastSeen, online: !!ws && ws.userId === userId };
  });
}

function broadcastDevices(userId) {
  if (!userId) return;
  const devices = userDevices(userId);
  for (const d of devices) if (d.online) send(clients.get(d.id), { type: 'devices', devices });
}

function ownsDevice(userId, deviceId) {
  return !!state.users[userId]?.devices[deviceId];
}

function publicDrop(id, d) {
  return { id, kind: d.kind, from: d.from, fromName: d.fromName, name: d.name, size: d.size, mime: d.mime, text: d.text, created: d.created };
}

function deliverPending(ws) {
  for (const [id, d] of Object.entries(state.drops)) {
    if (d.to === ws.deviceId && d.userId === ws.userId && !d.deliveredAt) send(ws, { type: 'drop', drop: publicDrop(id, d) });
  }
}

function removeDrop(id) {
  const d = state.drops[id];
  if (!d) return;
  delete state.drops[id];
  if (d.kind === 'file') fsp.rm(path.join(DROPS_DIR, id), { force: true }).catch(() => {});
  saveState();
}

/** Retire un appareil d'un compte : ses envois en attente et ses sessions disparaissent. */
function removeDevice(userId, deviceId) {
  const u = state.users[userId];
  if (u) delete u.devices[deviceId];
  for (const [id, d] of Object.entries(state.drops)) if (d.userId === userId && (d.to === deviceId || d.from === deviceId)) removeDrop(id);
  for (const [key, s] of Object.entries(state.sessions)) if (s.userId === userId && s.deviceId === deviceId) delete state.sessions[key];
  const ws = clients.get(deviceId);
  if (ws && ws.userId === userId) { ws.kicked = true; ws.close(4401, 'signed out'); }
  saveState();
  broadcastDevices(userId);
}

function deleteUser(userId) {
  for (const deviceId of Object.keys(state.users[userId]?.devices || {})) removeDevice(userId, deviceId);
  for (const [key, s] of Object.entries(state.sessions)) if (s.userId === userId) delete state.sessions[key];
  for (const [id, d] of Object.entries(state.drops)) if (d.userId === userId) removeDrop(id);
  for (const ws of clients.values()) if (ws.userId === userId) { ws.kicked = true; ws.close(4401, 'deleted'); }
  delete state.users[userId];
  saveState();
}

// Nettoyage : dépôts expirés, codes et invitations périmés, sessions trop anciennes, fichiers orphelins.
setInterval(() => {
  const now = Date.now();
  for (const [id, d] of Object.entries(state.drops)) {
    if (now - d.created > DROP_TTL_MS || (d.deliveredAt && now - d.deliveredAt > 10 * 60 * 1000)) removeDrop(id);
  }
  for (const [code, p] of linkCodes) if (p.expires < now) linkCodes.delete(code);
  for (const [code, i] of Object.entries(state.invites)) if (i.expires < now) { delete state.invites[code]; saveState(); }
  for (const [key, s] of Object.entries(state.sessions)) if (now - s.lastUsed > SESSION_TTL_MS) { delete state.sessions[key]; saveState(); }
  for (const [ip, f] of failures) if (f.reset < now) failures.delete(ip);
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
  '.woff2': 'font/woff2',
};

const STATIC_ALIASES = {
  '/vendor/qrcode.js': path.join(ROOT, 'node_modules', 'qrcode-generator', 'dist', 'qrcode.js'),
  // Polices de l'interface (licence SIL OFL), servies par Tossy lui-même plutôt que par un service tiers.
  ...Object.fromEntries([['bricolage', 'bricolage-grotesque'], ['figtree', 'figtree']].flatMap(([short, pkg]) =>
    ['latin', 'latin-ext'].map((range) => [`/fonts/${short}-${range}.woff2`,
      path.join(ROOT, 'node_modules', '@fontsource-variable', pkg, 'files', `${pkg}-${range}-wght-normal.woff2`)]))),
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req, max = 16 * 1024) {
  // Exiger du JSON bloque les formulaires d'autres sites (pas de requête « simple » possible).
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'JSON attendu');
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw new HttpError(413, 'Requête trop grosse');
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'JSON invalide'); }
}

function iceServers() {
  const list = [{ urls: (process.env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun.cloudflare.com:3478').split(',') }];
  if (process.env.TURN_URLS) {
    list.push({ urls: process.env.TURN_URLS.split(','), username: process.env.TURN_USERNAME, credential: process.env.TURN_PASSWORD });
  }
  return list;
}

// Les fichiers de l'appli sont servis sous /v/<version>/… : la version est l'empreinte de leur contenu.
// Un cache (navigateur, Cloudflare…) peut donc les garder indéfiniment, et la page (jamais mise en cache)
// pointe toujours vers la bonne version : plus de mélange entre une page neuve et un ancien script.
let buildCache = { at: 0, id: '' };
function currentBuild() {
  if (Date.now() - buildCache.at < 2000) return buildCache.id;
  const h = crypto.createHash('sha1');
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else { h.update(path.relative(PUBLIC_DIR, f)); h.update(fs.readFileSync(f)); }
    }
  };
  walk(PUBLIC_DIR);
  for (const f of Object.values(STATIC_ALIASES)) { try { h.update(fs.readFileSync(f)); } catch { /* absent */ } }
  buildCache = { at: Date.now(), id: h.digest('hex').slice(0, 10) };
  return buildCache.id;
}

const VERSIONED = /^\/v\/([a-f0-9]{10})(\/.+)$/;
const COMMON_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };

async function serveIndex(req, res) {
  const build = currentBuild();
  const html = (await fsp.readFile(path.join(PUBLIC_DIR, 'index.html'), 'utf8'))
    .replace(/(href|src)="\/(styles\.css|app\.js|vendor\/qrcode\.js|icons\/[\w.-]+\.png)"/g, `$1="/v/${build}/$2"`)
    .replace('<head>', `<head>\n  <meta name="tossy-build" content="${build}">`);
  const body = Buffer.from(html);
  res.writeHead(200, {
    ...COMMON_HEADERS,
    'Content-Type': MIME['.html'],
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

async function serveStatic(req, res, pathname) {
  if (pathname === '/' || pathname === '/index.html') return serveIndex(req, res);
  let cache = 'no-cache';
  const v = pathname.match(VERSIONED);
  if (v) {
    pathname = v[2];
    // Version actuelle : gardée en cache pour toujours. Ancienne version demandée : servie, mais sans cache.
    cache = v[1] === currentBuild() ? 'public, max-age=31536000, immutable' : 'no-store';
  }
  let file = STATIC_ALIASES[pathname];
  if (!file) {
    file = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(pathname)));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return json(res, 403, { error: 'forbidden' });
  }
  try {
    const st = await fsp.stat(file);
    if (!st.isFile()) throw new Error('not a file');
    res.writeHead(200, {
      ...COMMON_HEADERS,
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': cache,
      ...(pathname === '/sw.js' ? { 'Service-Worker-Allowed': '/' } : {}),
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  } catch {
    json(res, 404, { error: 'not found' });
  }
}

// ---- comptes

function userInfo(auth) {
  return { username: auth.user.username, admin: !!auth.user.admin };
}

async function handleAuth(req, res, action) {
  if (action === 'status' && req.method === 'GET') {
    const auth = getSession(req);
    if (auth) setSessionCookie(req, res, auth.token); // prolonge le cookie
    return json(res, 200, { user: auth ? userInfo(auth) : null, setup: !Object.keys(state.users).length });
  }
  if (req.method !== 'POST') throw new HttpError(405, 'Méthode non autorisée');

  if (action === 'logout') {
    const auth = getSession(req);
    if (auth) {
      const deviceId = auth.session.deviceId;
      delete state.sessions[auth.key];
      if (deviceId) removeDevice(auth.userId, deviceId);
      saveState();
    }
    setSessionCookie(req, res, '', 0);
    return json(res, 200, { ok: true });
  }

  if (isBlocked(req)) throw new HttpError(429, 'Trop d\'essais. Réessaie dans un quart d\'heure.');
  const body = await readJson(req);

  if (action === 'password') {
    const auth = getSession(req);
    if (!auth) throw new HttpError(401, 'Non connecté');
    if (!(await checkPassword(auth.user, String(body.current || '')))) { recordFailure(req); throw new HttpError(403, 'Mot de passe actuel incorrect'); }
    if (!validPassword(body.next)) throw new HttpError(400, 'Le nouveau mot de passe doit faire au moins 8 caractères');
    Object.assign(auth.user, await hashPassword(body.next));
    saveState();
    return json(res, 200, { ok: true });
  }

  if (action === 'login') {
    const [userId, user] = findUser(body.username);
    // On calcule un hachage même si le compte n'existe pas, pour ne pas révéler les identifiants.
    const ok = user ? await checkPassword(user, String(body.password || '')) : (await hashPassword('x'), false);
    if (!ok) { recordFailure(req); throw new HttpError(403, 'Identifiant ou mot de passe incorrect'); }
    createSession(req, res, userId);
    return json(res, 200, { user: { username: user.username, admin: !!user.admin } });
  }

  if (action === 'link') {
    const code = cleanCode(body.code);
    const p = linkCodes.get(code);
    if (!p || p.expires < Date.now() || !state.users[p.userId]) { recordFailure(req); throw new HttpError(403, 'Code invalide ou expiré'); }
    linkCodes.delete(code);
    createSession(req, res, p.userId, { linkIssuer: p.issuer });
    const user = state.users[p.userId];
    return json(res, 200, { user: { username: user.username, admin: !!user.admin } });
  }

  if (action === 'setup' || action === 'register') {
    let admin = false, inviteCode = null;
    if (action === 'setup') {
      if (!SETUP_CODE) throw new HttpError(409, 'Tossy est déjà configuré');
      if (!safeEqual(cleanCode(body.setupCode), SETUP_CODE)) { recordFailure(req); throw new HttpError(403, 'Code de configuration incorrect (regarde les logs du serveur)'); }
      admin = true;
    } else {
      inviteCode = cleanCode(body.invite);
      const inv = state.invites[inviteCode];
      if (!inv || inv.expires < Date.now()) { recordFailure(req); throw new HttpError(403, 'Invitation invalide ou expirée'); }
    }
    if (!validUsername(body.username)) throw new HttpError(400, 'Identifiant : 3 à 32 caractères (lettres, chiffres, . _ -)');
    if (!validPassword(body.password)) throw new HttpError(400, 'Le mot de passe doit faire au moins 8 caractères');
    if (findUser(body.username)[0]) throw new HttpError(409, 'Cet identifiant est déjà pris');
    if (inviteCode) delete state.invites[inviteCode];
    const userId = randomId();
    state.users[userId] = { username: body.username, ...(await hashPassword(body.password)), admin, created: Date.now(), devices: {} };
    if (admin) SETUP_CODE = null;
    createSession(req, res, userId);
    return json(res, 200, { user: { username: body.username, admin } });
  }

  throw new HttpError(404, 'not found');
}

async function handleAdmin(req, res, rest) {
  const auth = getSession(req);
  if (!auth) throw new HttpError(401, 'Non connecté');
  if (!auth.user.admin) throw new HttpError(403, 'Réservé à l\'administrateur');

  if (rest === 'invites' && req.method === 'POST') {
    let code;
    do code = randomCode(10); while (state.invites[code]);
    const expires = Date.now() + INVITE_TTL_MS;
    state.invites[code] = { by: auth.userId, created: Date.now(), expires };
    saveState();
    return json(res, 200, { code, expires });
  }
  if (rest === 'settings' && req.method === 'GET') return json(res, 200, settings());
  if (rest === 'settings' && req.method === 'PUT') {
    const body = await readJson(req);
    const next = { ...(state.settings || {}) };
    if ('historyHours' in body) {
      if (!HISTORY_CHOICES.includes(Number(body.historyHours))) throw new HttpError(400, 'Durée invalide');
      next.historyHours = Number(body.historyHours);
    }
    if ('craftyUrl' in body) next.craftyUrl = cleanOrigin(body.craftyUrl);
    if ('craftyExts' in body) next.craftyExts = cleanExts(body.craftyExts);
    state.settings = next;
    saveState();
    const s = settings();
    for (const ws of clients.values()) send(ws, { type: 'settings', settings: s });
    return json(res, 200, s);
  }
  // Compte permanent créé par l'administrateur (sans invitation).
  if (rest === 'users' && req.method === 'POST') {
    const body = await readJson(req);
    if (!validUsername(body.username)) throw new HttpError(400, 'Identifiant : 3 à 32 caractères (lettres, chiffres, . _ -)');
    if (!validPassword(body.password)) throw new HttpError(400, 'Le mot de passe doit faire au moins 8 caractères');
    if (findUser(body.username)[0]) throw new HttpError(409, 'Cet identifiant est déjà pris');
    const userId = randomId();
    state.users[userId] = { username: body.username, ...(await hashPassword(body.password)), admin: !!body.admin, created: Date.now(), createdBy: auth.userId, devices: {} };
    saveState();
    return json(res, 200, { id: userId, username: body.username });
  }
  const pw = rest.match(/^users\/([A-Za-z0-9_-]{8,64})\/password$/);
  if (pw && req.method === 'POST') {
    const body = await readJson(req);
    const u = state.users[pw[1]];
    if (!u) throw new HttpError(404, 'Compte introuvable');
    if (pw[1] === auth.userId) throw new HttpError(400, 'Change ton propre mot de passe dans l\'onglet Compte');
    if (!validPassword(body.password)) throw new HttpError(400, 'Le mot de passe doit faire au moins 8 caractères');
    Object.assign(u, await hashPassword(body.password));
    // Les sessions ouvertes avec l'ancien mot de passe restent valides : l'admin peut retirer les appareils à part.
    saveState();
    return json(res, 200, { ok: true });
  }
  if (rest === 'users' && req.method === 'GET') {
    const users = Object.entries(state.users).map(([id, u]) => ({
      id, username: u.username, admin: !!u.admin, created: u.created, devices: Object.keys(u.devices).length, me: id === auth.userId,
    }));
    return json(res, 200, { users });
  }
  const m = rest.match(/^users\/([A-Za-z0-9_-]{8,64})$/);
  if (m && req.method === 'DELETE') {
    if (m[1] === auth.userId) throw new HttpError(400, 'Tu ne peux pas supprimer ton propre compte');
    if (!state.users[m[1]]) throw new HttpError(404, 'Compte introuvable');
    deleteUser(m[1]);
    return json(res, 200, { ok: true });
  }
  throw new HttpError(404, 'not found');
}

// ---- relais de fichiers

// Dépôt d'un fichier sur le serveur (relais de secours / appareil hors ligne).
async function handleDropUpload(req, res, auth) {
  const from = req.headers['x-tossy-from'];
  const to = req.headers['x-tossy-to'];
  const u = auth.user;
  if (!u.devices[from] || !u.devices[to]) return json(res, 403, { error: 'Appareil inconnu' });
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
  state.drops[id] = { kind: 'file', userId: auth.userId, from, fromName: u.devices[from].name, to, name, size, mime, created: Date.now() };
  saveState();
  const target = clients.get(to);
  const online = !!target && target.userId === auth.userId;
  if (online) send(target, { type: 'drop', drop: publicDrop(id, state.drops[id]) });
  json(res, 200, { id, online });
}

async function handleDropDownload(req, res, id, auth) {
  const d = state.drops[id];
  if (!d || d.kind !== 'file' || d.userId !== auth.userId) return json(res, 404, { error: 'Fichier expiré ou déjà récupéré' });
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
    if (sender?.userId === d.userId) send(sender, { type: 'drop-delivered', id, name: d.name });
  });
  stream.pipe(res);
}

async function onRequest(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/api/health') return json(res, 200, { ok: true });
    const authMatch = p.match(/^\/api\/auth\/([a-z]+)$/);
    if (authMatch) return await handleAuth(req, res, authMatch[1]);
    if (p.startsWith('/api/admin/')) return await handleAdmin(req, res, p.slice('/api/admin/'.length));

    if (p.startsWith('/api/')) {
      const auth = getSession(req);
      if (!auth) return json(res, 401, { error: 'Non connecté' });
      if (p === '/api/config' && req.method === 'GET') return json(res, 200, { iceServers: iceServers(), maxDropBytes: MAX_DROP_BYTES, settings: settings() });
      if (p === '/api/drop' && req.method === 'POST') return await handleDropUpload(req, res, auth);
      const m = p.match(/^\/api\/drop\/([A-Za-z0-9_-]{8,64})$/);
      if (m && (req.method === 'GET' || req.method === 'HEAD')) return await handleDropDownload(req, res, m[1], auth);
      return json(res, 404, { error: 'not found' });
    }
    if (req.method === 'GET' || req.method === 'HEAD') return await serveStatic(req, res, p);
    json(res, 405, { error: 'method not allowed' });
  } catch (e) {
    if (e instanceof HttpError) return json(res, e.status, { error: e.message });
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: 'server error' });
  }
}

const server = process.env.TLS_CERT && process.env.TLS_KEY
  ? https.createServer({ cert: fs.readFileSync(process.env.TLS_CERT), key: fs.readFileSync(process.env.TLS_KEY) }, onRequest)
  : http.createServer(onRequest);

// ---------------------------------------------------------------- WebSocket

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws') return socket.destroy();
  // Refuse une connexion ouverte depuis un autre site avec le cookie de l'utilisateur.
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (origin) {
    let originHost = '';
    try { originHost = new URL(origin).host; } catch { /* invalide */ }
    if (originHost !== host) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return socket.destroy();
    }
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const auth = getSession(req);
    if (!auth) return ws.close(4401, 'unauthorized');
    ws.userId = auth.userId;
    ws.sessionKey = auth.key;
    auth.session.lastUsed = Date.now();
    saveState();
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw, isBinary) => {
    if (isBinary) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const session = state.sessions[ws.sessionKey];
    if (!session || session.userId !== ws.userId || !state.users[ws.userId]) { ws.kicked = true; return ws.close(4401, 'unauthorized'); }
    if (!ws.deviceId && msg.type !== 'hello') return;
    const user = state.users[ws.userId];

    switch (msg.type) {
      case 'hello': {
        if (!isId(msg.deviceId)) return ws.close(4000, 'bad device id');
        // Cette session appartient à un seul appareil.
        if (session.deviceId && session.deviceId !== msg.deviceId) {
          const old = session.deviceId;
          session.deviceId = null; // détaché avant, pour que removeDevice ne supprime pas cette session
          removeDevice(ws.userId, old);
        }
        session.deviceId = msg.deviceId;
        // Le même navigateur a pu appartenir à un autre compte : on l'en détache.
        for (const [uid, u] of Object.entries(state.users)) if (uid !== ws.userId && u.devices[msg.deviceId]) removeDevice(uid, msg.deviceId);

        const prev = clients.get(msg.deviceId);
        if (prev && prev !== ws) { prev.replaced = true; prev.close(4001, 'replaced'); }
        ws.deviceId = msg.deviceId;
        ws.name = cleanName(msg.name);
        ws.kind = cleanKind(msg.kind);
        clients.set(ws.deviceId, ws);
        user.devices[ws.deviceId] = { name: ws.name, kind: ws.kind, lastSeen: Date.now() };
        saveState();
        send(ws, { type: 'welcome', iceServers: iceServers(), user: { username: user.username, admin: !!user.admin }, settings: settings() });
        broadcastDevices(ws.userId);
        deliverPending(ws);
        if (session.linkIssuer) {
          send(clients.get(session.linkIssuer), { type: 'linked', name: ws.name });
          delete session.linkIssuer;
        }
        break;
      }

      case 'rename': {
        ws.name = cleanName(msg.name);
        const d = user.devices[ws.deviceId];
        if (d) { d.name = ws.name; saveState(); broadcastDevices(ws.userId); }
        break;
      }

      case 'link-create': {
        let code;
        do code = randomCode(6); while (linkCodes.has(code));
        const expires = Date.now() + LINK_CODE_TTL_MS;
        linkCodes.set(code, { userId: ws.userId, issuer: ws.deviceId, expires });
        send(ws, { type: 'link-code', code, expires });
        break;
      }

      case 'forget': {
        if (msg.deviceId === ws.deviceId || !ownsDevice(ws.userId, msg.deviceId)) break;
        removeDevice(ws.userId, msg.deviceId);
        break;
      }

      case 'signal': {
        if (!ownsDevice(ws.userId, msg.to)) break;
        const target = clients.get(msg.to);
        if (target?.userId === ws.userId) send(target, { type: 'signal', from: ws.deviceId, data: msg.data });
        break;
      }

      case 'text': {
        // Texte / lien : petit, donc il passe toujours par le serveur (livré plus tard si hors ligne).
        if (!ownsDevice(ws.userId, msg.to)) break;
        const text = String(msg.text || '').slice(0, 100_000);
        if (!text) break;
        const id = randomId();
        state.drops[id] = { kind: 'text', userId: ws.userId, from: ws.deviceId, fromName: ws.name, to: msg.to, text, created: Date.now() };
        saveState();
        const target = clients.get(msg.to);
        const online = !!target && target.userId === ws.userId;
        if (online) send(target, { type: 'drop', drop: publicDrop(id, state.drops[id]) });
        send(ws, { type: 'text-queued', ref: msg.ref, id, online });
        break;
      }

      case 'drop-ack': {
        const d = state.drops[msg.id];
        if (d && d.to === ws.deviceId && d.userId === ws.userId && d.kind === 'text') {
          removeDrop(msg.id);
          const sender = clients.get(d.from);
          if (sender?.userId === d.userId) send(sender, { type: 'drop-delivered', id: msg.id });
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    if (clients.get(ws.deviceId) === ws) clients.delete(ws.deviceId);
    const d = state.users[ws.userId]?.devices[ws.deviceId];
    if (d) { d.lastSeen = Date.now(); saveState(); }
    if (!ws.replaced) broadcastDevices(ws.userId);
  });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30 * 1000).unref();

refreshSetupCode();
server.listen(PORT, HOST, () => {
  const proto = server instanceof https.Server ? 'https' : 'http';
  console.log(`Tossy écoute sur ${proto}://localhost:${PORT}`);
});
