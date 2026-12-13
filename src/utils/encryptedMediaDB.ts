// Zero-Trust AES-256-GCM Encrypted IndexedDB Media Store for Private Documents, IDs, Photos, Videos & Voice Notes
import { EncryptedBinaryBlob } from './crypto';

const DB_NAME = 'HarunEncryptedMediaDB';
const STORE_NAME = 'enc_blobs';
const DB_VERSION = 1;

export interface EncryptedMediaRecord {
  id: string;
  payload: EncryptedBinaryBlob;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
}

function openMediaDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open encrypted media store.'));
  });
}

export async function saveEncryptedMediaFile(params: {
  file: Blob;
  fileName: string;
  encryptMediaBytes: (bytes: ArrayBuffer | Uint8Array, mimeType?: string) => Promise<EncryptedBinaryBlob>;
  idPrefix?: string;
}): Promise<{ blobId: string; sizeBytes: number; mimeType: string }> {
  const mimeType = params.file.type || 'application/octet-stream';
  const buf = await params.file.arrayBuffer();
  const encrypted = await params.encryptMediaBytes(buf, mimeType);
  const blobId = `${params.idPrefix || 'encm'}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const db = await openMediaDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put({
      id: blobId,
      payload: encrypted,
      fileName: params.fileName,
      sizeBytes: buf.byteLength,
      createdAt: new Date().toISOString(),
    } satisfies EncryptedMediaRecord);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to persist encrypted file.'));
  });
  db.close();

  return {
    blobId,
    sizeBytes: buf.byteLength,
    mimeType,
  };
}

export async function loadEncryptedMediaBlob(
  blobId: string,
  decryptMediaBytes: (payload: EncryptedBinaryBlob) => Promise<Blob>
): Promise<{ blob: Blob; fileName: string } | null> {
  if (!blobId) return null;
  const db = await openMediaDB();
  const record = await new Promise<EncryptedMediaRecord | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(blobId);
    req.onsuccess = () => resolve(req.result as EncryptedMediaRecord | undefined);
    req.onerror = () => reject(req.error || new Error('Failed to read encrypted blob.'));
  });
  db.close();

  if (!record || !record.payload) return null;
  const decryptedBlob = await decryptMediaBytes(record.payload);
  return {
    blob: decryptedBlob,
    fileName: record.fileName || 'encrypted-file',
  };
}

export async function deleteEncryptedMediaBlob(blobId: string): Promise<void> {
  if (!blobId) return;
  try {
    const db = await openMediaDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(blobId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore missing or unavailable DB
  }
}
