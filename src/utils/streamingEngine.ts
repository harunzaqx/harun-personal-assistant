import { TrackItem } from '../types/vault';
import { safeStorageGet, safeStorageSet } from './safeWeb';
import { safeJsonParse, sanitizeMediaUrl } from './sanitize';

export type StreamTierNumber = 1 | 2 | 3 | 4 | 5;

export interface StreamStatusInfo {
  tier: StreamTierNumber;
  tierLabel: string;
  latencyMs: number;
  notice?: string;
  corsMode: 'cors' | 'relay' | 'synthetic';
  mirrorHost?: string;
}

export interface AudioCandidate {
  url: string;
  tier: StreamTierNumber;
  tierLabel: string;
  latencyMs: number;
  preferCors: boolean;
  mirrorHost?: string;
}

export interface VideoCandidate {
  url: string;
  tier: StreamTierNumber;
  tierLabel: string;
  latencyMs: number;
  isHls: boolean;
  isEmbed?: boolean;
  mirrorHost?: string;
}

export interface NormalizedSourceInfo {
  sourceKind: 'blob' | 'youtube' | 'vimeo' | 'gdrive' | 'dropbox' | 'archive' | 'hls' | 'direct';
  directUrl: string;
  embedUrl?: string;
  videoId?: string;
  isHls: boolean;
}

interface MirrorHealthRecord {
  mirror: string;
  avgLatencyMs: number;
  failCount: number;
  lastOkAt: number;
  demotedUntil: number;
}

const MIRROR_CACHE_KEY = 'healthyMirrorsCache';
const DEFAULT_TIMEOUT_MS = 3500;
const DEMOTION_MS = 5 * 60 * 1000;

export const DEFAULT_AUDIUS_NODES = [
  'https://discoveryprovider.audius.co',
  'https://discoveryprovider2.audius.co',
  'https://discoveryprovider3.audius.co',
];

export const DEFAULT_PIPED_MIRRORS = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.private.coffee',
  'https://pipedapi.tokhmi.xyz',
];

export const DEFAULT_INVIDIOUS_MIRRORS = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
  'https://iv.melmac.space',
];

const memoryResolvedAudioCache = new Map<string, { at: number; candidates: AudioCandidate[] }>();
const memoryResolvedVideoCache = new Map<string, { at: number; candidates: VideoCandidate[]; embedUrl?: string }>();
const AUDIO_CACHE_TTL_MS = 10 * 60 * 1000;

