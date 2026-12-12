import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { OfflineAudioTrackMeta, OfflineLyricCacheEntry, TrackItem, VocalRegion } from '../types/vault';
import { useVault } from './VaultContext';
import { SoundFX } from '../utils/soundfx';
import { getOfflineTrackSignature, parseOfflineTrackMeta } from '../utils/offlineLyrics';
import { requestAudioFocus, subscribeAudioFocus } from '../utils/audioCoordinator';
import { fetchWithTimeout, isJsonResponse, safeStorageGet, safeStorageSet } from '../utils/safeWeb';
import {
  deleteAudioRecordFromIDB,
  getAllAudioRecordsFromIDB,
  getAudioRecordFromIDB,
  OfflineAudioListItem,
  saveAudioRecordDetailed,
  updateAudioArtworkInIDB,
  updateAudioCloudMetaInIDB,
  updateAudioDurationInIDB,
} from '../utils/offlineAudioDB';
import {
  AILyricTimingGuidance,
  analyzeAndRealignLyricsTiming,
  buildTimedLyricsTimeline,
  TimedLyricLine,
} from '../utils/lyricsEngine';
import {
  scanOfflineAudioForVocalRegions,
  snapTimestampToVocalRegion,
  VocalSensitivity,
} from '../utils/vocalDetector';
import { AudioMixMode, AudioSeparatorEngine, createAudioSeparatorEngine } from '../utils/audioSeparator';
import { autoFetchTrackThumbnail } from '../utils/musicArtwork';
import { createDefaultFeaturesV6 } from '../data/seedData';
import { safeJsonParse, sanitizeMediaUrl, sanitizePlainText } from '../utils/sanitize';
import {
  AudioCandidate,
  buildEdgeRelayUrl,
  prefetchNextAudioTrack,
  resolveTrackAudioCandidates,
  StreamStatusInfo,
} from '../utils/streamingEngine';
import {
  canAutoCloudUpload,
  DEFAULT_CLOUDINARY_FOLDER,
  resolveCloudConnectorConfig,
  uploadToCloudinary,
} from '../utils/cloudStorage';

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
  vocalAnalyserNode: AnalyserNode | null;
  audioSampleRate: number;
  mixMode: AudioMixMode;
  setMixMode: (mode: AudioMixMode) => void;
  isolationStrength: number;
  setIsolationStrength: (pct: number) => void;
  separatorCorsBlocked: boolean;
  vocalSensitivity: VocalSensitivity;
  setVocalSensitivity: (s: VocalSensitivity) => void;
  vocalRegions: VocalRegion[];
  vocalScanStatus: 'idle' | 'scanning' | 'ready' | 'unavailable';
  rescanTrackVocals: (
    track?: TrackItem,
    sensitivityOverride?: VocalSensitivity
  ) => Promise<{ ok: boolean; message: string; regions: VocalRegion[]; snapTimeSec?: number }>;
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
    options?: {
      wordSyncedLyrics?: string;
      timingOffsetSec?: number;
      vocalRegions?: VocalRegion[];
      vocalSensitivity?: VocalSensitivity;
    }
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
  streamStatus: StreamStatusInfo;
  switchAudioMirror: () => Promise<void>;
}

const MusicContext = createContext<MusicContextValue | null>(null);

