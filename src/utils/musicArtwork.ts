import { fetchWithTimeout, isJsonResponse } from './safeWeb';

function cleanTrackQueryPart(text: string): string {
  return (text || '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(official\s*video|lyrics?|audio|hd|hq|4k|mp3|feat\.?|ft\.?)\b/gi, ' ')
    .replace(/[_|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function drawImageSourceToCompactDataUrl(img: HTMLImageElement, maxSize = 220): string {
  try {
    const canvas = document.createElement('canvas');
    const w = img.naturalWidth || maxSize;
    const h = img.naturalHeight || maxSize;
    const scale = Math.min(1, maxSize / Math.max(w, h));
    canvas.width = Math.max(64, Math.round(w * scale));
    canvas.height = Math.max(64, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.78);
  } catch {
    return '';
  }
}

function loadImageElement(src: string, useCors: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    if (useCors) img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 6500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

export async function compressArtworkUrlToDataUrl(rawUrl: string): Promise<string> {
  const cleanUrl = (rawUrl || '').trim();
  if (!cleanUrl) return '';
  if (cleanUrl.startsWith('data:image/')) return cleanUrl;

  // 1. Attempt direct CORS image load + canvas compression so cover art works 100% offline
  const directImg = await loadImageElement(cleanUrl, true);
  if (directImg) {
    const dataUrl = drawImageSourceToCompactDataUrl(directImg, 220);
    if (dataUrl) return dataUrl;
  }

  // 2. Fallback through same-origin artwork proxy to bypass third-party canvas taint
  if (cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')) {
    const proxiedUrl = `/api/media/artwork-proxy?url=${encodeURIComponent(cleanUrl)}`;
    const proxiedImg = await loadImageElement(proxiedUrl, false);
    if (proxiedImg) {
      const dataUrl = drawImageSourceToCompactDataUrl(proxiedImg, 220);
      if (dataUrl) return dataUrl;
    }
  }

  // 3. Last resort: return original HTTPS URL so online cover still renders cleanly
  return cleanUrl.startsWith('https://') ? cleanUrl : '';
}

export async function compressArtworkFileToDataUrl(file: File): Promise<string> {
  if (!file || !file.type.startsWith('image/')) return '';
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const rawData = typeof reader.result === 'string' ? reader.result : '';
      if (!rawData) {
        resolve('');
        return;
      }
      const img = await loadImageElement(rawData, false);
      if (!img) {
        resolve(rawData);
        return;
      }
      const compressed = drawImageSourceToCompactDataUrl(img, 240);
      resolve(compressed || rawData);
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}

export async function autoFetchTrackThumbnail(
  title: string,
  artist: string,
  lang: 'auto' | 'en' | 'am' | 'om' = 'auto'
): Promise<string> {
  const cleanTitle = cleanTrackQueryPart(title);
  const rawArtist = (artist || '').trim();
  const cleanArtist =
    rawArtist &&
    rawArtist.toLowerCase() !== 'local library' &&
    rawArtist.toLowerCase() !== 'unknown artist' &&
    rawArtist.toLowerCase() !== 'local folder'
      ? cleanTrackQueryPart(rawArtist)
      : '';

  if (!cleanTitle) return '';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return '';

  const candidates: string[] = [];

  // 1. Backend multi-provider artwork search (iTunes + Deezer + Audius + AI query cleaner)
  try {
    const res = await fetchWithTimeout(
      `/api/media/artwork?title=${encodeURIComponent(cleanTitle)}&artist=${encodeURIComponent(cleanArtist)}&lang=${encodeURIComponent(lang)}`,
      { timeoutMs: 7000 }
    );
    if (res.ok && isJsonResponse(res)) {
      const data = (await res.json()) as { artworkUrl?: string };
      if (data.artworkUrl) candidates.push(data.artworkUrl);
    }
  } catch {
    // continue to CORS browser endpoints
  }

  // 2. Direct CORS-enabled iTunes Search fallback (great on static Vercel hosting too)
  if (candidates.length === 0) {
    try {
      const term = cleanArtist ? `${cleanArtist} ${cleanTitle}` : cleanTitle;
      const itunesRes = await fetchWithTimeout(
        `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=5`,
        { timeoutMs: 6500 }
      );
      if (itunesRes.ok && isJsonResponse(itunesRes)) {
        const itunesJson = (await itunesRes.json()) as {
          results?: Array<{ artworkUrl100?: string; artworkUrl60?: string }>;
        };
        const hit = itunesJson.results?.find((r) => r.artworkUrl100 || r.artworkUrl60);
        const rawArt = hit?.artworkUrl100 || hit?.artworkUrl60 || '';
        if (rawArt) {
          candidates.push(rawArt.replace(/\/\d+x\d+bb\./i, '/600x600bb.'));
        }
      }
    } catch {
      // ignore iTunes fallback failure
    }
  }

  // 3. Direct Audius Discovery fallback
  if (candidates.length === 0) {
    try {
      const term = cleanArtist ? `${cleanArtist} ${cleanTitle}` : cleanTitle;
      const audRes = await fetchWithTimeout(
        `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(term)}&app_name=HarunPersonalAssistant`,
        { timeoutMs: 6500 }
      );
      if (audRes.ok && isJsonResponse(audRes)) {
        const audJson = (await audRes.json()) as {
          data?: Array<{ artwork?: { '480x480'?: string; '150x150'?: string } }>;
        };
        const hit = audJson.data?.find((d) => d.artwork?.['480x480'] || d.artwork?.['150x150']);
        const art = hit?.artwork?.['480x480'] || hit?.artwork?.['150x150'] || '';
        if (art) candidates.push(art);
      }
    } catch {
      // ignore Audius fallback failure
    }
  }

  for (const url of candidates) {
    const cached = await compressArtworkUrlToDataUrl(url);
    if (cached) return cached;
  }

  return '';
}