function readMirrorHealthMap(): Record<string, MirrorHealthRecord> {
  const raw = safeStorageGet(MIRROR_CACHE_KEY);
  if (!raw) return {};
  try {
    const parsed = safeJsonParse<Record<string, MirrorHealthRecord>>(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeMirrorHealthMap(map: Record<string, MirrorHealthRecord>): void {
  try {
    safeStorageSet(MIRROR_CACHE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function recordMirrorSuccess(mirror: string, latencyMs: number): void {
  if (!mirror) return;
  const map = readMirrorHealthMap();
  const prev = map[mirror];
  const smoothLatency = prev
    ? Math.round(prev.avgLatencyMs * 0.6 + Math.max(20, latencyMs) * 0.4)
    : Math.max(20, Math.round(latencyMs));
  map[mirror] = {
    mirror,
    avgLatencyMs: smoothLatency,
    failCount: 0,
    lastOkAt: Date.now(),
    demotedUntil: 0,
  };
  writeMirrorHealthMap(map);
}

export function recordMirrorFailure(mirror: string): void {
  if (!mirror) return;
  const map = readMirrorHealthMap();
  const prev = map[mirror];
  const fails = (prev?.failCount || 0) + 1;
  map[mirror] = {
    mirror,
    avgLatencyMs: prev?.avgLatencyMs || 2800,
    failCount: fails,
    lastOkAt: prev?.lastOkAt || 0,
    demotedUntil: fails >= 2 ? Date.now() + DEMOTION_MS : 0,
  };
  writeMirrorHealthMap(map);
}

export function getRankedMirrors(mirrors: string[]): string[] {
  const map = readMirrorHealthMap();
  const now = Date.now();
  const scored = mirrors.map((m, idx) => {
    const rec = map[m];
    const demoted = Boolean(rec && rec.demotedUntil > now);
    const latency = rec?.avgLatencyMs ?? 900 + idx * 120;
    const penalty = demoted ? 50_000 : (rec?.failCount || 0) * 1200;
    return { mirror: m, score: latency + penalty };
  });
  scored.sort((a, b) => a.score - b.score);
  return scored.map((s) => s.mirror);
}

export async function raceHealthyMirrors<T>(
  mirrors: string[],
  task: (mirror: string, signal: AbortSignal) => Promise<T>,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<{ result: T; mirror: string; latencyMs: number }> {
  const ranked = getRankedMirrors(mirrors);
  const attempts = ranked.map(async (mirror) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const startedAt = performance.now();
    try {
      const result = await task(mirror, controller.signal);
      const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
      recordMirrorSuccess(mirror, latencyMs);
      return { result, mirror, latencyMs };
    } catch (err) {
      recordMirrorFailure(mirror);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  });
  return Promise.any(attempts);
}

export function buildEdgeRelayUrl(targetUrl: string): string {
  if (!targetUrl) return '';
  if (targetUrl.startsWith('/api/stream') || targetUrl.startsWith('blob:')) return targetUrl;
  if (targetUrl.startsWith('/api/media/stream-proxy?')) {
    const idx = targetUrl.indexOf('url=');
    if (idx >= 0) {
      return `/api/stream?${targetUrl.slice(idx)}`;
    }
  }
  const safe = sanitizeMediaUrl(targetUrl);
  if (!safe || safe.startsWith('/')) return safe;
  return `/api/stream?url=${encodeURIComponent(safe)}`;
}

export function isHlsStreamUrl(url: string): boolean {
  if (!url) return false;
  return /\.m3u8(\?|$|#)/i.test(url) || url.toLowerCase().includes('format=m3u8');
}

export function buildYouTubeEmbedUrl(videoId: string): string {
  const originParam =
    typeof window !== 'undefined' && window.location?.origin
      ? `&origin=${encodeURIComponent(window.location.origin)}`
      : '';
  return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0&modestbranding=1&playsinline=1${originParam}`;
}

export function isHttpMediaUrl(input: string): boolean {
  const trimmed = (input || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isDirectMediaFileOrStreamUrl(input: string): boolean {
  const trimmed = (input || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:') || trimmed.startsWith('/api/')) return true;
  if (isHlsStreamUrl(trimmed)) return true;
  try {
    const u = new URL(trimmed);
    const path = u.pathname.toLowerCase();
    const host = u.hostname.toLowerCase();
    if (/\.(mp4|m4v|webm|ogg|ogv|mov|mkv|ts|mpd|mp3|m4a|aac|wav)(\?|#|$)/i.test(path)) {
      return true;
    }
    if (host.includes('cloudinary.com') && (path.includes('/video/') || path.includes('/raw/'))) {
      return true;
    }
    if (
      host.includes('googlevideo.com') ||
      host.includes('dl.dropboxusercontent.com') ||
      host.includes('archive.org')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function isLikelyNonMediaWebpageUrl(input: string): boolean {
  const trimmed = (input || '').trim();
  if (!trimmed || !isHttpMediaUrl(trimmed)) return false;
  if (isDirectMediaFileOrStreamUrl(trimmed)) return false;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    const knownEmbedOrSocial = [
      'youtu.be',
      'youtube.com',
      'youtube-nocookie.com',
      'vimeo.com',
      'tiktok.com',
      'instagram.com',
      'facebook.com',
      'fb.watch',
      'x.com',
      'twitter.com',
      'drive.google.com',
      'dropbox.com',
    ];
    if (knownEmbedOrSocial.some((d) => host === d || host.endsWith(`.${d}`))) {
      return false;
    }
    const path = u.pathname.toLowerCase();
    if (!path || path === '/' || /\.(html?|php|aspx?|jsp)(\?|$)/i.test(path)) {
      return true;
    }
    // Generic article/webpage path without media extension or stream query hint
    const hasStreamHint = /(stream|manifest|playlist|m3u8|mp4|video|media)/i.test(u.search);
    return !hasStreamHint && !/\.[a-z0-9]{2,5}$/i.test(path);
  } catch {
    return false;
  }
}

export function normalizeMediaSourceUrl(rawUrl: string): NormalizedSourceInfo {
  const cleaned = sanitizeMediaUrl(rawUrl);
  if (!cleaned) {
    return { sourceKind: 'direct', directUrl: '', isHls: false };
  }
  if (cleaned.startsWith('blob:')) {
    return { sourceKind: 'blob', directUrl: cleaned, isHls: false };
  }
  if (cleaned.startsWith('/api/')) {
    const pipedMatch = cleaned.match(/^\/api\/media\/piped-(?:audio|video)\/([a-zA-Z0-9_-]{6,20})/);
    if (pipedMatch) {
      const vid = pipedMatch[1];
      return {
        sourceKind: 'youtube',
        directUrl: cleaned,
        videoId: vid,
        embedUrl: buildYouTubeEmbedUrl(vid),
        isHls: false,
      };
    }
    const iaMatch = cleaned.match(/^\/api\/media\/ia-(?:audio|video)\/([a-zA-Z0-9._-]+)/);
    if (iaMatch) {
      return {
        sourceKind: 'archive',
        directUrl: cleaned,
        embedUrl: `https://archive.org/embed/${encodeURIComponent(iaMatch[1])}`,
        isHls: false,
      };
    }
    return { sourceKind: 'direct', directUrl: cleaned, isHls: isHlsStreamUrl(cleaned) };
  }

  try {
    const u = new URL(cleaned);
    const host = u.hostname.toLowerCase();

    // 1. YouTube & Shorts & Music
    if (
      host === 'youtu.be' ||
      host.endsWith('youtube.com') ||
      host.endsWith('youtube-nocookie.com')
    ) {
      let videoId = '';
      if (host === 'youtu.be') {
        videoId = u.pathname.split('/').filter(Boolean)[0] || '';
      } else if (u.pathname.startsWith('/shorts/') || u.pathname.startsWith('/embed/') || u.pathname.startsWith('/live/')) {
        videoId = u.pathname.split('/').filter(Boolean)[1] || '';
      } else {
        videoId = u.searchParams.get('v') || '';
      }
      if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
        return {
          sourceKind: 'youtube',
          directUrl: cleaned,
          videoId,
          embedUrl: buildYouTubeEmbedUrl(videoId),
          isHls: false,
        };
      }
    }

    // 2. Vimeo
    if (host.endsWith('vimeo.com')) {
      const m = u.pathname.match(/\/(?:video\/)?(\d{5,14})/);
      if (m) {
        return {
          sourceKind: 'vimeo',
          directUrl: cleaned,
          videoId: m[1],
          embedUrl: `https://player.vimeo.com/video/${encodeURIComponent(m[1])}?autoplay=1`,
          isHls: false,
        };
      }
    }

    // 3. Google Drive share links -> direct uc download + /preview iframe fallback
    if (host.includes('drive.google.com') || host.includes('docs.google.com')) {
      const pathMatch = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
      const driveId = pathMatch?.[1] || u.searchParams.get('id') || '';
      if (driveId) {
        return {
          sourceKind: 'gdrive',
          directUrl: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveId)}`,
          embedUrl: `https://drive.google.com/file/d/${encodeURIComponent(driveId)}/preview`,
          videoId: driveId,
          isHls: false,
        };
      }
    }

    // 4. Dropbox ?dl=0 -> raw=1 direct byte range streaming
    if (host.includes('dropbox.com') || host.includes('dropboxusercontent.com')) {
      const next = new URL(u.toString());
      next.searchParams.delete('dl');
      next.searchParams.set('raw', '1');
      return {
        sourceKind: 'dropbox',
        directUrl: next.toString(),
        isHls: isHlsStreamUrl(next.toString()),
      };
    }

    // 5. Internet Archive details page -> embed + direct
    if (host.endsWith('archive.org') && (u.pathname.startsWith('/details/') || u.pathname.startsWith('/embed/'))) {
      const id = u.pathname.split('/').filter(Boolean)[1] || '';
      if (id) {
        return {
          sourceKind: 'archive',
          directUrl: cleaned,
          videoId: id,
          embedUrl: `https://archive.org/embed/${encodeURIComponent(id)}`,
          isHls: false,
        };
      }
    }

    // 6. Standard HLS or Direct MP4/MP3/Cloudinary
    return {
      sourceKind: isHlsStreamUrl(cleaned) ? 'hls' : 'direct',
      directUrl: cleaned,
      isHls: isHlsStreamUrl(cleaned),
    };
  } catch {
    return { sourceKind: 'direct', directUrl: cleaned, isHls: false };
  }
}

const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/;

export function isValidYouTubeVideoId(id: string | undefined | null): id is string {
  return Boolean(id && YOUTUBE_VIDEO_ID_RE.test(id));
}

export function extractYouTubeVideoIdFromTrack(track: TrackItem | null | undefined): string | null {
  if (!track) return null;
  if (track.embedUrl) {
    const normEmbed = normalizeMediaSourceUrl(track.embedUrl);
    if (normEmbed.sourceKind === 'youtube' && isValidYouTubeVideoId(normEmbed.videoId)) {
      return normEmbed.videoId;
    }
  }
  if (track.streamUrl) {
    const normStream = normalizeMediaSourceUrl(track.streamUrl);
    if (normStream.sourceKind === 'youtube' && isValidYouTubeVideoId(normStream.videoId)) {
      return normStream.videoId;
    }
  }
  if (track.fallbackUrl) {
    const normFb = normalizeMediaSourceUrl(track.fallbackUrl);
    if (normFb.sourceKind === 'youtube' && isValidYouTubeVideoId(normFb.videoId)) {
      return normFb.videoId;
    }
  }
  if (track.id.startsWith('piped_') || track.id.startsWith('inv_')) {
    const idPart = track.id.replace(/^(piped_|inv_)/, '');
    if (isValidYouTubeVideoId(idPart)) return idPart;
  }
  return null;
}

export async function resolveFallbackYouTubeVideoId(track: TrackItem): Promise<string | null> {
  const existing = extractYouTubeVideoIdFromTrack(track);
  if (existing) return existing;

  const q = `${track.title} ${track.artist}`.replace(/\b(Independent Artist|Archive Audio|Audio Mirror|Local Library)\b/gi, '').trim();
  if (!q) return null;

  // Race Piped mirrors for a matching videoId
  try {
    const piped = await raceHealthyMirrors(
      DEFAULT_PIPED_MIRRORS,
      async (mirror, signal) => {
        const r = await fetch(`${mirror}/search?q=${encodeURIComponent(q)}&filter=music_songs`, { signal });
        if (!r.ok) throw new Error('piped fallback err');
        const j = (await r.json()) as { items?: Array<{ url?: string }> };
        for (const item of j.items || []) {
          const m = item.url?.match(/(?:[?&]v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{6,20})/);
          if (m?.[1] && isValidYouTubeVideoId(m[1])) return m[1];
        }
        throw new Error('no piped fallback id');
      },
      2600
    );
    if (isValidYouTubeVideoId(piped.result)) return piped.result;
  } catch {
    // Fall through to Invidious
  }

  try {
    const inv = await raceHealthyMirrors(
      DEFAULT_INVIDIOUS_MIRRORS,
      async (mirror, signal) => {
        const r = await fetch(`${mirror}/api/v1/search?q=${encodeURIComponent(q)}&type=video`, { signal });
        if (!r.ok) throw new Error('inv fallback err');
        const list = (await r.json()) as Array<{ videoId?: string }>;
        for (const item of list || []) {
          if (isValidYouTubeVideoId(item.videoId)) return item.videoId;
        }
        throw new Error('no inv fallback id');
      },
      2600
    );
    if (isValidYouTubeVideoId(inv.result)) return inv.result;
  } catch {
    // ignore
  }

  return null;
}

async function resolveAudiusDirectCandidates(trackIdRaw: string): Promise<AudioCandidate[]> {
  const trackId = trackIdRaw.replace(/^audius_|^aud_/, '').split('?')[0];
  if (!trackId) return [];
  let nodes = [...DEFAULT_AUDIUS_NODES];
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 1800);
    const res = await fetch('https://api.audius.co', { signal: controller.signal });
    clearTimeout(t);
    if (res.ok) {
      const json = (await res.json()) as { data?: string[] };
      if (Array.isArray(json.data) && json.data.length > 0) {
        nodes = json.data.slice(0, 5);
      }
    }
  } catch {
    // use defaults
  }
  const ranked = getRankedMirrors(nodes);
  const out: AudioCandidate[] = [];
  for (const node of ranked.slice(0, 3)) {
    const direct = `${node}/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=HarunPersonalAssistant`;
    out.push({
      url: direct,
      tier: 1,
      tierLabel: 'Stage 1: Direct Native Audio',
      latencyMs: 160,
      preferCors: false,
      mirrorHost: new URL(node).hostname,
    });
  }
  return out;
}

