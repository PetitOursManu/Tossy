// Service worker de Tossy : rend l'appli installable, la charge vite,
// et reçoit les fichiers envoyés depuis le menu « Partager » d'Android.
// La version arrive dans l'adresse du script (/sw.js?v=…), la même que celle des fichiers /v/<version>/….
const VERSION = new URL(location.href).searchParams.get('v') || 'dev';
const CACHE = `tossy-${VERSION}`;
const ASSETS = ['styles.css', 'app.js', 'rtc.js', 'idb.js', 'history.js', 'i18n.js', 'vendor/qrcode.js'].map((f) => `/v/${VERSION}/${f}`);
const SHELL = ['/', ...ASSETS, '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/favicon-64.png',
  '/fonts/figtree-latin.woff2', '/fonts/bricolage-latin.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => (VERSION === 'dev' ? null : c.addAll(SHELL)))
      .catch(() => { /* hors ligne pendant l'installation : le cache se remplira à l'usage */ })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;

  if (e.request.method === 'POST' && url.pathname === '/share-target') {
    e.respondWith(handleShare(e.request));
    return;
  }
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/__tossy_share/') || url.pathname === '/ws') return;

  // Fichiers versionnés : leur contenu ne change jamais, le cache suffit.
  if (url.pathname.startsWith('/v/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok && url.pathname.startsWith(`/v/${VERSION}/`)) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    })));
    return;
  }

  // Le reste (la page, les icônes…) : réseau d'abord pour avoir la dernière version, cache en secours.
  const isPage = e.request.mode === 'navigate';
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && (isPage ? url.pathname === '/' && !url.search : SHELL.includes(url.pathname))) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(isPage ? '/' : e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(isPage ? '/' : e.request, { ignoreSearch: true }).then((r) => r || caches.match('/'))),
  );
});

async function handleShare(request) {
  try {
    const form = await request.formData();
    const files = form.getAll('files').filter((f) => f && typeof f === 'object' && 'size' in f);
    const texts = [...new Set(['title', 'text', 'url'].map((k) => String(form.get(k) || '').trim()).filter(Boolean))];
    // Le titre seul n'est utile que s'il n'y a rien d'autre.
    const text = texts.length > 1 ? texts.filter((t) => t !== String(form.get('title') || '').trim()).join('\n') : texts.join('');
    await saveShare({ id: Date.now() + Math.random(), files, text, created: Date.now() });
  } catch (err) {
    console.error('share-target', err);
  }
  return Response.redirect('/?share=1', 303);
}

function saveShare(item) {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('tossy', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('shares', { keyPath: 'id' });
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const db = r.result;
      const tx = db.transaction('shares', 'readwrite');
      tx.objectStore('shares').put(item);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow('/');
    }),
  );
});
