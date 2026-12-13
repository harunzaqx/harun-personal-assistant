import { buildEdgeRelayUrl } from './streamingEngine';
import { sanitizeMediaUrl } from './sanitize';

export interface OfflineVideoRecord {
  id: string;
  url: string;
  title: string;
  poster?: string;
  mimeType: string;
  bytes: number;
  savedAt: string;
  blob: Blob;
}

export interface OfflineVideoMeta {
  id: string;
  url: string;
  title: string;
  poster?: string;
  mimeType: string;
  bytes: number;
  savedAt: string;
}

export interface ChunkedSaveProgress {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  mbPerSec: number;
  phase: 'connecting' | 'downloading' | 'saving';
}

const DB_NAME = 'HarunOfflineVideoDB';
const DB_VERSION = 1;
const STORE_NAME = 'offline_videos';

function hasIndexedDB(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
  } catch {
    return false;
  }
}

function openVideoDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDB()) {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('by_url', 'url', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open HarunOfflineVideoDB.'));
    } catch (err) {
      reject(err);
    }
  });
}

export function normalizeVideoCacheId(url: string, title?: string): string {
  const cleanUrl = (url || '').trim();
  const base = cleanUrl.startsWith('blob:') ? `local:${title || cleanUrl}` : cleanUrl;
  let hash = 5381;
  for (let i = 0; i < base.length; i += 1) {
    hash = ((hash << 5) + hash + base.charCodeAt(i)) >>> 0;
  }
  return `vid_${hash.toString(16)}`;
}