async function resolveVideoIdDirectAudio(videoId: string): Promise<AudioCandidate[]> {
  const candidates: AudioCandidate[] = [];
  // Stage 2: Race Piped and Invidious direct audio mirrors (zero /api/stream proxy, zero forced CORS)
  try {
    const piped = await raceHealthyMirrors(
      DEFAULT_PIPED_MIRRORS,
      async (mirror, signal) => {
        const res = await fetch(`${mirror}/streams/${encodeURIComponent(videoId)}`, { signal });
        if (!res.ok) throw new Error('piped error');
        const json = (await res.json()) as {
          audioStreams?: Array<{ url?: string; bitrate?: number }>;
        };
        const sorted = (json.audioStreams || [])
          .filter((s) => Boolean(s.url))
          .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
        if (sorted.length === 0 || !sorted[0].url) throw new Error('no piped audio');
        return sorted.slice(0, 2).map((s) => s.url as string);
      },
      2200
    );
    for (const rawUrl of piped.result) {
      candidates.push({
        url: rawUrl,
        tier: 2,
        tierLabel: 'Stage 2: Fast Audio Mirror',
        latencyMs: piped.latencyMs,
        preferCors: false,
        mirrorHost: new URL(piped.mirror).hostname,
      });
    }
  } catch {
    // fall through to Invidious
  }

  if (candidates.length === 0) {
    try {
      const inv = await raceHealthyMirrors(
        DEFAULT_INVIDIOUS_MIRRORS,
        async (mirror, signal) => {
          const res = await fetch(`${mirror}/api/v1/videos/${encodeURIComponent(videoId)}`, { signal });
          if (!res.ok) throw new Error('invidious error');
          const json = (await res.json()) as {
            adaptiveFormats?: Array<{ url?: string; type?: string; bitrate?: string }>;
          };
          const audios = (json.adaptiveFormats || [])
            .filter((f) => f.url && (f.type || '').startsWith('audio/'))
            .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
          if (audios.length === 0 || !audios[0].url) throw new Error('no inv audio');
          return audios.slice(0, 2).map((a) => a.url as string);
        },
        2200
      );
      for (const rawUrl of inv.result) {
        candidates.push({
          url: rawUrl,
          tier: 2,
          tierLabel: 'Stage 2: Fast Audio Mirror',
          latencyMs: inv.latencyMs,
          preferCors: false,
          mirrorHost: new URL(inv.mirror).hostname,
        });
      }
    } catch {
      // Stage 3 YouTube Engine will take over cleanly if no direct stream resolves
    }
  }

  return candidates;
}

