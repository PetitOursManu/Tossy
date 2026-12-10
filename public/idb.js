// Partages reçus du menu « Partager » d'Android : le service worker les
// dépose dans IndexedDB, la page les récupère au démarrage.
const DB = 'tossy';
const STORE = 'shares';

function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function takeShares() {
  if (!('indexedDB' in self)) return [];
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    const req = st.getAll();
    req.onsuccess = () => { st.clear(); };
    tx.oncomplete = () => { db.close(); resolve(req.result || []); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
