import { runtimeWorkerURL } from './research-worker-pool.js';
// IndexedDB stores compressed local study snapshots. No session tokens are accepted.
const DB = 'urban-morphos-studies-1';
export async function studyDatabase() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('studies', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function transaction(mode, action) {
  const db = await studyDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction('studies', mode),
        r = action(t.objectStore('studies'));
      let result;
      r.onsuccess = () => {
        result = r.result;
      };
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || Error('Local save cancelled.'));
    });
  } finally {
    db.close();
  }
}
export const listStudies = async () =>
  (await transaction('readonly', (s) => s.getAll()))
    .map(({ snapshot, ...metadata }) => metadata)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
export const saveStudy = (record) => transaction('readwrite', (s) => s.put(record));
export const readStudy = (id) => transaction('readonly', (s) => s.get(id));
export async function studyCodec(action, value) {
  if (typeof Worker === 'undefined') throw Error('Background project encoding is unavailable.');
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      runtimeWorkerURL(new URL('./project-codec-worker.js', import.meta.url)),
      { type: 'module' },
    );
    worker.onmessage = ({ data }) => {
      worker.terminate();
      data.error ? reject(Error(data.error)) : resolve(data.value);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(Error(e.message));
    };
    worker.postMessage({ action, value });
  });
}