async function resolveVideoIdDirectVideo(videoId: string): Promise<VideoCandidate[]> {
  const candidates: VideoCandidate[] = [];
  try {
    const piped = await raceHealthyMirrors(
      DEFAULT_PIPED_MIRRORS,
      async (mirror, signal) => {
        const res = await fetch(`${mirror}/streams/${encodeURIComponent(videoId)}`, { signal });
        if (!res.ok) throw new Error('piped vid err');
        const json = (await res.json()) as {
          hls?: string;
          videoStreams?: Array<{ url?: string; videoOnly?: boolean; quality?: string }>;
        };
        const out: Array<{ url: string; hls: boolean }> = [];
        if (json.hls) out.push({ url: json.hls, hls: true });
        const muxed = (json.videoStreams || []).filter((v) => !v.videoOnly && v.url);
        for (const m of muxed.slice(0, 2)) {
          if (m.url) out.push({ url: m.url, hls: false });
        }
        if (out.length === 0) throw new Error('no video stream');
        return out;
      },
      DEFAULT_TIMEOUT_MS
    );
    for (const item of piped.result) {
      candidates.push({
        url: item.url,
        tier: 2,
        tierLabel: 'Tier 2: Fast Video Mirror',
        latencyMs: piped.latencyMs,
        isHls: item.hls || isHlsStreamUrl(item.url),
        mirrorHost: new URL(piped.mirror).hostname,
      });
      if (!item.hls) {
        candidates.push({
          url: buildEdgeRelayUrl(item.url),
          tier: 4,
          tierLabel: 'Tier 4: Edge CORS Relay',
          latencyMs: piped.latencyMs + 50,
          isHls: false,
          mirrorHost: 'edge-relay',
        });
      }
    }
  } catch {
    // fall through
  }

  if (candidates.length === 0) {
    try {
      const inv = await raceHealthyMirrors(
        DEFAULT_INVIDIOUS_MIRRORS,
        async (mirror, signal) => {
          const res = await fetch(`${mirror}/api/v1/videos/${encodeURIComponent(videoId)}`, { signal });
          if (!res.ok) throw new Error('inv vid err');
          const json = (await res.json()) as {
            hlsUrl?: string;
            formatStreams?: Array<{ url?: string }>;
          };
          const out: Array<{ url: string; hls: boolean }> = [];
          if (json.hlsUrl) out.push({ url: json.hlsUrl, hls: true });
          for (const fs of (json.formatStreams || []).slice(0, 2)) {
            if (fs.url) out.push({ url: fs.url, hls: false });
          }
          if (out.length === 0) throw new Error('no inv vid stream');
          return out;
        },
        DEFAULT_TIMEOUT_MS
      );
      for (const item of inv.result) {
        candidates.push({
          url: item.hls ? item.url : buildEdgeRelayUrl(item.url),
          tier: item.hls ? 2 : 4,
          tierLabel: item.hls ? 'Tier 2: Fast Video Mirror' : 'Tier 4: Edge CORS Relay',
          latencyMs: inv.latencyMs,
          isHls: item.hls || isHlsStreamUrl(item.url),
          mirrorHost: new URL(inv.mirror).hostname,
        });
      }
    } catch {
      // continue to server proxy + embed
    }
  }

  candidates.push({
    url: `/api/media/piped-video/${encodeURIComponent(videoId)}`,
    tier: 2,
    tierLabel: 'Tier 2: Fast Video Mirror',
    latencyMs: 320,
    isHls: false,
    mirrorHost: 'local-relay',
  });

  candidates.push({
    url: buildYouTubeEmbedUrl(videoId),
    tier: 5,
    tierLabel: 'Tier 5: Safe YouTube Embed',
    latencyMs: 120,
    isHls: false,
    isEmbed: true,
    mirrorHost: 'youtube.com',
  });

  return candidates;
}

