import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { OfflineAudioTrackMeta, OfflineLyricCacheEntry, TrackItem } from '../types/vault';
import { useVault } from './VaultContext';
import { SoundFX } from '../utils/soundfx';
import { getOfflineTrackSignature, parseOfflineTrackMeta } from '../utils/offlineLyrics';
import { requestAudioFocus, subscribeAudioFocus } from '../utils/audioCoordinator';
import { fetchWithTimeout, isJsonResponse, safeStorageGet, safeStorageSet } from '../utils/safeWeb';
import {
  deleteAudioRecordFromIDB,
  getAllAudioRecordsFromIDB,
  OfflineAudioListItem,
  saveAudioRecordToIDB,
  updateAudioArtworkInIDB,
  updateAudioDurationInIDB,
} from '../utils/offlineAudioDB';
import {
  AILyricTimingGuidance,
  analyzeAndRealignLyricsTiming,
  buildTimedLyricsTimeline,
  TimedLyricLine,
} from '../utils/lyricsEngine';
import { autoFetchTrackThumbnail } from '../utils/musicArtwork';
import { createDefaultFeaturesV6 } from '../data/seedData';
import { sanitizePlainText } from '../utils/sanitize';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [7, 6, 5, 3, 1, 0, 0, 1, 2, 2],
  'Vocal Clarity': [-2, -1, 0, 2, 4, 5, 4, 2, 1, 0],
  'Lo-Fi Chill': [3, 2, 1, 0, -1, -2, -2, -3, -4, -5],
  Stadium: [5, 4, 2, 0, -1, 1, 3, 4, 5, 4],
};

export interface LrcLine {
  timeSec: number;
  text: string;
}

export function parseLrc(raw: string): LrcLine[] {
  const lines = raw.split(/\r?\n/);
  const parsed: LrcLine[] = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const line of lines) {
    let match: RegExpExecArray | null;
    const text = line.replace(regex, '').trim();
    regex.lastIndex = 0;
    while ((match = regex.exec(line)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const ms = match[3] ? Number(match[3].padEnd(3, '0')) / 1000 : 0;
      parsed.push({ timeSec: mins * 60 + secs + ms, text: text || '♪' });
    }
  }
  return parsed.sort((a, b) => a.timeSec - b.timeSec);
}

export interface LyricsSearchResult {
  found: boolean;
  syncedLyrics: string;
  plainLyrics: string;
  source: string;
}

interface MusicContextValue {
  queue: TrackItem[];
  currentIndex: number;
  currentTrack: TrackItem | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  crossfade: boolean;
  sleepTimerMin: number | null;
  eqBands: number[];
  eqPresetName: string;
  deckExpanded: boolean;
  setDeckExpanded: (v: boolean) => void;
  visualizerMode: 'bars' | 'ring' | 'vinyl';
  setVisualizerMode: (m: 'bars' | 'ring' | 'vinyl') => void;
  analyserNode: AnalyserNode | null;
  lyricsLines: LrcLine[];
  timedLyrics: TimedLyricLine[];
  rawSyncedLyrics: string;
  plainLyrics: string;
  lyricsSource: string;
  lyricsLoading: boolean;
  lyricOffsetSec: number;
  adjustLyricOffset: (deltaSec: number) => void;
  resetLyricOffset: () => void;
  getRawAudioTime: () => number;
  localTracks: TrackItem[];
  offlineTracksMeta: OfflineAudioListItem[];
  offlineStorageMb: number;
  offlineLoading: boolean;
  importOfflineFiles: (files: FileList | File[]) => Promise<number>;
  importSingleOfflineTrack: (
    file: File,
    opts?: {
      title?: string;
      artist?: string;
      folderName?: string;
      playlistId?: string;
    }
  ) => Promise<TrackItem | null>;
  removeOfflineTrack: (trackId: string) => Promise<void>;
  refreshOfflineLibrary: () => Promise<void>;
  bookmarkCurrentAudioMoment: (note?: string) => boolean;
  playTrack: (track: TrackItem, replaceQueue?: TrackItem[]) => void;
  playNextInQueue: (track: TrackItem) => void;
  addToQueue: (track: TrackItem) => void;
  removeFromQueue: (index: number) => void;
  moveQueueItem: (from: number, to: number) => void;
  togglePlayPause: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seekTo: (sec: number) => void;
  skipBy: (deltaSec: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (r: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  toggleCrossfade: () => void;
  setSleepTimer: (mins: number | null) => void;
  setEqBand: (index: number, db: number) => void;
  applyEqPreset: (name: string) => void;
  fetchLyricsForTrack: (track: TrackItem) => Promise<void>;
  searchAndSaveLyricsForTrack: (
    track: TrackItem,
    customTitle?: string,
    customArtist?: string,
    langHint?: 'auto' | 'en' | 'am' | 'om'
  ) => Promise<LyricsSearchResult>;
  saveTrackLyricsToVault: (
    track: TrackItem,
    syncedLyrics: string,
    plainLyrics: string,
    source?: string,
    options?: { wordSyncedLyrics?: string; timingOffsetSec?: number }
  ) => void;
  stampLyricLine: (text: string) => void;
  saveCustomLyrics: (rawLrc: string) => void;
  saveTrackArtwork: (track: TrackItem, artworkUrlOrDataUrl: string) => void;
  refreshTrackArtwork: (
    track: TrackItem,
    customTitle?: string,
    customArtist?: string,
    langHint?: 'auto' | 'en' | 'am' | 'om'
  ) => Promise<string>;
  aiAutoSyncLyrics: (track?: TrackItem) => Promise<{ ok: boolean; message: string }>;
  aiSyncingLyrics: boolean;
}

const MusicContext = createContext<MusicContextValue | null>(null);

export const MusicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { updateVault, vault } = useVault();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceConnectedRef = useRef(false);

  const [queue, setQueue] = useState<TrackItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('off');
  const [crossfade, setCrossfade] = useState(false);
  const [sleepTimerMin, setSleepTimerMin] = useState<number | null>(null);
  const [eqBands, setEqBands] = useState<number[]>(EQ_PRESETS.Flat);
  const [eqPresetName, setEqPresetName] = useState('Flat');
  const [deckExpanded, setDeckExpanded] = useState(false);
  const [visualizerMode, setVisualizerMode] = useState<'bars' | 'ring' | 'vinyl'>('bars');

  const [lyricsLines, setLyricsLines] = useState<LrcLine[]>([]);
  const [rawSyncedLyrics, setRawSyncedLyrics] = useState('');
  const [plainLyrics, setPlainLyrics] = useState('');
  const [lyricsSource, setLyricsSource] = useState('');
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [aiSyncingLyrics, setAiSyncingLyrics] = useState(false);
  const [lyricOffsetSec, setLyricOffsetSec] = useState(0);

  const [localTracks, setLocalTracks] = useState<TrackItem[]>([]);
  const [offlineTracksMeta, setOfflineTracksMeta] = useState<OfflineAudioListItem[]>([]);
  const [offlineStorageMb, setOfflineStorageMb] = useState(0);
  const [offlineLoading, setOfflineLoading] = useState(false);
  const blobUrlsRef = useRef<Map<string, string>>(new Map());
  const artworkInFlightRef = useRef<Set<string>>(new Set());

  const currentTrack = useMemo(() => queue[currentIndex] || null, [queue, currentIndex]);
  const currentTrackRef = useRef<TrackItem | null>(null);

  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);