export function formatVideoBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export async function putOfflineVideoRecord(record: OfflineVideoRecord): Promise<boolean> {
  let db: IDBDatabase | null = null;
  try {
    db = await openVideoDB();
    return await new Promise<boolean>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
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

export async function getOfflineVideoRecord(idOrUrl: string, title?: string): Promise<OfflineVideoRecord | null> {
  if (!idOrUrl) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openVideoDB();
    const candidateId = idOrUrl.startsWith('vid_') ? idOrUrl : normalizeVideoCacheId(idOrUrl, title);
    return await new Promise<OfflineVideoRecord | null>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(candidateId);
      req.onsuccess = () => {
        if (req.result) {
          resolve(req.result as OfflineVideoRecord);
          return;
        }
        try {
          const idx = store.index('by_url');
          const byUrlReq = idx.get(idOrUrl);
          byUrlReq.onsuccess = () => resolve((byUrlReq.result as OfflineVideoRecord) || null);
          byUrlReq.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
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

export async function listOfflineVideosFromIDB(): Promise<OfflineVideoMeta[]> {
  let db: IDBDatabase | null = null;
  try {
    db = await openVideoDB();
    return await new Promise<OfflineVideoMeta[]>((resolve) => {
      const tx = db!.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const all = (req.result || []) as OfflineVideoRecord[];
        all.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
        resolve(
          all.map(({ id, url, title, poster, mimeType, bytes, savedAt }) => ({
            id,
            url,
            title,
            poster,
            mimeType,
            bytes,
            savedAt,
          }))
        );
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

export async function deleteOfflineVideoFromIDB(id: string): Promise<void> {
  if (!id) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openVideoDB();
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

/**
 * Stream-to-IndexedDB Offline Saver with real-time chunked MB/s progress.
 */
export async function saveVideoChunkedToIDB(
  rawUrl: string,
  title: string,
  opts?: {
    poster?: string;
    onProgress?: (p: ChunkedSaveProgress) => void;
    signal?: AbortSignal;
  }
): Promise<{ ok: boolean; record?: OfflineVideoMeta; error?: string }> {
  const safeUrl = sanitizeMediaUrl(rawUrl);
  if (!safeUrl) {
    return { ok: false, error: 'Invalid video URL for offline caching.' };
  }
  if (/\.m3u8(\?|$|#)/i.test(safeUrl)) {
    return {
      ok: false,
      error: 'Live/adaptive .m3u8 HLS playlists stream live segments and require a direct .mp4 / .webm / local file to save offline.',
    };
  }

  const cacheId = normalizeVideoCacheId(safeUrl, title);
  opts?.onProgress?.({
    loadedBytes: 0,
    totalBytes: 0,
    percent: 0,
    mbPerSec: 0,
    phase: 'connecting',
  });

  // Handle local blob: files directly
  if (safeUrl.startsWith('blob:')) {
    try {
      const resp = await fetch(safeUrl, { signal: opts?.signal });
      const blob = await resp.blob();
      if (!blob || blob.size < 512) {
        return { ok: false, error: 'Local video blob could not be read.' };
      }
      const record: OfflineVideoRecord = {
        id: cacheId,
        url: safeUrl,
        title: title || 'Saved Offline Video',
        poster: opts?.poster,
        mimeType: blob.type || 'video/mp4',
        bytes: blob.size,
        savedAt: new Date().toISOString(),
        blob,
      };
      opts?.onProgress?.({
        loadedBytes: blob.size,
        totalBytes: blob.size,
        percent: 100,
        mbPerSec: 0,
        phase: 'saving',
      });
      const saved = await putOfflineVideoRecord(record);
      return saved
        ? {
            ok: true,
            record: {
              id: record.id,
              url: record.url,
              title: record.title,
              poster: record.poster,
              mimeType: record.mimeType,
              bytes: record.bytes,
              savedAt: record.savedAt,
            },
          }
        : { ok: false, error: 'Browser storage quota blocked saving this video.' };
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        return { ok: false, error: 'Offline save cancelled.' };
      }
      return { ok: false, error: 'Could not read local video file.' };
    }
  }

  const candidateUrls = [safeUrl];
  if (safeUrl.startsWith('http') && !safeUrl.includes('/api/stream')) {
    const relay = buildEdgeRelayUrl(safeUrl);
    if (relay) candidateUrls.push(relay);
  }

  let lastError = 'Stream blocked CORS or was unreachable.';

  for (const targetUrl of candidateUrls) {
    try {
      const resp = await fetch(targetUrl, { signal: opts?.signal });
      if (!resp.ok) {
        lastError = `Server returned HTTP ${resp.status}`;
        continue;
      }

      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
        return {
          ok: false,
          error: 'This link returned a webpage instead of a direct video file (.mp4 / .webm / .ogg).',
        };
      }

      const totalBytes = Number(resp.headers.get('content-length') || 0);
      const startedAt = performance.now();
      let loadedBytes = 0;
      const chunks: BlobPart[] = [];

      if (resp.body) {
        const reader = resp.body.getReader();
        let lastUiUpdate = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            chunks.push(new Uint8Array(value));
            loadedBytes += value.byteLength;
            const now = performance.now();
            if (now - lastUiUpdate >= 100) {
              lastUiUpdate = now;
              const elapsedSec = Math.max(0.05, (now - startedAt) / 1000);
              const mbPerSec = Number((loadedBytes / (1024 * 1024) / elapsedSec).toFixed(2));
              const percent =
                totalBytes > 0 ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100)) : 0;
              opts?.onProgress?.({
                loadedBytes,
                totalBytes,
                percent,
                mbPerSec,
                phase: 'downloading',
              });
            }
          }
        }
      } else {
        const ab = await resp.arrayBuffer();
        loadedBytes = ab.byteLength;
        chunks.push(ab);
      }

      if (loadedBytes < 1024) {
        lastError = 'Downloaded file was too small to be a valid video.';
        continue;
      }

      const elapsedSec = Math.max(0.05, (performance.now() - startedAt) / 1000);
      const finalMbPerSec = Number((loadedBytes / (1024 * 1024) / elapsedSec).toFixed(2));
      opts?.onProgress?.({
        loadedBytes,
        totalBytes: totalBytes || loadedBytes,
        percent: 100,
        mbPerSec: finalMbPerSec,
        phase: 'saving',
      });

      const mimeType =
        contentType.split(';')[0].trim() ||
        (safeUrl.toLowerCase().includes('.webm')
          ? 'video/webm'
          : safeUrl.toLowerCase().includes('.ogg') || safeUrl.toLowerCase().includes('.ogv')
            ? 'video/ogg'
            : 'video/mp4');

      const blob = new Blob(chunks, { type: mimeType });
      const record: OfflineVideoRecord = {
        id: cacheId,
        url: safeUrl,
        title: title || 'Saved Offline Video',
        poster: opts?.poster,
        mimeType,
        bytes: blob.size,
        savedAt: new Date().toISOString(),
        blob,
      };

      const saved = await putOfflineVideoRecord(record);
      if (!saved) {
        return { ok: false, error: 'Browser storage quota prevented saving this video offline.' };
      }

      return {
        ok: true,
        record: {
          id: record.id,
          url: record.url,
          title: record.title,
          poster: record.poster,
          mimeType: record.mimeType,
          bytes: record.bytes,
          savedAt: record.savedAt,
        },
      };
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        return { ok: false, error: 'Offline save cancelled.' };
      }
      lastError = 'CORS or network error while downloading video.';
    }
  }

  return { ok: false, error: lastError };
}