export async function resolveTrackAudioCandidates(track: TrackItem): Promise<AudioCandidate[]> {
  if (!track || !track.streamUrl) return [];

  if (track.isLocal || track.streamUrl.startsWith('blob:')) {
    return [
      {
        url: track.streamUrl,
        tier: 1,
        tierLabel: 'Tier 1: Offline Vault',
        latencyMs: 0,
        preferCors: true,
        mirrorHost: 'indexeddb',
      },
    ];
  }

  const cacheKey = `${track.id}:${track.streamUrl}`;
  const cached = memoryResolvedAudioCache.get(cacheKey);
  if (cached && Date.now() - cached.at < AUDIO_CACHE_TTL_MS && cached.candidates.length > 0) {
    return cached.candidates;
  }

  const candidates: AudioCandidate[] = [];
  const src = track.streamUrl;

  if (track.id.startsWith('audius_') || track.id.startsWith('aud_') || src.includes('/api/media/audius-stream/')) {
    const audCandidates = await resolveAudiusDirectCandidates(
      src.includes('/audius-stream/') ? src.split('/audius-stream/')[1] : track.id
    );
    candidates.push(...audCandidates);
  } else if (
    track.id.startsWith('piped_') ||
    track.id.startsWith('inv_') ||
    src.includes('/api/media/piped-audio/')
  ) {
    const vid = src.includes('/piped-audio/')
      ? decodeURIComponent(src.split('/piped-audio/')[1].split('?')[0])
      : track.id.replace(/^(piped_|inv_)/, '');
    const pipedCandidates = await resolveVideoIdDirectAudio(vid);
    candidates.push(...pipedCandidates);
  } else {
    const norm = normalizeMediaSourceUrl(src);
    if (norm.sourceKind === 'youtube' && norm.videoId) {
      candidates.push(...(await resolveVideoIdDirectAudio(norm.videoId)));
    } else if (norm.directUrl) {
      const isArchiveOrCloudinary =
        norm.directUrl.includes('archive.org') ||
        norm.directUrl.includes('cloudinary.com') ||
        norm.directUrl.includes('jamendo.com');
      const isLocalRoute = norm.directUrl.startsWith('/api/');
      const host = norm.directUrl.startsWith('http') ? new URL(norm.directUrl).hostname : 'archive';
      candidates.push({
        url: norm.directUrl,
        tier: isArchiveOrCloudinary || isLocalRoute ? 1 : 1,
        tierLabel: isArchiveOrCloudinary ? 'Stage 1: Direct Archive/CDN' : 'Stage 1: Direct Native Audio',
        latencyMs: 160,
        preferCors: false,
        mirrorHost: host,
      });
    }
  }

  if (track.fallbackUrl) {
    const safeFb = sanitizeMediaUrl(track.fallbackUrl);
    if (safeFb && !safeFb.startsWith('/api/stream') && !candidates.some((c) => c.url === safeFb)) {
      candidates.push({
        url: safeFb,
        tier: 2,
        tierLabel: 'Stage 2: Backup Direct Mirror',
        latencyMs: 220,
        preferCors: false,
        mirrorHost: 'backup',
      });
    }
  }
  if (track.cloudUrl) {
    const safeCloud = sanitizeMediaUrl(track.cloudUrl);
    if (safeCloud && !candidates.some((c) => c.url === safeCloud)) {
      candidates.push({
        url: safeCloud,
        tier: 1,
        tierLabel: 'Stage 1: Cloudinary CDN',
        latencyMs: 140,
        preferCors: false,
        mirrorHost: 'res.cloudinary.com',
      });
    }
  }
  if (Array.isArray(track.mirrorCandidates)) {
    for (const m of track.mirrorCandidates) {
      const safeM = sanitizeMediaUrl(m);
      if (safeM && !safeM.startsWith('/api/stream') && !candidates.some((c) => c.url === safeM)) {
        candidates.push({
          url: safeM,
          tier: 2,
          tierLabel: 'Stage 2: Fast Audio Mirror',
          latencyMs: 240,
          preferCors: false,
          mirrorHost: 'mirror',
        });
      }
    }
  }

  // Deduplicate by URL preserving order
  const deduped: AudioCandidate[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    if (!c.url || c.url.startsWith('/api/stream') || seen.has(c.url)) continue;
    seen.add(c.url);
    deduped.push(c);
  }

  memoryResolvedAudioCache.set(cacheKey, { at: Date.now(), candidates: deduped });
  return deduped;
}