  const timedLyrics = useMemo(() => {
    const dur = duration || currentTrack?.duration || 180;
    return buildTimedLyricsTimeline(rawSyncedLyrics, plainLyrics, dur);
  }, [currentTrack?.duration, duration, plainLyrics, rawSyncedLyrics]);

  const getRawAudioTime = useCallback(() => {
    return audioRef.current?.currentTime || 0;
  }, []);

  const refreshOfflineLibrary = useCallback(async () => {
    setOfflineLoading(true);
    try {
      const records = await getAllAudioRecordsFromIDB();
      const totalBytes = records.reduce((s, r) => s + (Number(r.sizeBytes) || r.blob?.size || 0), 0);
      setOfflineStorageMb(Math.round((totalBytes / (1024 * 1024)) * 100) / 100);

      const activeIds = new Set(records.map((r) => r.id));
      // Revoke stale URLs no longer in IDB
      for (const [id, url] of blobUrlsRef.current.entries()) {
        if (!activeIds.has(id)) {
          URL.revokeObjectURL(url);
          blobUrlsRef.current.delete(id);
        }
      }

      const tracks: TrackItem[] = [];
      const metas: OfflineAudioListItem[] = [];

      for (const rec of records) {
        let blobUrl = blobUrlsRef.current.get(rec.id);
        if (!blobUrl && rec.blob) {
          try {
            blobUrl = URL.createObjectURL(rec.blob);
            blobUrlsRef.current.set(rec.id, blobUrl);
          } catch {
            blobUrl = '';
          }
        }
        if (!blobUrl) continue;

        const cachedArt =
          rec.artwork ||
          vault?.entertainment?.trackArtworks?.[rec.signature] ||
          safeStorageGet(`art_sig_${rec.signature}`) ||
          '';

        tracks.push({
          id: rec.id,
          title: rec.title,
          artist: rec.artist,
          duration: rec.duration || 0,
          artwork: cachedArt,
          streamUrl: blobUrl,
          source: rec.folderName ? `Offline (${rec.folderName})` : 'Offline Vault Audio',
          isLocal: true,
          signature: rec.signature,
        });
        metas.push({
          id: rec.id,
          title: rec.title,
          artist: rec.artist,
          duration: rec.duration || 0,
          signature: rec.signature,
          folderName: rec.folderName || 'Local Folder',
          dateAdded: rec.dateAdded,
          sizeBytes: Number(rec.sizeBytes) || rec.blob?.size || 0,
          mimeType: rec.mimeType || 'audio/mpeg',
          artwork: cachedArt,
        });
      }

      setLocalTracks(tracks);
      setOfflineTracksMeta(metas);
    } catch {
      // ignore IDB read failure
    } finally {
      setOfflineLoading(false);
    }
  }, [vault?.entertainment?.trackArtworks]);

  useEffect(() => {
    refreshOfflineLibrary();
  }, [refreshOfflineLibrary]);

  useEffect(() => {
    const urlsMap = blobUrlsRef.current;
    return () => {
      for (const url of urlsMap.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      urlsMap.clear();
    };
  }, []);

  // Initialize single <audio> element + coordinate global audio focus
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audioRef.current = audio;

    const onTime = () => setCurrentTime(audio.currentTime || 0);
    const onMeta = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      setDuration(dur);
      const tr = currentTrackRef.current;
      if (tr?.isLocal && dur > 0 && (!tr.duration || Math.abs(tr.duration - dur) > 2)) {
        updateAudioDurationInIDB(tr.id, dur).catch(() => {});
        setLocalTracks((prev) => prev.map((x) => (x.id === tr.id ? { ...x, duration: Math.round(dur) } : x)));
      }
    };
    const onPlay = () => {
      requestAudioFocus('music');
      setIsPlaying(true);
    };
    const onPause = () => setIsPlaying(false);
    const onErr = () => {
      const src = audio.src;
      if (src && !src.includes('/api/media/stream-proxy') && !src.startsWith('blob:') && src.startsWith('http')) {
        const resumeAt = audio.currentTime || 0;
        audio.src = `/api/media/stream-proxy?url=${encodeURIComponent(src)}`;
        audio.currentTime = resumeAt;
        audio.play().catch(() => setIsPlaying(false));
      } else {
        setIsPlaying(false);
      }
    };

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('durationchange', onMeta);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('error', onErr);

    const unsubscribeFocus = subscribeAudioFocus('music', () => {
      if (!audio.paused) audio.pause();
    });

