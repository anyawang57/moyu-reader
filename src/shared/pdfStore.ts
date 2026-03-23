const DB_NAME = 'work-memo-ext-db';
const DB_VERSION = 1;
const STORE_NAME = 'pdf_files';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, handler: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const store = tx.objectStore(STORE_NAME);
    const req = handler(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
    tx.onerror = () => reject(tx.error);
  });
}

export async function savePdfBlob(key: string, blob: Blob): Promise<void> {
  await withStore('readwrite', (store) => store.put(blob, key));
}

export async function getPdfBlob(key: string): Promise<Blob | undefined> {
  const data = await withStore<Blob | undefined>('readonly', (store) => store.get(key));
  return data;
}

export async function deletePdfBlob(key: string): Promise<void> {
  await withStore('readwrite', (store) => store.delete(key));
}

export async function listPdfKeys(): Promise<string[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAllKeys();
    req.onsuccess = () => {
      resolve((req.result || []).map((k) => String(k)));
    };
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
    tx.onerror = () => reject(tx.error);
  });
}

export async function cleanupPdfBlobs(validKeys: string[]): Promise<void> {
  const keys = await listPdfKeys();
  const validSet = new Set(validKeys);
  await Promise.all(
    keys.filter((k) => !validSet.has(k)).map((k) => deletePdfBlob(k))
  );
}