export async function prefetchNextAudioTrack(track: TrackItem | null | undefined): Promise<void> {
  if (!track || track.isLocal || !track.streamUrl) return;
  try {
    const candidates = await resolveTrackAudioCandidates(track);
    const first = candidates[0];
    if (first && first.url && !first.url.startsWith('blob:')) {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 3000);
      fetch(first.url, { method: 'HEAD', signal: controller.signal }).catch(() => {});
      setTimeout(() => clearTimeout(t), 3100);
    }
  } catch {
    // ignore prefetch failure
  }
}

export async function resolveCinemaVideoPlan(
  rawUrl: string,
  explicitEmbedUrl?: string
): Promise<{ candidates: VideoCandidate[]; fallbackEmbedUrl?: string }> {
  const key = `${rawUrl}::${explicitEmbedUrl || ''}`;
  const cached = memoryResolvedVideoCache.get(key);
  if (cached && Date.now() - cached.at < AUDIO_CACHE_TTL_MS && cached.candidates.length > 0) {
    return { candidates: cached.candidates, fallbackEmbedUrl: cached.embedUrl };
  }

  const norm = normalizeMediaSourceUrl(rawUrl);
  const candidates: VideoCandidate[] = [];
  const embedFallback = explicitEmbedUrl || norm.embedUrl;

  if (norm.sourceKind === 'blob') {
    candidates.push({
      url: norm.directUrl,
      tier: 1,
      tierLabel: 'Tier 1: Local File',
      latencyMs: 0,
      isHls: false,
      mirrorHost: 'local-file',
    });
  } else if (norm.sourceKind === 'youtube' && norm.videoId) {
    candidates.push(...(await resolveVideoIdDirectVideo(norm.videoId)));
  } else if (norm.sourceKind === 'vimeo' && norm.embedUrl) {
    candidates.push({
      url: norm.embedUrl,
      tier: 5,
      tierLabel: 'Tier 5: Vimeo Embed',
      latencyMs: 120,
      isHls: false,
      isEmbed: true,
      mirrorHost: 'player.vimeo.com',
    });
  } else if (norm.directUrl) {
    const isLocalRoute = norm.directUrl.startsWith('/api/');
    const isHls = norm.isHls;
    const host = norm.directUrl.startsWith('http') ? new URL(norm.directUrl).hostname : 'relay';
    candidates.push({
      url: norm.directUrl,
      tier: isLocalRoute ? 2 : isHls ? 2 : 3,
      tierLabel: isHls
        ? 'Tier 2: HLS Adaptive Stream'
        : isLocalRoute
          ? 'Tier 2: Fast Video Mirror'
          : 'Tier 3: Direct CDN / Archive',
      latencyMs: 190,
      isHls,
      mirrorHost: host,
    });
    if (!isLocalRoute && !isHls) {
      candidates.push({
        url: buildEdgeRelayUrl(norm.directUrl),
        tier: 4,
        tierLabel: 'Tier 4: Edge CORS Relay',
        latencyMs: 250,
        isHls: false,
        mirrorHost: 'edge-relay',
      });
    }
    if (embedFallback) {
      candidates.push({
        url: embedFallback,
        tier: 5,
        tierLabel: 'Tier 5: Privacy Embed',
        latencyMs: 140,
        isHls: false,
        isEmbed: true,
        mirrorHost: 'sandbox-embed',
      });
    }
  }

  const deduped: VideoCandidate[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    if (!c.url || seen.has(c.url)) continue;
    seen.add(c.url);
    deduped.push(c);
  }

  memoryResolvedVideoCache.set(key, { at: Date.now(), candidates: deduped, embedUrl: embedFallback });
  return { candidates: deduped, fallbackEmbedUrl: embedFallback };
}