    return () => {
      unsubscribeFocus();
      audio.pause();
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('durationchange', onMeta);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('error', onErr);
    };
  }, []);

  // Connect Web Audio 10-Band EQ safely (never breaks playback on CORS)
  const ensureAudioGraph = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || sourceConnectedRef.current) return;
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = audioCtxRef.current || new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});

      const src = ctx.createMediaElementSource(audio);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyserRef.current = analyser;

      const filters = EQ_FREQUENCIES.map((freq, idx) => {
        const f = ctx.createBiquadFilter();
        f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = 1.4;
        f.gain.value = eqBands[idx] || 0;
        return f;
      });
      filtersRef.current = filters;

      let prev: AudioNode = src;
      for (const f of filters) {
        prev.connect(f);
        prev = f;
      }
      prev.connect(analyser);
      analyser.connect(ctx.destination);
      sourceConnectedRef.current = true;
    } catch {
      // Graceful fallback: native HTML5 audio plays without Web Audio interception
    }
  }, [eqBands]);

  const saveTrackLyricsToVault = useCallback(
    (
      track: TrackItem,
      syncedLyrics: string,
      plain: string,
      source = 'Saved Offline',
      options?: { wordSyncedLyrics?: string; timingOffsetSec?: number }
    ) => {
      const sig = track.signature || getOfflineTrackSignature(track.artist, track.title);
      const existing =
        vault?.entertainment?.savedLyricsVault?.[sig] || vault?.entertainment?.offlineLyricsMap?.[sig];
      const nextOffset =
        typeof options?.timingOffsetSec === 'number'
          ? options.timingOffsetSec
          : typeof existing?.timingOffsetSec === 'number'
            ? existing.timingOffsetSec
            : 0;
      const nextWordSynced =
        options?.wordSyncedLyrics !== undefined
          ? options.wordSyncedLyrics
          : existing?.wordSyncedLyrics;

      const entry: OfflineLyricCacheEntry = {
        signature: sig,
        title: track.title,
        artist: track.artist,
        syncedLyrics,
        plainLyrics: plain,
        ...(nextWordSynced ? { wordSyncedLyrics: nextWordSynced } : {}),
        timingOffsetSec: nextOffset,
        source,
        updatedAt: new Date().toISOString(),
      };

      const cachePayload = JSON.stringify({
        syncedLyrics,
        plainLyrics: plain,
        wordSyncedLyrics: nextWordSynced,
        timingOffsetSec: nextOffset,
        source,
      });
      safeStorageSet(`lyrics_sig_${sig}`, cachePayload);
      safeStorageSet(`lyrics_${track.id}`, cachePayload);

      if (vault) {
        updateVault((prev) => ({
          ...prev,
          entertainment: {
            ...(prev.entertainment || { offlineLyricsMap: {} }),
            offlineLyricsMap: {
              ...(prev.entertainment?.offlineLyricsMap || {}),
              [sig]: entry,
            },
            savedLyricsVault: {
              ...(prev.entertainment?.savedLyricsVault || prev.entertainment?.offlineLyricsMap || {}),
              [sig]: entry,
            },
          },
        }));
      }

      if (
        currentTrack &&
        (currentTrack.id === track.id ||
          (currentTrack.signature || getOfflineTrackSignature(currentTrack.artist, currentTrack.title)) === sig)
      ) {
        const effectiveSynced = nextWordSynced || syncedLyrics;
        setRawSyncedLyrics(effectiveSynced);
        setLyricsLines(effectiveSynced ? parseLrc(effectiveSynced) : []);
        setPlainLyrics(plain || '');
        setLyricOffsetSec(nextOffset);
        setLyricsSource(`${source} (Encrypted Vault)`);
      }
    },
    [currentTrack, updateVault, vault]
  );

  const searchAndSaveLyricsForTrack = useCallback(
    async (
      track: TrackItem,
      customTitle?: string,
      customArtist?: string,
      langHint: 'auto' | 'en' | 'am' | 'om' = 'auto'
    ): Promise<LyricsSearchResult> => {
      const qTitle = (customTitle ?? track.title).trim();
      const qArtist = (customArtist ?? track.artist).trim();
      if (!qTitle) {
        return { found: false, syncedLyrics: '', plainLyrics: '', source: 'none' };
      }

      try {
        const res = await fetchWithTimeout(
          `/api/media/lyrics?title=${encodeURIComponent(qTitle)}&artist=${encodeURIComponent(qArtist)}&lang=${encodeURIComponent(langHint)}`,
          { timeoutMs: 9000 }
        );
        if (res.ok && isJsonResponse(res)) {
          const data = (await res.json()) as { syncedLyrics?: string; plainLyrics?: string; source?: string };
          const synced = data.syncedLyrics || '';
          const plain = data.plainLyrics || '';
          const src = data.source || 'LRCLIB';
          if (synced || plain) {
            saveTrackLyricsToVault(track, synced, plain, src);
            return { found: true, syncedLyrics: synced, plainLyrics: plain, source: src };
          }
        } else {
          // Direct HTTPS CORS fallback via LRCLIB when hosted on static Vercel without Express
          const cleanArtist = qArtist.toLowerCase() === 'local library' ? '' : qArtist;
          const query = cleanArtist ? `${cleanArtist} ${qTitle}` : qTitle;
          const lrcRes = await fetchWithTimeout(
            `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`,
            { timeoutMs: 8000 }
          );
          if (lrcRes.ok && isJsonResponse(lrcRes)) {
            const list = (await lrcRes.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string }>;
            const hit = Array.isArray(list) ? list.find((item) => item.syncedLyrics || item.plainLyrics) : undefined;
            if (hit) {
              const synced = hit.syncedLyrics || '';
              const plain = hit.plainLyrics || '';
              saveTrackLyricsToVault(track, synced, plain, 'LRCLIB Direct');
              return { found: true, syncedLyrics: synced, plainLyrics: plain, source: 'LRCLIB Direct' };
            }
          }
        }
      } catch {
        // timeout or offline
      }
      return { found: false, syncedLyrics: '', plainLyrics: '', source: 'none' };
    },
    [saveTrackLyricsToVault]
  );

  const fetchLyricsForTrack = useCallback(
    async (track: TrackItem) => {
      const sig = track.signature || getOfflineTrackSignature(track.artist, track.title);

      if (track.lrcLyrics) {
        setRawSyncedLyrics(track.lrcLyrics);
        setLyricsLines(parseLrc(track.lrcLyrics));
        setPlainLyrics('');
        setLyricOffsetSec(0);
        setLyricsSource('Track Embedded LRC');
        return;
      }

      // 1. Check Encrypted Vault savedLyricsVault / offlineLyricsMap FIRST (works 100% offline)
      const vaultHit =
        vault?.entertainment?.savedLyricsVault?.[sig] || vault?.entertainment?.offlineLyricsMap?.[sig];
      if (vaultHit && (vaultHit.wordSyncedLyrics || vaultHit.syncedLyrics || vaultHit.plainLyrics)) {
        const effectiveSynced = vaultHit.wordSyncedLyrics || vaultHit.syncedLyrics || '';
        setRawSyncedLyrics(effectiveSynced);
        setLyricsLines(effectiveSynced ? parseLrc(effectiveSynced) : []);
        setPlainLyrics(vaultHit.plainLyrics || '');
        setLyricOffsetSec(typeof vaultHit.timingOffsetSec === 'number' ? vaultHit.timingOffsetSec : 0);
        setLyricsSource(`${vaultHit.source || 'Vault'} (Offline Ready)`);
        return;
      }

      // 2. Check localStorage mirror safely
      const cached = safeStorageGet(`lyrics_sig_${sig}`) || safeStorageGet(`lyrics_${track.id}`);
      if (cached) {
        try {
          const c = JSON.parse(cached) as {
            syncedLyrics: string;
            plainLyrics: string;
            wordSyncedLyrics?: string;
            timingOffsetSec?: number;
            source: string;
          };
          const effectiveSynced = c.wordSyncedLyrics || c.syncedLyrics || '';
          if (effectiveSynced || c.plainLyrics) {
            setRawSyncedLyrics(effectiveSynced);
            setLyricsLines(effectiveSynced ? parseLrc(effectiveSynced) : []);
            setPlainLyrics(c.plainLyrics || '');
            setLyricOffsetSec(typeof c.timingOffsetSec === 'number' ? c.timingOffsetSec : 0);
            setLyricsSource(`${c.source || 'Cache'} (Offline Cache)`);
            return;
          }
        } catch {
          // ignore corrupted cache
        }
      }

      // 3. Respect Offline Status & Low-Data Field Mode
      if ((typeof navigator !== 'undefined' && navigator.onLine === false) || vault?.settings.performanceMode === 'low-data') {
        setRawSyncedLyrics('');
        setLyricsLines([]);
        setPlainLyrics('');
        setLyricOffsetSec(0);
        setLyricsSource('Offline / Low-Data Mode');
        return;
      }

      setLyricsLoading(true);
      setRawSyncedLyrics('');
      setLyricsLines([]);
      setPlainLyrics('');
      setLyricOffsetSec(0);
      setLyricsSource('Searching...');
      try {
        const result = await searchAndSaveLyricsForTrack(track);
        if (!result.found) {
          setRawSyncedLyrics('');
          setLyricsLines([]);
          setPlainLyrics('');
          setLyricsSource('No lyrics matched yet');
        }
      } finally {
        setLyricsLoading(false);
      }
    },
    [
      searchAndSaveLyricsForTrack,
      vault?.entertainment?.offlineLyricsMap,
      vault?.entertainment?.savedLyricsVault,
      vault?.settings.performanceMode,
    ]
  );

  const saveTrackArtwork = useCallback(
    (track: TrackItem, artworkUrlOrDataUrl: string) => {
      const cleanArt = (artworkUrlOrDataUrl || '').trim();
      if (!cleanArt) return;
      const sig = track.signature || getOfflineTrackSignature(track.artist, track.title);

      safeStorageSet(`art_sig_${sig}`, cleanArt);
      if (track.isLocal) {
        updateAudioArtworkInIDB(track.id, cleanArt).catch(() => {});
      }

      setLocalTracks((prev) =>
        prev.map((x) =>
          x.id === track.id || (x.signature || getOfflineTrackSignature(x.artist, x.title)) === sig
            ? { ...x, artwork: cleanArt }
            : x
        )
      );
      setOfflineTracksMeta((prev) =>
        prev.map((x) => (x.id === track.id || x.signature === sig ? { ...x, artwork: cleanArt } : x))
      );
      setQueue((prev) =>
        prev.map((x) =>
          x.id === track.id || (x.signature || getOfflineTrackSignature(x.artist, x.title)) === sig
            ? { ...x, artwork: cleanArt }
            : x
        )
      );

      if (vault) {
        updateVault((prev) => ({
          ...prev,
          entertainment: {
            ...(prev.entertainment || { offlineLyricsMap: {} }),
            trackArtworks: {
              ...(prev.entertainment?.trackArtworks || {}),
              [sig]: cleanArt,
            },
            offlineAudioTracks: (prev.entertainment?.offlineAudioTracks || []).map((m) =>
              m.id === track.id || m.signature === sig ? { ...m, artwork: cleanArt } : m
            ),
          },
        }));
      }

      const active = currentTrackRef.current;
      if (
        active &&
        (active.id === track.id ||
          (active.signature || getOfflineTrackSignature(active.artist, active.title)) === sig)
      ) {
        if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
          try {
            navigator.mediaSession.metadata = new MediaMetadata({
              title: active.title,
              artist: active.artist,
              album: active.source || 'Harun Music Studio',
              artwork: [{ src: cleanArt, sizes: '480x480', type: 'image/jpeg' }],
            });
          } catch {
            // ignore MediaSession error
          }
        }
      }
    },
    [updateVault, vault]
  );

  const refreshTrackArtwork = useCallback(
    async (
      track: TrackItem,
      customTitle?: string,
      customArtist?: string,
      langHint: 'auto' | 'en' | 'am' | 'om' = 'auto'
    ): Promise<string> => {
      if ((typeof navigator !== 'undefined' && navigator.onLine === false) || vault?.settings.performanceMode === 'low-data') {
        return '';
      }
      const title = (customTitle ?? track.title).trim();
      const artist = (customArtist ?? track.artist).trim();
      const sig = track.signature || getOfflineTrackSignature(artist, title);
      if (!title || artworkInFlightRef.current.has(sig)) return '';
      artworkInFlightRef.current.add(sig);
      try {
        const fetched = await autoFetchTrackThumbnail(title, artist, langHint);
        if (fetched) {
          saveTrackArtwork(track, fetched);
        }
        return fetched;
      } finally {
        artworkInFlightRef.current.delete(sig);
      }
    },
    [saveTrackArtwork, vault?.settings.performanceMode]
  );

  const persistOffset = useCallback(
    (nextOffset: number) => {
      const clamped = Math.round(Math.max(-10, Math.min(10, nextOffset)) * 100) / 100;
      setLyricOffsetSec(clamped);
      const tr = currentTrackRef.current;
      if (!tr || !vault) return;
      const sig = tr.signature || getOfflineTrackSignature(tr.artist, tr.title);
      const existing =
        vault.entertainment?.savedLyricsVault?.[sig] || vault.entertainment?.offlineLyricsMap?.[sig];
      if (existing) {
        saveTrackLyricsToVault(tr, existing.syncedLyrics, existing.plainLyrics, existing.source, {
          wordSyncedLyrics: existing.wordSyncedLyrics,
          timingOffsetSec: clamped,
        });
      } else if (rawSyncedLyrics || plainLyrics || tr.lrcLyrics) {
        saveTrackLyricsToVault(
          tr,
          rawSyncedLyrics || tr.lrcLyrics || '',
          plainLyrics || '',
          lyricsSource || 'Synced Offset',
          { timingOffsetSec: clamped }
        );
      }
    },
    [lyricsSource, plainLyrics, rawSyncedLyrics, saveTrackLyricsToVault, vault]
  );

  const adjustLyricOffset = useCallback(
    (deltaSec: number) => {
      SoundFX.click();
      persistOffset(lyricOffsetSec + deltaSec);
    },
    [lyricOffsetSec, persistOffset]
  );

  const resetLyricOffset = useCallback(() => {
    SoundFX.click();
    persistOffset(0);
  }, [persistOffset]);

  const aiAutoSyncLyrics = useCallback(
    async (track?: TrackItem): Promise<{ ok: boolean; message: string }> => {
      const tr = track || currentTrackRef.current;
      if (!tr) return { ok: false, message: 'No active track selected.' };
      const sig = tr.signature || getOfflineTrackSignature(tr.artist, tr.title);
      const stored = vault?.entertainment?.savedLyricsVault?.[sig] || vault?.entertainment?.offlineLyricsMap?.[sig];
      const baseSynced = stored?.syncedLyrics || rawSyncedLyrics || tr.lrcLyrics || '';
      const basePlain = stored?.plainLyrics || plainLyrics || '';
      const trackDur = duration || tr.duration || audioRef.current?.duration || 200;

      if (!baseSynced.trim() && !basePlain.trim()) {
        return { ok: false, message: 'Load or paste lyrics first before running AI timing calibration.' };
      }

      SoundFX.click();
      setAiSyncingLyrics(true);
      try {
        let aiGuidance: AILyricTimingGuidance | null = null;
        const canCallOnline =
          (typeof navigator === 'undefined' || navigator.onLine !== false) &&
          vault?.settings.performanceMode !== 'low-data';

        if (canCallOnline) {
          try {
            const res = await fetchWithTimeout('/api/ai/sync-lyrics', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                title: tr.title,
                artist: tr.artist,
                durationSec: trackDur,
                syncedLyrics: baseSynced,
                plainLyrics: basePlain,
              }),
              timeoutMs: 9000,
            });
            if (res.ok && isJsonResponse(res)) {
              aiGuidance = (await res.json()) as AILyricTimingGuidance;
            }
          } catch {
            // Fall back smoothly to local syllable & vocal cadence analyzer
          }
        }

        const calibrated = analyzeAndRealignLyricsTiming({
          syncedLyrics: baseSynced,
          plainLyrics: basePlain,
          durationSec: trackDur,
          aiGuidance,
        });

        if (!calibrated.wordSyncedLyrics) {
          return { ok: false, message: 'Could not calibrate timing for empty lyrics.' };
        }

        saveTrackLyricsToVault(
          tr,
          baseSynced || calibrated.wordSyncedLyrics,
          basePlain,
          'AI Vocal-Timing Sync',
          {
            wordSyncedLyrics: calibrated.wordSyncedLyrics,
            timingOffsetSec: calibrated.timingOffsetSec,
          }
        );
        SoundFX.chime();
        return { ok: true, message: calibrated.summary };
      } finally {
        setAiSyncingLyrics(false);
      }
    },
    [duration, plainLyrics, rawSyncedLyrics, saveTrackLyricsToVault, vault?.entertainment?.offlineLyricsMap, vault?.entertainment?.savedLyricsVault, vault?.settings.performanceMode]
  );

  const importOfflineFiles = useCallback(
    async (files: FileList | File[]): Promise<number> => {
      const arr = Array.from(files || []);
      if (arr.length === 0) return 0;

      const addedMetas: OfflineAudioTrackMeta[] = [];
      let count = 0;

      for (const file of arr) {
        if (!file.type.startsWith('audio/') && !/\.(mp3|m4a|wav|ogg|flac|aac|opus|wma|webm)$/i.test(file.name)) {
          continue;
        }
        const meta = parseOfflineTrackMeta(file.name);
        const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
        const folderParts = relPath.split('/').filter(Boolean);
        const folderName = folderParts.length > 1 ? folderParts[folderParts.length - 2] : 'Local Folder';
        const id = `local_${meta.signature}_${file.size}`;
        const dateAdded = new Date().toISOString();

        const ok = await saveAudioRecordToIDB({
          id,
          title: meta.title,
          artist: meta.artist,
          duration: 0,
          signature: meta.signature,
          folderName,
          dateAdded,
          sizeBytes: file.size,
          mimeType: file.type || 'audio/mpeg',
          blob: file,
        });
        if (ok) {
          count += 1;
          addedMetas.push({
            id,
            title: meta.title,
            artist: meta.artist,
            duration: 0,
            signature: meta.signature,
            folderName,
            dateAdded,
            sizeBytes: file.size,
            mimeType: file.type || 'audio/mpeg',
          });
        }
      }

      if (count > 0 && vault) {
        updateVault((prev) => {
          const prevMetas = prev.entertainment?.offlineAudioTracks || [];
          const map = new Map<string, OfflineAudioTrackMeta>();
          prevMetas.forEach((m) => map.set(m.id, m));
          addedMetas.forEach((m) => map.set(m.id, m));
          return {
            ...prev,
            entertainment: {
              ...(prev.entertainment || { offlineLyricsMap: {} }),
              offlineAudioTracks: Array.from(map.values()),
            },
          };
        });
      }

      await refreshOfflineLibrary();
      // Background auto-fetch cover thumbnails for newly imported songs
      if (
        addedMetas.length > 0 &&
        (typeof navigator === 'undefined' || navigator.onLine !== false) &&
        vault?.settings.performanceMode !== 'low-data'
      ) {
        (async () => {
          for (const meta of addedMetas.slice(0, 10)) {
            const existingArt =
              vault?.entertainment?.trackArtworks?.[meta.signature] || safeStorageGet(`art_sig_${meta.signature}`);
            if (existingArt) continue;
            await refreshTrackArtwork({
              id: meta.id,
              title: meta.title,
              artist: meta.artist,
              duration: meta.duration,
              artwork: '',
              streamUrl: '',
              source: 'Offline Vault',
              isLocal: true,
              signature: meta.signature,
            });
          }
        })().catch(() => {});
      }
      return count;
    },
    [refreshOfflineLibrary, refreshTrackArtwork, updateVault, vault]
  );

  const importSingleOfflineTrack = useCallback(
    async (
      file: File,
      opts?: {
        title?: string;
        artist?: string;
        folderName?: string;
        playlistId?: string;
      }
    ): Promise<TrackItem | null> => {
      if (!file) return null;
      const isSupported =
        file.type.startsWith('audio/') ||
        /\.(mp3|m4a|wav|ogg|flac|aac|opus|wma|webm|alac|aiff)$/i.test(file.name);
      if (!isSupported) return null;

      const parsed = parseOfflineTrackMeta(file.name);
      const finalTitle = sanitizePlainText((opts?.title || parsed.title).trim(), 140) || parsed.title;
      const finalArtist = sanitizePlainText((opts?.artist || parsed.artist).trim(), 100) || 'Local Library';
      const sig = getOfflineTrackSignature(finalArtist, finalTitle);
      const id = `local_${sig}_${file.size}`;
      const folderName = opts?.folderName || 'Single Track Vault';
      const dateAdded = new Date().toISOString();

      const ok = await saveAudioRecordToIDB({
        id,
        title: finalTitle,
        artist: finalArtist,
        duration: 0,
        signature: sig,
        folderName,
        dateAdded,
        sizeBytes: file.size,
        mimeType: file.type || 'audio/mpeg',
        blob: file,
      });
      if (!ok) return null;

      let blobUrl = blobUrlsRef.current.get(id);
      if (!blobUrl) {
        try {
          blobUrl = URL.createObjectURL(file);
          blobUrlsRef.current.set(id, blobUrl);
        } catch {
          blobUrl = '';
        }
      }
      if (!blobUrl) return null;

      const trackItem: TrackItem = {
        id,
        title: finalTitle,
        artist: finalArtist,
        duration: 0,
        artwork: '',
        streamUrl: blobUrl,
        source: `Offline (${folderName})`,
        isLocal: true,
        signature: sig,
      };

      const trackMeta: OfflineAudioTrackMeta = {
        id,
        title: finalTitle,
        artist: finalArtist,
        duration: 0,
        signature: sig,
        folderName,
        dateAdded,
        sizeBytes: file.size,
        mimeType: file.type || 'audio/mpeg',
      };

      if (vault) {
        updateVault((prev) => {
          const prevMetas = prev.entertainment?.offlineAudioTracks || [];
          const map = new Map<string, OfflineAudioTrackMeta>();
          prevMetas.forEach((m) => map.set(m.id, m));
          map.set(trackMeta.id, trackMeta);

          const nextPlaylists = opts?.playlistId
            ? prev.playlists.map((pl) =>
                pl.id === opts.playlistId && !pl.tracks.some((t) => t.id === trackItem.id)
                  ? { ...pl, tracks: [trackItem, ...pl.tracks] }
                  : pl
              )
            : prev.playlists;

          return {
            ...prev,
            playlists: nextPlaylists,
            entertainment: {
              ...(prev.entertainment || { offlineLyricsMap: {} }),
              offlineAudioTracks: Array.from(map.values()),
            },
          };
        });
      }

      await refreshOfflineLibrary();
      if (
        (typeof navigator === 'undefined' || navigator.onLine !== false) &&
        vault?.settings.performanceMode !== 'low-data'
      ) {
        refreshTrackArtwork(trackItem).catch(() => {});
      }
      return trackItem;
    },
    [refreshOfflineLibrary, refreshTrackArtwork, updateVault, vault]
  );

  const removeOfflineTrack = useCallback(
    async (trackId: string) => {
      SoundFX.click();
      const current = currentTrackRef.current;
      if (current && current.id === trackId && audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        setIsPlaying(false);
      }

      await deleteAudioRecordFromIDB(trackId);
      const url = blobUrlsRef.current.get(trackId);
      if (url) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
        blobUrlsRef.current.delete(trackId);
      }

      setQueue((prev) => prev.filter((t) => t.id !== trackId));
      if (vault) {
        updateVault((prev) => ({
          ...prev,
          entertainment: {
            ...(prev.entertainment || { offlineLyricsMap: {} }),
            offlineAudioTracks: (prev.entertainment?.offlineAudioTracks || []).filter((m) => m.id !== trackId),
          },
        }));
      }
      await refreshOfflineLibrary();
    },
    [refreshOfflineLibrary, updateVault, vault]
  );

  const bookmarkCurrentAudioMoment = useCallback(
    (note = ''): boolean => {
      const tr = currentTrackRef.current;
      if (!tr || !vault) return false;
      SoundFX.chime();
      const tsSec = Math.max(0, Math.floor(audioRef.current?.currentTime || 0));
      const sig = tr.signature || getOfflineTrackSignature(tr.artist, tr.title);
      const cleanNote = sanitizePlainText(note.trim() || `Highlight at ${Math.floor(tsSec / 60)}:${String(tsSec % 60).padStart(2, '0')}`, 200);
      updateVault((prev) => {
        const f6 = prev.featuresV6 || createDefaultFeaturesV6();
        return {
          ...prev,
          featuresV6: {
            ...f6,
            mediaBookmarks: [
              {
                id: `bmk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                mediaType: 'audio',
                mediaId: tr.id,
                signature: sig,
                title: tr.title,
                timestampSec: tsSec,
                note: cleanNote,
                createdAt: new Date().toISOString(),
              },
              ...(f6.mediaBookmarks || []),
            ],
          },
        };
      });
      return true;
    },
    [updateVault, vault]
  );

  const loadAndPlay = useCallback(
    (track: TrackItem) => {
      const audio = audioRef.current;
      if (!audio) return;
      requestAudioFocus('music');
      ensureAudioGraph();
      audio.src = track.streamUrl;
      audio.playbackRate = playbackRate;
      audio.volume = muted ? 0 : volume;
      audio.play().catch(() => {});
      fetchLyricsForTrack(track);

      const sig = track.signature || getOfflineTrackSignature(track.artist, track.title);
      const cachedArt =
        track.artwork || vault?.entertainment?.trackArtworks?.[sig] || safeStorageGet(`art_sig_${sig}`) || '';
      if (!cachedArt && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        refreshTrackArtwork(track).catch(() => {});
      }

      if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
        try {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: track.title,
            artist: track.artist,
            album: track.source || 'Harun Music Studio',
            artwork: cachedArt ? [{ src: cachedArt, sizes: '480x480', type: 'image/jpeg' }] : [],
          });
        } catch {
          // ignore MediaSession errors on unsupported platforms
        }
      }
    },
    [ensureAudioGraph, fetchLyricsForTrack, muted, playbackRate, refreshTrackArtwork, vault?.entertainment?.trackArtworks, volume]
  );

  const nextTrack = useCallback(() => {
    if (queue.length === 0) return;
    if (repeatMode === 'one') {
      const audio = audioRef.current;
      if (audio) {
        audio.currentTime = 0;
        audio.play().catch(() => {});
      }
      return;
    }
    let nextIdx = currentIndex + 1;
    if (shuffle && queue.length > 1) {
      nextIdx = Math.floor(Math.random() * queue.length);
    } else if (nextIdx >= queue.length) {
      if (repeatMode === 'all') nextIdx = 0;
      else {
        setIsPlaying(false);
        return;
      }
    }
    setCurrentIndex(nextIdx);
    loadAndPlay(queue[nextIdx]);
  }, [currentIndex, loadAndPlay, queue, repeatMode, shuffle]);

  const prevTrack = useCallback(() => {
    if (queue.length === 0) return;
    const audio = audioRef.current;
    if (audio && audio.currentTime > 4) {
      audio.currentTime = 0;
      return;
    }
    const prevIdx = currentIndex - 1 < 0 ? queue.length - 1 : currentIndex - 1;
    setCurrentIndex(prevIdx);
    loadAndPlay(queue[prevIdx]);
  }, [currentIndex, loadAndPlay, queue]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onEnded = () => {
      if (sleepTimerMin === 0) {
        setSleepTimerMin(null);
        setIsPlaying(false);
        return;
      }
      nextTrack();
    };
    audio.addEventListener('ended', onEnded);
    return () => audio.removeEventListener('ended', onEnded);
  }, [nextTrack, sleepTimerMin]);

  useEffect(() => {
    if (sleepTimerMin === null || sleepTimerMin <= 0) return;
    const t = setTimeout(() => {
      audioRef.current?.pause();
      setSleepTimerMin(null);
    }, sleepTimerMin * 60 * 1000);
    return () => clearTimeout(t);
  }, [sleepTimerMin]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', () => audioRef.current?.play().catch(() => {}));
      navigator.mediaSession.setActionHandler('pause', () => audioRef.current?.pause());
      navigator.mediaSession.setActionHandler('previoustrack', prevTrack);
      navigator.mediaSession.setActionHandler('nexttrack', nextTrack);
    } catch {
      // ignore unsupported handlers
    }
  }, [nextTrack, prevTrack]);

  const playTrack = useCallback(
    (track: TrackItem, replaceQueue?: TrackItem[]) => {
      SoundFX.click();
      if (replaceQueue && replaceQueue.length > 0) {
        const idx = replaceQueue.findIndex((t) => t.id === track.id);
        setQueue(replaceQueue);
        setCurrentIndex(idx >= 0 ? idx : 0);
      } else {
        const existingIdx = queue.findIndex((t) => t.id === track.id);
        if (existingIdx >= 0) {
          setCurrentIndex(existingIdx);
        } else {
          setQueue((prev) => [track, ...prev]);
          setCurrentIndex(0);
        }
      }
      loadAndPlay(track);
    },
    [loadAndPlay, queue]
  );

  const playNextInQueue = useCallback(
    (track: TrackItem) => {
      SoundFX.click();
      setQueue((prev) => {
        if (prev.length === 0) return [track];
        const copy = [...prev];
        copy.splice(currentIndex + 1, 0, track);
        return copy;
      });
    },
    [currentIndex]
  );

  const addToQueue = useCallback((track: TrackItem) => {
    SoundFX.click();
    setQueue((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]));
  }, []);

  const removeFromQueue = useCallback(
    (index: number) => {
      setQueue((prev) => prev.filter((_, i) => i !== index));
      if (index < currentIndex) setCurrentIndex((i) => Math.max(0, i - 1));
    },
    [currentIndex]
  );

  const moveQueueItem = useCallback(
    (from: number, to: number) => {
      setQueue((prev) => {
        if (to < 0 || to >= prev.length) return prev;
        const copy = [...prev];
        const [item] = copy.splice(from, 1);
        copy.splice(to, 0, item);
        return copy;
      });
      if (from === currentIndex) setCurrentIndex(to);
    },
    [currentIndex]
  );

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    SoundFX.click();
    ensureAudioGraph();
    if (audio.paused) {
      requestAudioFocus('music');
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [currentTrack, ensureAudioGraph]);

  const seekTo = useCallback((sec: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, Math.min(sec, audio.duration || sec));
    setCurrentTime(audio.currentTime);
  }, []);

  const skipBy = useCallback((deltaSec: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    SoundFX.click();
    audio.currentTime = Math.max(0, Math.min((audio.currentTime || 0) + deltaSec, audio.duration || 9999));
  }, []);

  const setVolume = useCallback(
    (v: number) => {
      setVolumeState(v);
      if (audioRef.current) audioRef.current.volume = muted ? 0 : v;
    },
    [muted]
  );

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      const next = !m;
      if (audioRef.current) audioRef.current.volume = next ? 0 : volume;
      return next;
    });
  }, [volume]);

  const setPlaybackRate = useCallback((r: number) => {
    setPlaybackRateState(r);
    if (audioRef.current) audioRef.current.playbackRate = r;
  }, []);

  const setEqBand = useCallback((index: number, db: number) => {
    setEqPresetName('Custom');
    setEqBands((prev) => {
      const copy = [...prev];
      copy[index] = db;
      return copy;
    });
    if (filtersRef.current[index]) {
      filtersRef.current[index].gain.value = db;
    }
  }, []);

  const applyEqPreset = useCallback((name: string) => {
    const vals = EQ_PRESETS[name] || EQ_PRESETS.Flat;
    setEqPresetName(name);
    setEqBands([...vals]);
    vals.forEach((db, idx) => {
      if (filtersRef.current[idx]) filtersRef.current[idx].gain.value = db;
    });
  }, []);

  const stampLyricLine = useCallback(
    (text: string) => {
      if (!currentTrack || !text.trim()) return;
      const t = audioRef.current?.currentTime || 0;
      const mm = String(Math.floor(t / 60)).padStart(2, '0');
      const ss = (t % 60).toFixed(2).padStart(5, '0');
      const newLine: LrcLine = { timeSec: t, text: text.trim() };
      const nextLines = [...lyricsLines, newLine].sort((a, b) => a.timeSec - b.timeSec);
      const lrcText = nextLines
        .map((l) => {
          const m = String(Math.floor(l.timeSec / 60)).padStart(2, '0');
          const s = (l.timeSec % 60).toFixed(2).padStart(5, '0');
          return `[${m}:${s}] ${l.text}`;
        })
        .join('\n');

      setLyricsLines(nextLines);
      saveTrackLyricsToVault(currentTrack, lrcText, '', `Synced Stamp [${mm}:${ss}]`);
      if (vault) {
        updateVault((prev) => ({ ...prev, mirror: { ...prev.mirror, xp: prev.mirror.xp + 2 } }));
      }
    },
    [currentTrack, lyricsLines, saveTrackLyricsToVault, updateVault, vault]
  );

  const saveCustomLyrics = useCallback(
    (rawLrc: string) => {
      if (!currentTrack) return;
      const parsed = parseLrc(rawLrc);
      setLyricsLines(parsed);
      if (parsed.length > 0) {
        setRawSyncedLyrics(rawLrc);
        setPlainLyrics('');
      } else {
        setRawSyncedLyrics('');
        setPlainLyrics(rawLrc);
      }
      saveTrackLyricsToVault(
        currentTrack,
        parsed.length > 0 ? rawLrc : '',
        parsed.length === 0 ? rawLrc : '',
        'Custom Saved'
      );
    },
    [currentTrack, saveTrackLyricsToVault]
  );

  return (
    <MusicContext.Provider
      value={{
        queue,
        currentIndex,
        currentTrack,
        isPlaying,
        currentTime,
        duration,
        volume,
        muted,
        playbackRate,
        shuffle,
        repeatMode,
        crossfade,
        sleepTimerMin,
        eqBands,
        eqPresetName,
        deckExpanded,
        setDeckExpanded,
        visualizerMode,
        setVisualizerMode,
        analyserNode: analyserRef.current,
        lyricsLines,
        timedLyrics,
        rawSyncedLyrics,
        plainLyrics,
        lyricsSource,
        lyricsLoading,
        lyricOffsetSec,
        adjustLyricOffset,
        resetLyricOffset,
        getRawAudioTime,
        localTracks,
        offlineTracksMeta,
        offlineStorageMb,
        offlineLoading,
        importOfflineFiles,
        importSingleOfflineTrack,
        removeOfflineTrack,
        refreshOfflineLibrary,
        bookmarkCurrentAudioMoment,
        playTrack,
        playNextInQueue,
        addToQueue,
        removeFromQueue,
        moveQueueItem,
        togglePlayPause,
        nextTrack,
        prevTrack,
        seekTo,
        skipBy,
        setVolume,
        toggleMute,
        setPlaybackRate,
        toggleShuffle: () => setShuffle((s) => !s),
        cycleRepeat: () => setRepeatMode((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off')),
        toggleCrossfade: () => setCrossfade((c) => !c),
        setSleepTimer: setSleepTimerMin,
        setEqBand,
        applyEqPreset,
        fetchLyricsForTrack,
        searchAndSaveLyricsForTrack,
        saveTrackLyricsToVault,
        stampLyricLine,
        saveCustomLyrics,
        saveTrackArtwork,
        refreshTrackArtwork,
        aiAutoSyncLyrics,
        aiSyncingLyrics,
      }}
    >
      {children}
    </MusicContext.Provider>
  );
};

export function useMusic(): MusicContextValue {
  const ctx = useContext(MusicContext);
  if (!ctx) throw new Error('useMusic must be used inside MusicProvider');
  return ctx;
}
