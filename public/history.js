// Activité gardée sur l'appareil (IndexedDB), fichiers compris, pour qu'elle survive à un rechargement.
// Chaque entrée est effacée après la durée choisie par l'administrateur (réglage « historyHours »).
// Base séparée de celle des partages (« tossy »), qui appartient au service worker.
const DB = 'tossy-history';
const STORE = 'items';
let dbp = null;

function open() {
  if (!('indexedDB' in self)) return Promise.reject(new Error('IndexedDB indisponible'));
  dbp ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { dbp = null; reject(r.error); };
  });
  return dbp;
}

async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const out = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(out?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Écriture annulée'));
  });
}

/** Entrées plus récentes que maxAgeMs, de la plus récente à la plus ancienne ; les autres sont effacées. */
export async function loadHistory(maxAgeMs) {
  const all = (await run('readonly', (st) => st.getAll())) || [];
  const limit = Date.now() - maxAgeMs;
  const old = all.filter((x) => !(x.at >= limit));
  if (old.length) await run('readwrite', (st) => old.forEach((x) => st.delete(x.id))).catch(() => {});
  return all.filter((x) => x.at >= limit).sort((a, b) => b.at - a.at);
}

export const putItem = (item) => run('readwrite', (st) => st.put(item));
export const deleteItems = (ids) => run('readwrite', (st) => ids.forEach((id) => st.delete(id)));
export const clearHistory = () => run('readwrite', (st) => st.clear());