/**
 * Client-side 3-Tier Music Search fallback for static deployments (e.g. Vercel without Express)
 */
export async function searchAudioMirrorsClient(query: string): Promise<TrackItem[]> {
  const q = query.trim();
  if (!q) return [];
  const collected: TrackItem[] = [];

  // Tier 1: Audius discovery race
  try {
    const aud = await raceHealthyMirrors(
      DEFAULT_AUDIUS_NODES,
      async (node, signal) => {
        const r = await fetch(
          `${node}/v1/tracks/search?query=${encodeURIComponent(q)}&app_name=HarunPersonalAssistant`,
          { signal }
        );
        if (!r.ok) throw new Error('audius search err');
        const json = (await r.json()) as {
          data?: Array<{
            id: string;
            title?: string;
            user?: { name?: string };
            duration?: number;
            artwork?: { '480x480'?: string; '150x150'?: string };
          }>;
        };
        if (!Array.isArray(json.data) || json.data.length === 0) throw new Error('no audius tracks');
        return { node, tracks: json.data };
      },
      3500
    );
    for (const t of aud.result.tracks.slice(0, 10)) {
      collected.push({
        id: `audius_${t.id}`,
        title: t.title || 'Untitled Track',
        artist: t.user?.name || 'Independent Artist',
        duration: t.duration || 210,
        artwork: t.artwork?.['480x480'] || t.artwork?.['150x150'] || '',
        streamUrl: `${aud.result.node}/v1/tracks/${encodeURIComponent(t.id)}/stream?app_name=HarunPersonalAssistant`,
        source: 'Audius Direct',
      });
    }
  } catch {
    // ignore
  }

  // Tier 2: Piped or Invidious search race
  try {
    const piped = await raceHealthyMirrors(
      DEFAULT_PIPED_MIRRORS,
      async (mirror, signal) => {
        const r = await fetch(`${mirror}/search?q=${encodeURIComponent(q)}&filter=music_songs`, { signal });
        if (!r.ok) throw new Error('piped err');
        const j = (await r.json()) as {
          items?: Array<{
            url?: string;
            title?: string;
            uploaderName?: string;
            duration?: number;
            thumbnail?: string;
          }>;
        };
        if (!Array.isArray(j.items) || j.items.length === 0) throw new Error('empty');
        return j.items;
      },
      3500
    );
    for (const item of piped.result.slice(0, 8)) {
      const vid = item.url?.match(/(?:[?&]v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{6,20})/)?.[1] || '';
      if (!vid) continue;
      collected.push({
        id: `piped_${vid}`,
        title: item.title || q,
        artist: item.uploaderName || 'Global Music',
        duration: item.duration || 210,
        artwork: item.thumbnail || '',
        streamUrl: `/api/media/piped-audio/${encodeURIComponent(vid)}`,
        embedUrl: buildYouTubeEmbedUrl(vid),
        source: 'Piped Mirror Pool',
      });
    }
  } catch {
    try {
      const inv = await raceHealthyMirrors(
        DEFAULT_INVIDIOUS_MIRRORS,
        async (mirror, signal) => {
          const r = await fetch(`${mirror}/api/v1/search?q=${encodeURIComponent(q)}&type=video`, { signal });
          if (!r.ok) throw new Error('inv err');
          const list = (await r.json()) as Array<{
            videoId?: string;
            title?: string;
            author?: string;
            lengthSeconds?: number;
            videoThumbnails?: Array<{ url?: string }>;
          }>;
          if (!Array.isArray(list) || list.length === 0) throw new Error('empty');
          return list;
        },
        3500
      );
      for (const item of inv.result.slice(0, 8)) {
        if (!item.videoId) continue;
        collected.push({
          id: `inv_${item.videoId}`,
          title: item.title || q,
          artist: item.author || 'Audio Mirror',
          duration: item.lengthSeconds || 210,
          artwork: item.videoThumbnails?.[0]?.url || '',
          streamUrl: `/api/media/piped-audio/${encodeURIComponent(item.videoId)}`,
          embedUrl: buildYouTubeEmbedUrl(item.videoId),
          source: 'Invidious Mirror Pool',
        });
      }
    } catch {
      // ignore
    }
  }

  return collected;
}

export async function searchVideoMirrorsClient(query: string): Promise<
  Array<{
    id: string;
    title: string;
    channel: string;
    thumbnail: string;
    streamUrl: string;
    embedUrl?: string;
    source: string;
  }>
