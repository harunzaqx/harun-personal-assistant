export interface OfflineMediaCacheRecord {
  id: string;
  kind: 'moment' | 'wallpaper';
  cloudUrl?: string;
  bytes: number;
  mimeType: string;
  updatedAt: string;
  blob: Blob;
}

const DB_NAME = 'HarunOfflineMediaDB';
const DB_VERSION = 1;
const STORE_NAME = 'media_blobs';

function hasIndexedDB(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
  } catch {
    return false;
  }
}

function openMediaDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDB()) {
      reject(new Error('IndexedDB is unavailable.'));
      return;
    }
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open HarunOfflineMediaDB'));
    } catch (err) {
      reject(err);
    }
  });
}

export async function saveMediaBlobToIDB(
  id: string,
  blob: Blob,
  meta?: { kind?: 'moment' | 'wallpaper'; cloudUrl?: string }
): Promise<boolean> {
  if (!id || !blob) return false;
  let db: IDBDatabase | null = null;
  try {
    db = await openMediaDB();
    return await new Promise<boolean>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: OfflineMediaCacheRecord = {
        id,
        kind: meta?.kind || 'moment',
        cloudUrl: meta?.cloudUrl,
        bytes: blob.size,
        mimeType: blob.type || 'image/jpeg',
        updatedAt: new Date().toISOString(),
        blob,
      };
      store.put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch {
    return false;
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}

export async function getMediaBlobFromIDB(id: string): Promise<Blob | null> {
  if (!id) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openMediaDB();
    return await new Promise<Blob | null>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const rec = req.result as OfflineMediaCacheRecord | undefined;
        resolve(rec?.blob || null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}

export async function getMediaBlobUrlFromIDB(id: string): Promise<string | null> {
  const blob = await getMediaBlobFromIDB(id);
  if (!blob) return null;
  try {
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export async function deleteMediaBlobFromIDB(id: string): Promise<void> {
  if (!id) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openMediaDB();
    await new Promise<void>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}
