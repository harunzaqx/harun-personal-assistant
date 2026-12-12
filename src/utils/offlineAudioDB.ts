export interface OfflineAudioRecord {
  id: string;
  title: string;
  artist: string;
  duration: number;
  signature: string;
  folderName: string;
  dateAdded: string;
  sizeBytes: number;
  mimeType: string;
  artwork?: string;
  cloudUrl?: string;
  cloudBytes?: number;
  cloudPublicId?: string;
  blob: Blob;
}

export interface OfflineAudioListItem {
  id: string;
  title: string;
  artist: string;
  duration: number;
  signature: string;
  folderName: string;
  dateAdded: string;
  sizeBytes: number;
  mimeType: string;
  artwork?: string;
  cloudUrl?: string;
  cloudBytes?: number;
  cloudPublicId?: string;
}

export interface OfflineAudioStats {
  count: number;
  totalBytes: number;
  totalMb: number;
  tracks: OfflineAudioListItem[];
}

const DB_NAME = 'HarunOfflineAudioDB';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

function hasIndexedDB(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
  } catch {
    return false;
  }
}

function openAudioDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDB()) {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('signature', 'signature', { unique: false });
          store.createIndex('dateAdded', 'dateAdded', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Failed to open HarunOfflineAudioDB'));
    } catch (err) {
      reject(err);
    }
  });
}

export interface SaveAudioDetailedResult {
  ok: boolean;
  quotaExceeded: boolean;
  error?: string;
}

export async function saveAudioRecordDetailed(record: OfflineAudioRecord): Promise<SaveAudioDetailedResult> {
  let db: IDBDatabase | null = null;
  try {
    db = await openAudioDB();
    return await new Promise<SaveAudioDetailedResult>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve({ ok: true, quotaExceeded: false });
      const onFail = () => {
        const err = tx.error;
        const isQuota = Boolean(
          err && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED')
        );
        resolve({
          ok: false,
          quotaExceeded: isQuota,
          error: err?.message || 'Failed to save audio file in offline IndexedDB.',
        });
      };
      tx.onerror = onFail;
      tx.onabort = onFail;
    });
  } catch (err) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED');
    return {
      ok: false,
      quotaExceeded: isQuota,
      error: err instanceof Error ? err.message : 'IndexedDB write error.',
    };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close error
    }
  }
}

export async function saveAudioRecordToIDB(record: OfflineAudioRecord): Promise<boolean> {
  const res = await saveAudioRecordDetailed(record);
  return res.ok;
}

export async function getAllAudioRecordsFromIDB(): Promise<OfflineAudioRecord[]> {
  let db: IDBDatabase | null = null;
  try {
    db = await openAudioDB();
    return await new Promise<OfflineAudioRecord[]>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as OfflineAudioRecord[]) : [];
        list.sort((a, b) => (b.dateAdded || '').localeCompare(a.dateAdded || ''));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}

export async function getAudioRecordFromIDB(id: string): Promise<OfflineAudioRecord | null> {
  let db: IDBDatabase | null = null;
  try {
    db = await openAudioDB();
    return await new Promise<OfflineAudioRecord | null>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as OfflineAudioRecord | undefined) || null);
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

export async function updateAudioDurationInIDB(id: string, duration: number): Promise<void> {
  if (!Number.isFinite(duration) || duration <= 0) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openAudioDB();
    await new Promise<void>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const existing = req.result as OfflineAudioRecord | undefined;
        if (existing && (!existing.duration || Math.abs(existing.duration - duration) > 1)) {
          store.put({ ...existing, duration: Math.round(duration) });
        }
      };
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

export async function updateAudioArtworkInIDB(id: string, artwork: string): Promise<void> {
  if (!id || !artwork) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openAudioDB();
    await new Promise<void>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const existing = req.result as OfflineAudioRecord | undefined;
        if (existing && existing.artwork !== artwork) {
          store.put({ ...existing, artwork });
        }
      };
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

export async function updateAudioCloudMetaInIDB(
  id: string,
  meta: { cloudUrl: string; cloudBytes?: number; cloudPublicId?: string }
): Promise<void> {
  if (!id || !meta.cloudUrl) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openAudioDB();
    await new Promise<void>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const existing = req.result as OfflineAudioRecord | undefined;
        if (existing) {
          store.put({
            ...existing,
            cloudUrl: meta.cloudUrl,
            cloudBytes: meta.cloudBytes ?? existing.cloudBytes,
            cloudPublicId: meta.cloudPublicId ?? existing.cloudPublicId,
          });
        }
      };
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

export async function deleteAudioRecordFromIDB(id: string): Promise<boolean> {
  let db: IDBDatabase | null = null;
  try {
    db = await openAudioDB();
    return await new Promise<boolean>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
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

export async function getOfflineAudioStats(): Promise<OfflineAudioStats> {
  try {
    const records = await getAllAudioRecordsFromIDB();
    const totalBytes = records.reduce((sum, r) => sum + (Number(r.sizeBytes) || r.blob?.size || 0), 0);
    const tracks: OfflineAudioListItem[] = records.map((r) => ({
      id: r.id,
      title: r.title,
      artist: r.artist,
      duration: r.duration || 0,
      signature: r.signature,
      folderName: r.folderName || 'Local Folder',
      dateAdded: r.dateAdded,
      sizeBytes: Number(r.sizeBytes) || r.blob?.size || 0,
      mimeType: r.mimeType || 'audio/mpeg',
      artwork: r.artwork || '',
      cloudUrl: r.cloudUrl || '',
      cloudBytes: r.cloudBytes,
      cloudPublicId: r.cloudPublicId || '',
    }));
    return {
      count: records.length,
      totalBytes,
      totalMb: Math.round((totalBytes / (1024 * 1024)) * 100) / 100,
      tracks,
    };
  } catch {
    return { count: 0, totalBytes: 0, totalMb: 0, tracks: [] };
  }
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 0.1) return `${mb.toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
