// Photos live in IndexedDB as Blobs, one record per item: { itemId, photos: [{ name, type, blob }] }.
let dbPromise;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('crosslister', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('photos', { keyPath: 'itemId' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbPromise = undefined; reject(req.error); };
  });
  return dbPromise;
}

async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('photos', mode);
    const req = fn(tx.objectStore('photos'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const getPhotos = async (itemId) => (await run('readonly', (s) => s.get(itemId)))?.photos ?? [];
export const putPhotos = (itemId, photos) => run('readwrite', (s) => s.put({ itemId, photos }));
export const deletePhotos = (itemId) => run('readwrite', (s) => s.delete(itemId));