export const MusicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { updateVault, vault, incrementUpload, decrementUpload } = useVault();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const vocalAnalyserRef = useRef<AnalyserNode | null>(null);
  const separatorRef = useRef<AudioSeparatorEngine | null>(null);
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

  const [mixMode, setMixModeState] = useState<AudioMixMode>(() => {
    const saved = safeStorageGet('harun_audio_mix_mode');
    return saved === 'vocal' || saved === 'instrumental' || saved === 'full' ? saved : 'full';
  });
  const [isolationStrength, setIsolationStrengthState] = useState<number>(() => {
    const saved = Number(safeStorageGet('harun_isolation_strength'));
    return Number.isFinite(saved) && saved >= 0 && saved <= 100 ? saved : 85;
  });
  const [separatorCorsBlocked, setSeparatorCorsBlocked] = useState(false);
  const mixModeRef = useRef<AudioMixMode>(mixMode);
  mixModeRef.current = mixMode;
  const isolationStrengthRef = useRef<number>(isolationStrength);
  isolationStrengthRef.current = isolationStrength;
  const corsZeroStreakRef = useRef(0);
  const corsProbeBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  const [lyricsLines, setLyricsLines] = useState<LrcLine[]>([]);
  const [rawSyncedLyrics, setRawSyncedLyrics] = useState('');
  const [plainLyrics, setPlainLyrics] = useState('');
  const [lyricsSource, setLyricsSource] = useState('');
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [aiSyncingLyrics, setAiSyncingLyrics] = useState(false);
  const [lyricOffsetSec, setLyricOffsetSec] = useState(0);
  const [vocalSensitivity, setVocalSensitivityState] = useState<VocalSensitivity>(() => {
    const saved = safeStorageGet('harun_vocal_sensitivity');
    return saved === 'low' || saved === 'high' || saved === 'auto' ? saved : 'auto';
  });
  const [vocalRegions, setVocalRegions] = useState<VocalRegion[]>([]);
  const [vocalScanStatus, setVocalScanStatus] = useState<'idle' | 'scanning' | 'ready' | 'unavailable'>('idle');

  const [localTracks, setLocalTracks] = useState<TrackItem[]>([]);
  const [offlineTracksMeta, setOfflineTracksMeta] = useState<OfflineAudioListItem[]>([]);
  const [offlineStorageMb, setOfflineStorageMb] = useState(0);
  const [offlineLoading, setOfflineLoading] = useState(false);
  const blobUrlsRef = useRef<Map<string, string>>(new Map());
  const artworkInFlightRef = useRef<Set<string>>(new Set());
  const vocalScanInFlightRef = useRef<Set<string>>(new Set());

  const currentTrack = useMemo(() => queue[currentIndex] || null, [queue, currentIndex]);
  const currentTrackRef = useRef<TrackItem | null>(null);

  useEffect(() => {
    currentTrackRef.current = currentTrack;
    corsZeroStreakRef.current = 0;
    setSeparatorCorsBlocked(false);
  }, [currentTrack]);

  const setMixMode = useCallback((mode: AudioMixMode) => {
    setMixModeState(mode);
    mixModeRef.current = mode;
    safeStorageSet('harun_audio_mix_mode', mode);
    separatorRef.current?.setModeAndStrength(mode, isolationStrengthRef.current);
  }, []);

  const setIsolationStrength = useCallback((pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    setIsolationStrengthState(clamped);
    isolationStrengthRef.current = clamped;
    safeStorageSet('harun_isolation_strength', String(clamped));
    separatorRef.current?.setModeAndStrength(mixModeRef.current, clamped);
  }, []);

  const setVocalSensitivity = useCallback((s: VocalSensitivity) => {
    setVocalSensitivityState(s);
    safeStorageSet('harun_vocal_sensitivity', s);
  }, []);

  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const usingFallbackAudioRef = useRef(false);
  const streamCandidatesRef = useRef<AudioCandidate[]>([]);
  const streamCandidateIdxRef = useRef(0);
  const playSeqRef = useRef(0);
  const prefetchedForTrackIdRef = useRef('');
  const pendingResumeTimeRef = useRef<number | null>(null);
  const isPlayingRef = useRef(false);
  const watchdogRef = useRef<{ lastTime: number; lastAdvanceAt: number }>({
    lastTime: 0,
    lastAdvanceAt: Date.now(),
  });
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatModeRef = useRef<'off' | 'all' | 'one'>('off');
  const queueRef = useRef<TrackItem[]>([]);
  const currentIndexRef = useRef(0);
  const sleepTimerMinRef = useRef<number | null>(null);
  const mutedRef = useRef(false);
  const volumeRef = useRef(0.85);
  const playbackRateRef = useRef(1);

  const [streamStatus, setStreamStatus] = useState<StreamStatusInfo>({
    tier: 1,
    tierLabel: 'Tier 1: Ready',
    latencyMs: 0,
    corsMode: 'cors',
  });

  const timedLyrics = useMemo(() => {
    const dur = duration || currentTrack?.duration || 180;
    return buildTimedLyricsTimeline(rawSyncedLyrics, plainLyrics, dur, vocalRegions);
  }, [currentTrack?.duration, duration, plainLyrics, rawSyncedLyrics, vocalRegions]);

  const getActiveAudioEl = useCallback((): HTMLAudioElement | null => {
    return usingFallbackAudioRef.current ? fallbackAudioRef.current : audioRef.current;
  }, []);

  const getRawAudioTime = useCallback(() => {
    return getActiveAudioEl()?.currentTime || 0;
  }, [getActiveAudioEl]);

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

      const vaultMetaMap = new Map<string, OfflineAudioTrackMeta>();
      for (const m of vault?.entertainment?.offlineAudioTracks || []) {
        vaultMetaMap.set(m.id, m);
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

        const vaultMeta = vaultMetaMap.get(rec.id);
        const cloudUrl = rec.cloudUrl || vaultMeta?.cloudUrl || '';
        const cloudBytes = rec.cloudBytes ?? vaultMeta?.cloudBytes;
        const cloudPublicId = rec.cloudPublicId || vaultMeta?.cloudPublicId || '';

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
          ...(cloudUrl ? { cloudUrl, cloudBytes } : {}),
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
          ...(cloudUrl ? { cloudUrl, cloudBytes, cloudPublicId } : {}),
        });
      }

      // Cross-device cloud tracks synced from encrypted vault when not yet cached in this device's IDB
      for (const meta of vault?.entertainment?.offlineAudioTracks || []) {
        if (activeIds.has(meta.id) || !meta.cloudUrl) continue;
        const safeUrl = sanitizeMediaUrl(meta.cloudUrl);
        if (!safeUrl) continue;
        const cachedArt =
          meta.artwork ||
          vault?.entertainment?.trackArtworks?.[meta.signature] ||
          safeStorageGet(`art_sig_${meta.signature}`) ||
          '';

        tracks.push({
          id: meta.id,
          title: meta.title,
          artist: meta.artist,
          duration: meta.duration || 0,
          artwork: cachedArt,
          streamUrl: safeUrl,
          source: 'Cloud Vault (Cloudinary 25 GB)',
          isLocal: false,
          signature: meta.signature,
          cloudUrl: safeUrl,
          cloudBytes: meta.cloudBytes ?? meta.sizeBytes,
        });
        metas.push({
          id: meta.id,
          title: meta.title,
          artist: meta.artist,
          duration: meta.duration || 0,
          signature: meta.signature,
          folderName: meta.folderName || 'Cloud Vault',
          dateAdded: meta.dateAdded,
          sizeBytes: Number(meta.cloudBytes || meta.sizeBytes || 0),
          mimeType: meta.mimeType || 'audio/mpeg',
          artwork: cachedArt,
          cloudUrl: safeUrl,
          cloudBytes: meta.cloudBytes ?? meta.sizeBytes,
          cloudPublicId: meta.cloudPublicId || '',
        });
      }

      setLocalTracks(tracks);
      setOfflineTracksMeta(metas);
    } catch {
      // ignore IDB read failure
    } finally {
      setOfflineLoading(false);
    }
  }, [vault?.entertainment?.offlineAudioTracks, vault?.entertainment?.trackArtworks]);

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

  useEffect(() => {
    repeatModeRef.current = repeatMode;
  }, [repeatMode]);

  useEffect(() => {
    queueRef.current = queue;
    currentIndexRef.current = currentIndex;
  }, [currentIndex, queue]);

  useEffect(() => {
    sleepTimerMinRef.current = sleepTimerMin;
  }, [sleepTimerMin]);

  useEffect(() => {
    mutedRef.current = muted;
    volumeRef.current = volume;
    playbackRateRef.current = playbackRate;
  }, [muted, playbackRate, volume]);

  const activateCandidateOnAudio = useCallback(
    (
      candidate: AudioCandidate,
      resumeAtSec: number,
      useSyntheticFallbackEl: boolean,
      noticeText?: string
    ) => {
      const primaryEl = audioRef.current;
      const fallbackEl = fallbackAudioRef.current;
      if (!primaryEl || !fallbackEl) return;

      usingFallbackAudioRef.current = useSyntheticFallbackEl;
      const targetEl = useSyntheticFallbackEl ? fallbackEl : primaryEl;
      const otherEl = useSyntheticFallbackEl ? primaryEl : fallbackEl;

      try {
        otherEl.pause();
        otherEl.removeAttribute('src');
        otherEl.load();
      } catch {
        // ignore cleanup
      }

      if (useSyntheticFallbackEl) {
        targetEl.removeAttribute('crossorigin');
        setSeparatorCorsBlocked(true);
      } else if (candidate.preferCors || candidate.url.startsWith('blob:') || candidate.url.startsWith('/api/')) {
        targetEl.crossOrigin = 'anonymous';
        setSeparatorCorsBlocked(false);
      } else {
        targetEl.removeAttribute('crossorigin');
      }

      pendingResumeTimeRef.current = resumeAtSec > 0.3 ? resumeAtSec : null;
      watchdogRef.current = { lastTime: resumeAtSec, lastAdvanceAt: Date.now() };
      corsZeroStreakRef.current = 0;

      targetEl.src = candidate.url;
      targetEl.playbackRate = playbackRateRef.current;
      targetEl.volume = mutedRef.current ? 0 : volumeRef.current;
      targetEl.load();
      targetEl.play().catch(() => {});

      setStreamStatus({
        tier: candidate.tier,
        tierLabel: candidate.tierLabel,
        latencyMs: candidate.latencyMs,
        corsMode: useSyntheticFallbackEl ? 'synthetic' : candidate.tier === 4 ? 'relay' : 'cors',
        mirrorHost: candidate.mirrorHost,
        ...(noticeText ? { notice: noticeText } : {}),
      });
      if (noticeText) {
        if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = setTimeout(() => {
          setStreamStatus((prev) => ({ ...prev, notice: undefined }));
        }, 4500);
      }
    },
    []
  );

  const rotateAudioMirror = useCallback(
    (reasonNotice = 'Switched to faster mirror') => {
      const candidates = streamCandidatesRef.current;
      const activeEl = usingFallbackAudioRef.current ? fallbackAudioRef.current : audioRef.current;
      const resumeAt = activeEl?.currentTime || 0;
      const tr = currentTrackRef.current;
      if (!tr) return;

      const nextIdx = streamCandidateIdxRef.current + 1;
      if (nextIdx < candidates.length) {
        streamCandidateIdxRef.current = nextIdx;
        activateCandidateOnAudio(candidates[nextIdx], resumeAt, false, reasonNotice);
        return;
      }

      // If all CORS/relay candidates exhausted, fall back cleanly to non-CORS playback element so audio never silences
      if (!usingFallbackAudioRef.current && candidates.length > 0 && !tr.isLocal) {
        const directCand = candidates.find((c) => !c.url.startsWith('/api/stream')) || candidates[0];
        activateCandidateOnAudio(
          {
            ...directCand,
            tier: 5,
            tierLabel: 'Tier 5: Clean Audio Fallback',
            preferCors: false,
          },
          resumeAt,
          true,
          'Switched to clean stream mode'
        );
        return;
      }

      // Final emergency relay attempt if not already tried
      if (tr.streamUrl && !tr.streamUrl.startsWith('blob:') && !activeEl?.src.includes('/api/stream')) {
        const relayUrl = buildEdgeRelayUrl(tr.streamUrl);
        if (relayUrl) {
          activateCandidateOnAudio(
            {
              url: relayUrl,
              tier: 4,
              tierLabel: 'Tier 4: Edge CORS Relay',
              latencyMs: 280,
              preferCors: true,
              mirrorHost: 'edge-relay',
            },
            resumeAt,
            false,
            reasonNotice
          );
          return;
        }
      }

      isPlayingRef.current = false;
      setIsPlaying(false);
    },
    [activateCandidateOnAudio]
  );

  // Initialize dual coordinated <audio> elements (CORS/WebAudio primary + clean non-CORS fallback)
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.crossOrigin = 'anonymous';
    audioRef.current = audio;

    const fallbackAudio = new Audio();
    fallbackAudio.preload = 'auto';
    fallbackAudioRef.current = fallbackAudio;

    let lastMediaPosSync = 0;

    const handleTimeUpdate = (el: HTMLAudioElement, isFallback: boolean) => {
      if (usingFallbackAudioRef.current !== isFallback) return;
      const cur = el.currentTime || 0;
      setCurrentTime(cur);
      if (Math.abs(cur - watchdogRef.current.lastTime) > 0.05) {
        watchdogRef.current.lastTime = cur;
        watchdogRef.current.lastAdvanceAt = Date.now();
      }

      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      const tr = currentTrackRef.current;

      // Update MediaSession timeline position (~1s throttle)
      const now = Date.now();
      if (
        'mediaSession' in navigator &&
        typeof navigator.mediaSession.setPositionState === 'function' &&
        dur > 0 &&
        now - lastMediaPosSync > 1000
      ) {
        lastMediaPosSync = now;
        try {
          navigator.mediaSession.setPositionState({
            duration: dur,
            playbackRate: el.playbackRate || 1,
            position: Math.min(dur, cur),
          });
        } catch {
          // ignore unsupported platforms
        }
      }

      // 15-second pre-fetch next track cleanly before current ends
      if (tr && dur > 20 && dur - cur <= 15 && prefetchedForTrackIdRef.current !== tr.id) {
        prefetchedForTrackIdRef.current = tr.id;
        const q = queueRef.current;
        if (q.length > 1) {
          const nextIdx = (currentIndexRef.current + 1) % q.length;
          if (nextIdx !== currentIndexRef.current || repeatModeRef.current === 'all') {
            prefetchNextAudioTrack(q[nextIdx]).catch(() => {});
          }
        }
      }

      // Probe WebAudio AnalyserNode for CORS zero-tainting on primary element
      if (!isFallback) {
        const va = vocalAnalyserRef.current;
        if (va && !el.paused && tr && !tr.isLocal && !tr.streamUrl.startsWith('blob:')) {
          if (!corsProbeBufRef.current || corsProbeBufRef.current.length !== va.frequencyBinCount) {
            corsProbeBufRef.current = new Uint8Array(new ArrayBuffer(va.frequencyBinCount));
          }
          va.getByteFrequencyData(corsProbeBufRef.current);
          let peak = 0;
          for (let i = 0; i < corsProbeBufRef.current.length; i += 8) {
            if (corsProbeBufRef.current[i] > peak) {
              peak = corsProbeBufRef.current[i];
              break;
            }
          }
          if (peak === 0) {
            corsZeroStreakRef.current += 1;
            if (corsZeroStreakRef.current >= 4) {
              setSeparatorCorsBlocked(true);
              // If primary stream was direct external and tainted WebAudio, upgrade through Edge Relay preserving timestamp
              const currentSrc = el.src || '';
              if (
                corsZeroStreakRef.current === 4 &&
                currentSrc.startsWith('http') &&
                !currentSrc.includes('/api/stream') &&
                !currentSrc.includes('/api/media/')
              ) {
                const relayUrl = buildEdgeRelayUrl(currentSrc);
                if (relayUrl) {
                  activateCandidateOnAudio(
                    {
                      url: relayUrl,
                      tier: 4,
                      tierLabel: 'Tier 4: Edge CORS Relay',
                      latencyMs: 240,
                      preferCors: true,
                      mirrorHost: 'edge-relay',
                    },
                    cur,
                    false,
                    'Enabled EQ & Vocal Relay'
                  );
                }
              }
            }
          } else {
            corsZeroStreakRef.current = 0;
            setSeparatorCorsBlocked(false);
          }
        }
      }
    };

    const handleLoadedMeta = (el: HTMLAudioElement, isFallback: boolean) => {
      if (usingFallbackAudioRef.current !== isFallback) return;
      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      setDuration(dur);
      if (pendingResumeTimeRef.current !== null && pendingResumeTimeRef.current > 0.3) {
        const targetPos = Math.min(dur > 1 ? dur - 0.5 : pendingResumeTimeRef.current, pendingResumeTimeRef.current);
        pendingResumeTimeRef.current = null;
        try {
          el.currentTime = Math.max(0, targetPos);
        } catch {
          // ignore seek before ready
        }
      }
      const tr = currentTrackRef.current;
      if (tr?.isLocal && dur > 0 && (!tr.duration || Math.abs(tr.duration - dur) > 2)) {
        updateAudioDurationInIDB(tr.id, dur).catch(() => {});
        setLocalTracks((prev) => prev.map((x) => (x.id === tr.id ? { ...x, duration: Math.round(dur) } : x)));
      }
    };

    const handlePlay = (isFallback: boolean) => {
      if (usingFallbackAudioRef.current !== isFallback) return;
      requestAudioFocus('music');
      isPlayingRef.current = true;
      setIsPlaying(true);
      watchdogRef.current.lastAdvanceAt = Date.now();
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
    };

    const handlePause = (isFallback: boolean) => {
      if (usingFallbackAudioRef.current !== isFallback) return;
      isPlayingRef.current = false;
      setIsPlaying(false);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'paused';
      }
    };

    const handleStallOrError = (el: HTMLAudioElement, isFallback: boolean) => {
      if (usingFallbackAudioRef.current !== isFallback) return;
      if (!el.getAttribute('src')) return;
      rotateAudioMirror('Switched to faster mirror');
    };

    const bind = (el: HTMLAudioElement, isFallback: boolean) => {
      const onT = () => handleTimeUpdate(el, isFallback);
      const onM = () => handleLoadedMeta(el, isFallback);
      const onP = () => handlePlay(isFallback);
      const onPa = () => handlePause(isFallback);
      const onEr = () => handleStallOrError(el, isFallback);
      el.addEventListener('timeupdate', onT);
      el.addEventListener('loadedmetadata', onM);
      el.addEventListener('durationchange', onM);
      el.addEventListener('play', onP);
      el.addEventListener('pause', onPa);
      el.addEventListener('error', onEr);
      return () => {
        el.removeEventListener('timeupdate', onT);
        el.removeEventListener('loadedmetadata', onM);
        el.removeEventListener('durationchange', onM);
        el.removeEventListener('play', onP);
        el.removeEventListener('pause', onPa);
        el.removeEventListener('error', onEr);
      };
    };

    const unbindPrimary = bind(audio, false);
    const unbindFallback = bind(fallbackAudio, true);

    // 6-second anti-freeze playback watchdog
    const watchdogInterval = setInterval(() => {
      if (!isPlayingRef.current) return;
      const activeEl = usingFallbackAudioRef.current ? fallbackAudioRef.current : audioRef.current;
      if (!activeEl || activeEl.paused || activeEl.ended || !activeEl.getAttribute('src')) return;
      const elapsed = Date.now() - watchdogRef.current.lastAdvanceAt;
      if (elapsed >= 6000 && activeEl.readyState < 3) {
        watchdogRef.current.lastAdvanceAt = Date.now();
        rotateAudioMirror('Switched to faster mirror');
      }
    }, 1500);

    const unsubscribeFocus = subscribeAudioFocus('music', () => {
      if (!audio.paused) audio.pause();
      if (!fallbackAudio.paused) fallbackAudio.pause();
    });

    return () => {
      clearInterval(watchdogInterval);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      unsubscribeFocus();
      audio.pause();
      fallbackAudio.pause();
      unbindPrimary();
      unbindFallback();
      separatorRef.current?.dispose();
      separatorRef.current = null;
    };
  }, [activateCandidateOnAudio, rotateAudioMirror]);

  // Connect Web Audio 10-Band EQ + Pre-Separator Vocal Analyser + Real-Time Separator safely (never breaks playback on CORS)
  const ensureAudioGraph = useCallback(() => {
    const audio = audioRef.current;
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    if (!audio || sourceConnectedRef.current) return;
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = audioCtxRef.current || new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});

      const src = ctx.createMediaElementSource(audio);
      const vocalAnalyser = ctx.createAnalyser();
      vocalAnalyser.fftSize = 2048;
      vocalAnalyser.smoothingTimeConstant = 0.72;
      vocalAnalyserRef.current = vocalAnalyser;

      const separator = createAudioSeparatorEngine(ctx);
      separator.setModeAndStrength(mixModeRef.current, isolationStrengthRef.current);
      separatorRef.current = separator;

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
      // Route pre-separator signal through vocalAnalyser so VAD always reads original 300-3400Hz vocals even in Instrumental Only mode
      prev.connect(vocalAnalyser);
      vocalAnalyser.connect(separator.input);
      separator.output.connect(analyser);
      analyser.connect(ctx.destination);
      sourceConnectedRef.current = true;
    } catch {
      // Graceful fallback: native HTML5 audio plays without Web Audio interception
      const tr = currentTrackRef.current;
      if (tr && !tr.isLocal) {
        setSeparatorCorsBlocked(true);
      }
    }
  }, [eqBands]);

  const saveTrackLyricsToVault = useCallback(
    (
      track: TrackItem,
      syncedLyrics: string,
      plain: string,
      source = 'Saved Offline',
      options?: {
        wordSyncedLyrics?: string;
        timingOffsetSec?: number;
        vocalRegions?: VocalRegion[];
        vocalSensitivity?: VocalSensitivity;
      }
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
      const nextRegions =
        options?.vocalRegions !== undefined ? options.vocalRegions : existing?.vocalRegions;
      const nextSensitivity =
        options?.vocalSensitivity !== undefined ? options.vocalSensitivity : existing?.vocalSensitivity;

      const entry: OfflineLyricCacheEntry = {
        signature: sig,
        title: track.title,
        artist: track.artist,
        syncedLyrics,
        plainLyrics: plain,
        ...(nextWordSynced ? { wordSyncedLyrics: nextWordSynced } : {}),
        ...(nextRegions && nextRegions.length > 0 ? { vocalRegions: nextRegions } : {}),
        ...(nextSensitivity ? { vocalSensitivity: nextSensitivity } : {}),
        timingOffsetSec: nextOffset,
        source,
        updatedAt: new Date().toISOString(),
      };

      const cachePayload = JSON.stringify({
        syncedLyrics,
        plainLyrics: plain,
        wordSyncedLyrics: nextWordSynced,
        vocalRegions: nextRegions,
        vocalSensitivity: nextSensitivity,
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

      const active = currentTrackRef.current;
      if (
        active &&
        (active.id === track.id ||
          (active.signature || getOfflineTrackSignature(active.artist, active.title)) === sig)
      ) {
        const effectiveSynced = nextWordSynced || syncedLyrics;
        setRawSyncedLyrics(effectiveSynced);
        setLyricsLines(effectiveSynced ? parseLrc(effectiveSynced) : []);
        setPlainLyrics(plain || '');
        setLyricOffsetSec(nextOffset);
        if (nextRegions && nextRegions.length > 0) {
          setVocalRegions(nextRegions);
          setVocalScanStatus('ready');
        }
        if (syncedLyrics || plain || nextWordSynced) {
          setLyricsSource(`${source} (Encrypted Vault)`);
        }
      }
    },
    [updateVault, vault]
  );

  const scanOfflineTrackVocalsBg = useCallback(
    async (track: TrackItem, sensitivityOverride?: VocalSensitivity): Promise<VocalRegion[]> => {
      if (!track.isLocal) return [];
      const sig = track.signature || getOfflineTrackSignature(track.artist, track.title);
      if (vocalScanInFlightRef.current.has(sig)) return [];
      vocalScanInFlightRef.current.add(sig);

      const isActiveTrack = () => {
        const active = currentTrackRef.current;
        return Boolean(
          active &&
            (active.id === track.id ||
              (active.signature || getOfflineTrackSignature(active.artist, active.title)) === sig)
        );
      };

      if (isActiveTrack()) setVocalScanStatus('scanning');

      try {
        const rec = await getAudioRecordFromIDB(track.id);
        if (!rec?.blob) {
          if (isActiveTrack()) setVocalScanStatus('unavailable');
          return [];
        }
        const sens = sensitivityOverride || vocalSensitivity;
        const scanRes = await scanOfflineAudioForVocalRegions(rec.blob, sens);
        if (scanRes.vocalRegions.length === 0) {
          if (isActiveTrack()) setVocalScanStatus('unavailable');
          return [];
        }

        const existing =
          vault?.entertainment?.savedLyricsVault?.[sig] || vault?.entertainment?.offlineLyricsMap?.[sig];
        saveTrackLyricsToVault(
          track,
          existing?.syncedLyrics || '',
          existing?.plainLyrics || '',
          existing?.source || 'Vocal Envelope Cache',
          {
            wordSyncedLyrics: existing?.wordSyncedLyrics,
            timingOffsetSec: existing?.timingOffsetSec,
            vocalRegions: scanRes.vocalRegions,
            vocalSensitivity: sens,
          }
        );

        if (isActiveTrack()) {
          setVocalRegions(scanRes.vocalRegions);
          setVocalScanStatus('ready');
        }
        return scanRes.vocalRegions;
      } catch {
        if (isActiveTrack()) setVocalScanStatus('unavailable');
        return [];
      } finally {
        vocalScanInFlightRef.current.delete(sig);
      }
    },
    [saveTrackLyricsToVault, vault?.entertainment?.offlineLyricsMap, vault?.entertainment?.savedLyricsVault, vocalSensitivity]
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

      const vaultHit =
        vault?.entertainment?.savedLyricsVault?.[sig] || vault?.entertainment?.offlineLyricsMap?.[sig];
      let cachedRegions: VocalRegion[] =
        vaultHit?.vocalRegions && vaultHit.vocalRegions.length > 0 ? vaultHit.vocalRegions : [];

      if (cachedRegions.length === 0) {
        const rawCache = safeStorageGet(`lyrics_sig_${sig}`) || safeStorageGet(`lyrics_${track.id}`);
        if (rawCache) {
          try {
            const parsedCache = safeJsonParse<{ vocalRegions?: VocalRegion[] }>(rawCache);
            if (Array.isArray(parsedCache.vocalRegions) && parsedCache.vocalRegions.length > 0) {
              cachedRegions = parsedCache.vocalRegions;
            }
          } catch {
            // ignore
          }
        }
      }

      setVocalRegions(cachedRegions);
      setVocalScanStatus(cachedRegions.length > 0 ? 'ready' : track.isLocal ? 'idle' : 'unavailable');
      if (track.isLocal && cachedRegions.length === 0) {
        scanOfflineTrackVocalsBg(track).catch(() => {});
      }

      if (track.lrcLyrics) {
        setRawSyncedLyrics(track.lrcLyrics);
        setLyricsLines(parseLrc(track.lrcLyrics));
        setPlainLyrics('');
        setLyricOffsetSec(0);
        setLyricsSource('Track Embedded LRC');
        return;
      }

      // 1. Check Encrypted Vault savedLyricsVault / offlineLyricsMap FIRST (works 100% offline)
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
          const c = safeJsonParse<{
            syncedLyrics: string;
            plainLyrics: string;
            wordSyncedLyrics?: string;
            timingOffsetSec?: number;
            source: string;
          }>(cached);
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
      scanOfflineTrackVocalsBg,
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
          vocalRegions: existing.vocalRegions,
          vocalSensitivity: existing.vocalSensitivity,
        });
      } else if (rawSyncedLyrics || plainLyrics || tr.lrcLyrics) {
        saveTrackLyricsToVault(
          tr,
          rawSyncedLyrics || tr.lrcLyrics || '',
          plainLyrics || '',
          lyricsSource || 'Synced Offset',
          { timingOffsetSec: clamped, vocalRegions }
        );
      }
    },
    [lyricsSource, plainLyrics, rawSyncedLyrics, saveTrackLyricsToVault, vault, vocalRegions]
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
        let activeRegions = stored?.vocalRegions || vocalRegions;
        if (tr.isLocal && (!activeRegions || activeRegions.length === 0)) {
          const scanned = await scanOfflineTrackVocalsBg(tr);
          if (scanned.length > 0) activeRegions = scanned;
        }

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
          vocalRegions: activeRegions,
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
            vocalRegions: activeRegions,
            vocalSensitivity,
          }
        );
        SoundFX.chime();
        return { ok: true, message: calibrated.summary };
      } finally {
        setAiSyncingLyrics(false);
      }
    },
    [
      duration,
      plainLyrics,
      rawSyncedLyrics,
      saveTrackLyricsToVault,
      scanOfflineTrackVocalsBg,
      vault?.entertainment?.offlineLyricsMap,
      vault?.entertainment?.savedLyricsVault,
      vault?.settings.performanceMode,
      vocalRegions,
      vocalSensitivity,
    ]
  );

  const rescanTrackVocals = useCallback(
    async (
      track?: TrackItem,
      sensitivityOverride?: VocalSensitivity
    ): Promise<{ ok: boolean; message: string; regions: VocalRegion[]; snapTimeSec?: number }> => {
      const tr = track || currentTrackRef.current;
      if (!tr) return { ok: false, message: 'No active track selected.', regions: [] };
      const sens = sensitivityOverride || vocalSensitivity;
      const sig = tr.signature || getOfflineTrackSignature(tr.artist, tr.title);
      const stored = vault?.entertainment?.savedLyricsVault?.[sig] || vault?.entertainment?.offlineLyricsMap?.[sig];
      const baseSynced = stored?.syncedLyrics || rawSyncedLyrics || tr.lrcLyrics || '';
      const basePlain = stored?.plainLyrics || plainLyrics || '';
      const trackDur = duration || tr.duration || audioRef.current?.duration || 200;
      const nowSec = audioRef.current?.currentTime || 0;

      SoundFX.click();

      if (tr.isLocal) {
        setVocalScanStatus('scanning');
        try {
          const rec = await getAudioRecordFromIDB(tr.id);
          if (!rec?.blob) {
            setVocalScanStatus('unavailable');
            return { ok: false, message: 'Offline audio file not found in IndexedDB.', regions: [] };
          }
          const res = await scanOfflineAudioForVocalRegions(rec.blob, sens);
          setVocalRegions(res.vocalRegions);
          setVocalScanStatus(res.vocalRegions.length > 0 ? 'ready' : 'unavailable');

          let wordSynced = stored?.wordSyncedLyrics;
          if (baseSynced.trim() || basePlain.trim()) {
            const aligned = analyzeAndRealignLyricsTiming({
              syncedLyrics: baseSynced,
              plainLyrics: basePlain,
              durationSec: res.durationSec || trackDur,
              vocalRegions: res.vocalRegions,
            });
            if (aligned.wordSyncedLyrics) wordSynced = aligned.wordSyncedLyrics;
          }

          saveTrackLyricsToVault(
            tr,
            baseSynced,
            basePlain,
            stored?.source || 'Vocal Band Sync (300-3.4kHz)',
            {
              wordSyncedLyrics: wordSynced,
              timingOffsetSec: stored?.timingOffsetSec ?? lyricOffsetSec,
              vocalRegions: res.vocalRegions,
              vocalSensitivity: sens,
            }
          );

          const snapTimeSec = snapTimestampToVocalRegion(nowSec, res.vocalRegions);
          SoundFX.chime();
          return {
            ok: true,
            regions: res.vocalRegions,
            snapTimeSec,
            message: `Detected ${res.vocalRegions.length} vocal windows (${res.vocalActiveSec}s active voice, ${sens} sensitivity).`,
          };
        } catch {
          setVocalScanStatus('unavailable');
          return { ok: false, message: 'Could not decode track for vocal re-detection.', regions: [] };
        }
      }

      // Remote / Online Stream: realign lyrics & snap clock to real-time 300-3400Hz VAD
      if (baseSynced.trim() || basePlain.trim()) {
        const aligned = analyzeAndRealignLyricsTiming({
          syncedLyrics: baseSynced,
          plainLyrics: basePlain,
          durationSec: trackDur,
          vocalRegions,
        });
        if (aligned.wordSyncedLyrics) {
          saveTrackLyricsToVault(tr, baseSynced, basePlain, stored?.source || 'Real-Time Vocal VAD', {
            wordSyncedLyrics: aligned.wordSyncedLyrics,
            timingOffsetSec: stored?.timingOffsetSec ?? lyricOffsetSec,
            vocalRegions,
            vocalSensitivity: sens,
          });
        }
      }
      const snapTimeSec = vocalRegions.length > 0 ? snapTimestampToVocalRegion(nowSec, vocalRegions) : nowSec;
      SoundFX.chime();
      return {
        ok: true,
        regions: vocalRegions,
        snapTimeSec,
        message: `Live 300Hz–3.4kHz Vocal VAD re-locked (${sens} sensitivity).`,
      };
    },
    [
      duration,
      lyricOffsetSec,
      plainLyrics,
      rawSyncedLyrics,
      saveTrackLyricsToVault,
      vault?.entertainment?.offlineLyricsMap,
      vault?.entertainment?.savedLyricsVault,
      vocalRegions,
      vocalSensitivity,
    ]
  );

  const uploadAudioFileToCloud = useCallback(
    async (trackId: string, file: File) => {
      if (!canAutoCloudUpload(vault)) return;
      const cfg = resolveCloudConnectorConfig(vault?.finance?.cloudConnectors);
      incrementUpload();
      try {
        const res = await uploadToCloudinary(file, DEFAULT_CLOUDINARY_FOLDER, {
          cloudName: cfg.cloudName,
          uploadPreset: cfg.uploadPreset,
          fileName: file.name,
          timeoutMs: 120_000,
        });
        if (!res.ok) return;

        await updateAudioCloudMetaInIDB(trackId, {
          cloudUrl: res.secureUrl,
          cloudBytes: res.bytes,
          cloudPublicId: res.publicId,
        });

        setLocalTracks((prev) =>
          prev.map((x) => (x.id === trackId ? { ...x, cloudUrl: res.secureUrl, cloudBytes: res.bytes } : x))
        );
        setOfflineTracksMeta((prev) =>
          prev.map((x) =>
            x.id === trackId
              ? { ...x, cloudUrl: res.secureUrl, cloudBytes: res.bytes, cloudPublicId: res.publicId }
              : x
          )
        );
        updateVault((prev) => ({
          ...prev,
          entertainment: {
            ...(prev.entertainment || { offlineLyricsMap: {} }),
            offlineAudioTracks: (prev.entertainment?.offlineAudioTracks || []).map((m) =>
              m.id === trackId
                ? { ...m, cloudUrl: res.secureUrl, cloudBytes: res.bytes, cloudPublicId: res.publicId }
                : m
            ),
          },
        }));
      } finally {
        decrementUpload();
      }
    },
    [decrementUpload, incrementUpload, updateVault, vault]
  );

  const importOfflineFiles = useCallback(
    async (files: FileList | File[]): Promise<number> => {
      const arr = Array.from(files || []);
      if (arr.length === 0) return 0;

      const addedMetas: OfflineAudioTrackMeta[] = [];
      const filesToUpload: Array<{ id: string; file: File }> = [];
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

        const saveRes = await saveAudioRecordDetailed({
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
        if (saveRes.quotaExceeded) {
          throw new Error('Offline storage quota exceeded. Delete unused offline songs or free browser storage and retry.');
        }
        if (saveRes.ok) {
          count += 1;
          filesToUpload.push({ id, file });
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
      // Background auto-upload imported audio files to Cloudinary (25 GB) when online & Low-Data OFF
      if (filesToUpload.length > 0 && canAutoCloudUpload(vault)) {
        (async () => {
          for (const item of filesToUpload) {
            await uploadAudioFileToCloud(item.id, item.file);
          }
        })().catch(() => {});
      }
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
    [refreshOfflineLibrary, refreshTrackArtwork, updateVault, uploadAudioFileToCloud, vault]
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

      const saveRes = await saveAudioRecordDetailed({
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
      if (saveRes.quotaExceeded) {
        throw new Error('Offline storage quota exceeded. Free space or remove old offline songs and retry.');
      }
      if (!saveRes.ok) return null;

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
      if (canAutoCloudUpload(vault)) {
        uploadAudioFileToCloud(id, file).catch(() => {});
      }
      if (
        (typeof navigator === 'undefined' || navigator.onLine !== false) &&
        vault?.settings.performanceMode !== 'low-data'
      ) {
        refreshTrackArtwork(trackItem).catch(() => {});
      }
      return trackItem;
    },
    [refreshOfflineLibrary, refreshTrackArtwork, updateVault, uploadAudioFileToCloud, vault]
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
    async (track: TrackItem) => {
      const primaryAudio = audioRef.current;
      if (!primaryAudio) return;

      const seq = ++playSeqRef.current;
      prefetchedForTrackIdRef.current = '';
      requestAudioFocus('music');
      ensureAudioGraph();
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

      setStreamStatus({
        tier: track.isLocal ? 1 : 2,
        tierLabel: track.isLocal ? 'Tier 1: Offline Vault' : 'Connecting best mirror...',
        latencyMs: 0,
        corsMode: 'cors',
      });

      const candidates = await resolveTrackAudioCandidates(track);
      if (seq !== playSeqRef.current) return;

      const fallbackCandidates: AudioCandidate[] =
        candidates.length > 0
          ? candidates
          : [
              {
                url: track.streamUrl,
                tier: 1,
                tierLabel: track.isLocal ? 'Tier 1: Offline Vault' : 'Tier 1: Direct Stream',
                latencyMs: 120,
                preferCors: true,
              },
            ];

      streamCandidatesRef.current = fallbackCandidates;
      streamCandidateIdxRef.current = 0;
      activateCandidateOnAudio(fallbackCandidates[0], 0, false);
    },
    [
      activateCandidateOnAudio,
      ensureAudioGraph,
      fetchLyricsForTrack,
      refreshTrackArtwork,
      vault?.entertainment?.trackArtworks,
    ]
  );

  const switchAudioMirror = useCallback(async () => {
    const tr = currentTrackRef.current;
    if (!tr) return;
    SoundFX.click();
    if (streamCandidatesRef.current.length <= 1 && !tr.isLocal) {
      const fresh = await resolveTrackAudioCandidates(tr);
      if (fresh.length > 0) {
        streamCandidatesRef.current = fresh;
      }
    }
    rotateAudioMirror('Switched mirror manually');
  }, [rotateAudioMirror]);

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
    const a1 = audioRef.current;
    const a2 = fallbackAudioRef.current;
    if (!a1 || !a2) return;
    const onEnded = (isFallback: boolean) => {
      if (usingFallbackAudioRef.current !== isFallback) return;
      if (sleepTimerMin === 0) {
        setSleepTimerMin(null);
        isPlayingRef.current = false;
        setIsPlaying(false);
        return;
      }
      nextTrack();
    };
    const e1 = () => onEnded(false);
    const e2 = () => onEnded(true);
    a1.addEventListener('ended', e1);
    a2.addEventListener('ended', e2);
    return () => {
      a1.removeEventListener('ended', e1);
      a2.removeEventListener('ended', e2);
    };
  }, [nextTrack, sleepTimerMin]);

  useEffect(() => {
    if (sleepTimerMin === null || sleepTimerMin <= 0) return;
    const t = setTimeout(() => {
      audioRef.current?.pause();
      fallbackAudioRef.current?.pause();
      setSleepTimerMin(null);
    }, sleepTimerMin * 60 * 1000);
    return () => clearTimeout(t);
  }, [sleepTimerMin]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const active = () => (usingFallbackAudioRef.current ? fallbackAudioRef.current : audioRef.current);
    try {
      navigator.mediaSession.setActionHandler('play', () => active()?.play().catch(() => {}));
      navigator.mediaSession.setActionHandler('pause', () => active()?.pause());
      navigator.mediaSession.setActionHandler('previoustrack', prevTrack);
      navigator.mediaSession.setActionHandler('nexttrack', nextTrack);
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        const el = active();
        if (!el) return;
        const offset = details?.seekOffset ?? 10;
        el.currentTime = Math.max(0, (el.currentTime || 0) - offset);
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        const el = active();
        if (!el) return;
        const offset = details?.seekOffset ?? 10;
        el.currentTime = Math.min(el.duration || 9999, (el.currentTime || 0) + offset);
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        const el = active();
        if (!el || typeof details?.seekTime !== 'number') return;
        el.currentTime = Math.max(0, Math.min(el.duration || details.seekTime, details.seekTime));
      });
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
    const audio = getActiveAudioEl();
    if (!audio || !currentTrack) return;
    SoundFX.click();
    if (!usingFallbackAudioRef.current) {
      ensureAudioGraph();
    }
    if (audio.paused) {
      requestAudioFocus('music');
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [currentTrack, ensureAudioGraph, getActiveAudioEl]);

  const seekTo = useCallback(
    (sec: number) => {
      const audio = getActiveAudioEl();
      if (!audio) return;
      audio.currentTime = Math.max(0, Math.min(sec, audio.duration || sec));
      setCurrentTime(audio.currentTime);
    },
    [getActiveAudioEl]
  );

  const skipBy = useCallback(
    (deltaSec: number) => {
      const audio = getActiveAudioEl();
      if (!audio) return;
      SoundFX.click();
      audio.currentTime = Math.max(0, Math.min((audio.currentTime || 0) + deltaSec, audio.duration || 9999));
    },
    [getActiveAudioEl]
  );

  const setVolume = useCallback(
    (v: number) => {
      setVolumeState(v);
      const targetVol = muted ? 0 : v;
      if (audioRef.current) audioRef.current.volume = targetVol;
      if (fallbackAudioRef.current) fallbackAudioRef.current.volume = targetVol;
    },
    [muted]
  );

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      const next = !m;
      const targetVol = next ? 0 : volume;
      if (audioRef.current) audioRef.current.volume = targetVol;
      if (fallbackAudioRef.current) fallbackAudioRef.current.volume = targetVol;
      return next;
    });
  }, [volume]);

  const setPlaybackRate = useCallback((r: number) => {
    setPlaybackRateState(r);
    if (audioRef.current) audioRef.current.playbackRate = r;
    if (fallbackAudioRef.current) fallbackAudioRef.current.playbackRate = r;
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
        vocalAnalyserNode: vocalAnalyserRef.current,
        audioSampleRate: audioCtxRef.current?.sampleRate || 44100,
        mixMode,
        setMixMode,
        isolationStrength,
        setIsolationStrength,
        separatorCorsBlocked,
        vocalSensitivity,
        setVocalSensitivity,
        vocalRegions,
        vocalScanStatus,
        rescanTrackVocals,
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
        streamStatus,
        switchAudioMirror,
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