> {
  const q = query.trim();
  if (!q) return [];
  const videos: Array<{
    id: string;
    title: string;
    channel: string;
    thumbnail: string;
    streamUrl: string;
    embedUrl?: string;
    source: string;
  }> = [];

  try {
    const piped = await raceHealthyMirrors(
      DEFAULT_PIPED_MIRRORS,
      async (mirror, signal) => {
        const r = await fetch(`${mirror}/search?q=${encodeURIComponent(q)}&filter=videos`, { signal });
        if (!r.ok) throw new Error('piped vid err');
        const j = (await r.json()) as {
          items?: Array<{ url?: string; title?: string; uploaderName?: string; thumbnail?: string }>;
        };
        if (!Array.isArray(j.items) || j.items.length === 0) throw new Error('empty');
        return j.items;
      },
      3500
    );
    for (const item of piped.result.slice(0, 8)) {
      const vid = item.url?.match(/(?:[?&]v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{6,20})/)?.[1] || '';
      if (!vid) continue;
      videos.push({
        id: `piped_vid_${vid}`,
        title: item.title || q,
        channel: item.uploaderName || 'Video Channel',
        thumbnail: item.thumbnail || '',
        streamUrl: `https://www.youtube.com/watch?v=${vid}`,
        embedUrl: buildYouTubeEmbedUrl(vid),
        source: 'Piped Cinema',
      });
    }
  } catch {
    try {
      const inv = await raceHealthyMirrors(
        DEFAULT_INVIDIOUS_MIRRORS,
        async (mirror, signal) => {
          const r = await fetch(`${mirror}/api/v1/search?q=${encodeURIComponent(q)}&type=video`, { signal });
          if (!r.ok) throw new Error('inv vid err');
          const list = (await r.json()) as Array<{
            videoId?: string;
            title?: string;
            author?: string;
            videoThumbnails?: Array<{ url?: string }>;
          }>;
          if (!Array.isArray(list) || list.length === 0) throw new Error('empty');
          return list;
        },
        3500
      );
      for (const item of inv.result.slice(0, 8)) {
        if (!item.videoId) continue;
        videos.push({
          id: `inv_vid_${item.videoId}`,
          title: item.title || q,
          channel: item.author || 'Video Mirror',
          thumbnail: item.videoThumbnails?.[0]?.url || '',
          streamUrl: `https://www.youtube.com/watch?v=${item.videoId}`,
          embedUrl: buildYouTubeEmbedUrl(item.videoId),
          source: 'Invidious Cinema',
        });
      }
    } catch {
      // ignore
    }
  }
  return videos;
}

export interface UniversalResolvedMedia {
  ok: boolean;
  provider: string;
  author?: string;
  title: string;
  thumbnail: string;
  mediaType: 'video' | 'audio';
  primaryStreamUrl: string;
  audioUrl?: string;
  embedUrl?: string;
  isHls: boolean;
}

export async function resolveUniversalMediaUrl(rawUrl: string): Promise<UniversalResolvedMedia> {
  const safe = sanitizeMediaUrl(rawUrl);
  if (!safe) {
    return { ok: false, provider: 'Direct Link', title: 'External Media', thumbnail: '', mediaType: 'video', primaryStreamUrl: '', isHls: false };
  }

  const norm = normalizeMediaSourceUrl(safe);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    const res = await fetch(`/api/resolve?url=${encodeURIComponent(safe)}`, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        provider?: string;
        author?: string;
        title?: string;
        thumbnail?: string;
        mediaType?: 'video' | 'audio';
        streams?: Array<{ url?: string; isHls?: boolean; mimeType?: string }>;
        audioUrl?: string;
        embedUrl?: string;
      };
      const firstStream = (data.streams || []).find((s) => Boolean(s.url));
      const directUrl = firstStream?.url ? sanitizeMediaUrl(firstStream.url) : '';
      const safeEmbed = data.embedUrl ? sanitizeMediaUrl(data.embedUrl) : norm.embedUrl;
      const safeAudio = data.audioUrl ? sanitizeMediaUrl(data.audioUrl) : '';
      if (directUrl || safeEmbed || safeAudio) {
        return {
          ok: true,
          provider: data.provider || norm.sourceKind || 'Universal Link',
          author: data.author || undefined,
          title: data.title || 'Resolved Stream',
          thumbnail: data.thumbnail || '',
          mediaType: data.mediaType === 'audio' ? 'audio' : 'video',
          primaryStreamUrl: directUrl || safeAudio || safe,
          audioUrl: safeAudio || undefined,
          embedUrl: safeEmbed || undefined,
          isHls: Boolean(firstStream?.isHls || isHlsStreamUrl(directUrl || safe)),
        };
      }
    }
  } catch {
    // fallback to normalized local plan
  }

  return {
    ok: Boolean(norm.directUrl || norm.embedUrl),
    provider: norm.sourceKind || 'Direct Link',
    title: norm.videoId ? `Stream (${norm.videoId})` : 'External Stream',
    thumbnail: '',
    mediaType: 'video',
    primaryStreamUrl: norm.directUrl || safe,
    embedUrl: norm.embedUrl,
    isHls: norm.isHls,
  };
}
