import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertTriangle,
  Bookmark,
  Camera,
  CheckCircle2,
  Download,
  HardDriveDownload,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Repeat,
  Sliders,
  Subtitles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { SoundFX } from '../utils/soundfx';
import { requestAudioFocus, subscribeAudioFocus } from '../utils/audioCoordinator';
import { safeStorageGet, safeStorageSet } from '../utils/safeWeb';
import { createDefaultFeaturesV6 } from '../data/seedData';
import { sanitizePlainText } from '../utils/sanitize';
import {
  buildEdgeRelayUrl,
  buildYouTubeEmbedUrl,
  isHlsStreamUrl,
  isLikelyNonMediaWebpageUrl,
  resolveCinemaVideoPlan,
  resolveUniversalMediaUrl,
  VideoCandidate,
} from '../utils/streamingEngine';
import {
  ChunkedSaveProgress,
  formatVideoBytes,
  getOfflineVideoRecord,
  saveVideoChunkedToIDB,
} from '../utils/offlineVideoDB';

interface CinemaVideoPlayerProps {
  src: string;
  title: string;
  poster?: string;
  fallbackEmbedUrl?: string;
  onOfflineLibraryChanged?: () => void;
}

export const CinemaVideoPlayer: React.FC<CinemaVideoPlayerProps> = ({
  src,
  title,
  poster,
  fallbackEmbedUrl,
  onOfflineLibraryChanged,
}) => {
  const {
    vault,
    updateVault,
    registerBackHandler,
    unregisterBackHandler,
    incrementUpload,
    decrementUpload,
  } = useVault();
  const [downloadingVid, setDownloadingVid] = useState(false);
  const [savingOffline, setSavingOffline] = useState(false);
  const [offlineProgress, setOfflineProgress] = useState<ChunkedSaveProgress | null>(null);
  const [isOfflineCached, setIsOfflineCached] = useState(false);
  const [offlinePlaybackUrl, setOfflinePlaybackUrl] = useState<string | null>(null);
  const offlineAbortRef = useRef<AbortController | null>(null);
  const offlinePlaybackUrlRef = useRef<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [candidates, setCandidates] = useState<VideoCandidate[]>([]);
  const [candIdx, setCandIdx] = useState(0);
  const [mirrorNotice, setMirrorNotice] = useState('');
  const [formatGuardError, setFormatGuardError] = useState('');
  const [hlsLevels, setHlsLevels] = useState<
    Array<{ index: number; label: string; height: number; bitrate: number }>
  >([]);
  const [selectedHlsLevel, setSelectedHlsLevel] = useState<number>(-1);
  const [currentAutoHeight, setCurrentAutoHeight] = useState<number>(0);

  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const watchdogRef = useRef<{ lastTime: number; lastAdvanceAt: number }>({
    lastTime: 0,
    lastAdvanceAt: Date.now(),
  });
  const playingRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [brightness, setBrightness] = useState(1);
  const [theater, setTheater] = useState(false);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [subtitleCues, setSubtitleCues] = useState<Array<{ start: number; end: number; text: string }>>([]);
  const [subFontSize, setSubFontSize] = useState(16);
  const [subOpacity, setSubOpacity] = useState(0.75);
  const [tapOverlay, setTapOverlay] = useState('');
  const [savedSnapMsg, setSavedSnapMsg] = useState('');
  const [bookmarkNote, setBookmarkNote] = useState('');
  const lastTapRef = useRef<{ time: number; side: 'left' | 'right' }>({ time: 0, side: 'left' });
  const subInputRef = useRef<HTMLInputElement | null>(null);

  const activeCandidate: VideoCandidate = useMemo(() => {
    if (offlinePlaybackUrl && typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        url: offlinePlaybackUrl,
        tier: 1,
        tierLabel: 'Tier 1: Offline Vault (HarunOfflineVideoDB)',
        latencyMs: 0,
        isHls: false,
      };
    }
    if (candidates[candIdx]) return candidates[candIdx];
    return {
      url: offlinePlaybackUrl || src,
      tier: 1,
      tierLabel: offlinePlaybackUrl ? 'Tier 1: Offline Cached' : 'Tier 1: Resolving...',
      latencyMs: 0,
      isHls: isHlsStreamUrl(src),
    };
  }, [candIdx, candidates, offlinePlaybackUrl, src]);

  const activeUrl = useMemo(() => {
    const raw = activeCandidate.url || src;
    if (activeCandidate.isEmbed) {
      const ytMatch = raw.match(/(?:youtube\.com\/embed\/|youtube-nocookie\.com\/embed\/|v=|youtu\.be\/)([a-zA-Z0-9_-]{6,20})/);
      if (ytMatch?.[1]) {
        return buildYouTubeEmbedUrl(ytMatch[1]);
      }
    }
    return raw;
  }, [activeCandidate.isEmbed, activeCandidate.url, src]);

  const getInitialCorsMode = (url: string): 'anonymous' | undefined => {
    if (!url) return undefined;
    if (
      url.startsWith('blob:') ||
      url.startsWith('/api/') ||
      (typeof window !== 'undefined' && url.startsWith(window.location.origin))
    ) {
      return 'anonymous';
    }
    return undefined;
  };
  const [corsMode, setCorsMode] = useState<'anonymous' | undefined>(() => getInitialCorsMode(activeUrl));

  useEffect(() => {
    setCorsMode(getInitialCorsMode(activeUrl));
  }, [activeUrl]);

  // Check HarunOfflineVideoDB & resolve 5-tier video playback plan when source changes
  useEffect(() => {
    let cancelled = false;
    setMirrorNotice('');
    setFormatGuardError('');
    setHlsLevels([]);
    setSelectedHlsLevel(-1);
    setCurrentAutoHeight(0);
    setCandIdx(0);
    setIsOfflineCached(false);
    if (offlinePlaybackUrlRef.current) {
      URL.revokeObjectURL(offlinePlaybackUrlRef.current);
      offlinePlaybackUrlRef.current = null;
    }
    setOfflinePlaybackUrl(null);

    const saved = safeStorageGet(`vid_pos_${src}`);
    pendingSeekRef.current = saved ? Number(saved) || null : null;

    getOfflineVideoRecord(src, title).then((cachedRec) => {
      if (cancelled || !cachedRec?.blob) return;
      const objUrl = URL.createObjectURL(cachedRec.blob);
      offlinePlaybackUrlRef.current = objUrl;
      setOfflinePlaybackUrl(objUrl);
      setIsOfflineCached(true);
    });

    if (!fallbackEmbedUrl && isLikelyNonMediaWebpageUrl(src)) {
      setFormatGuardError(
        'This URL appears to be a webpage rather than a direct video stream. Paste a direct .mp4, .m3u8 (HLS), .webm, .ogg, Cloudinary media link, supported video URL, or open a local video file.'
      );
      setCandidates([]);
      return () => {
        cancelled = true;
      };
    }

    resolveCinemaVideoPlan(src, fallbackEmbedUrl).then((plan) => {
      if (cancelled) return;
      if (plan.candidates.length > 0) {
        setCandidates(plan.candidates);
      } else {
        setCandidates([
          {
            url: src,
            tier: 1,
            tierLabel: isHlsStreamUrl(src) ? 'Tier 2: HLS Adaptive Stream' : 'Tier 1: Direct Stream',
            latencyMs: 120,
            isHls: isHlsStreamUrl(src),
          },
        ]);
      }
      setCandIdx(0);
    });

    return () => {
      cancelled = true;
    };
  }, [fallbackEmbedUrl, src, title]);

  useEffect(() => {
    return () => {
      if (offlinePlaybackUrlRef.current) {
        URL.revokeObjectURL(offlinePlaybackUrlRef.current);
        offlinePlaybackUrlRef.current = null;
      }
      offlineAbortRef.current?.abort();
    };
  }, []);

  const flashMirrorNotice = useCallback((msg: string) => {
    setMirrorNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setMirrorNotice(''), 4500);
  }, []);

  const rotateVideoMirror = useCallback(
    (reason = 'Switched to faster mirror') => {
      const curTime = videoRef.current?.currentTime || 0;
      if (curTime > 0.5) pendingSeekRef.current = curTime;

      setCandIdx((prev) => {
        const next = prev + 1;
        if (next < candidates.length) {
          flashMirrorNotice(reason);
          return next;
        }
        // Append Edge Relay if current URL wasn't already relayed or embedded
        const curCand = candidates[prev];
        if (
          curCand &&
          !curCand.isEmbed &&
          !curCand.isHls &&
          curCand.url.startsWith('http') &&
          !curCand.url.includes('/api/stream')
        ) {
          const relayUrl = buildEdgeRelayUrl(curCand.url);
          if (relayUrl && !candidates.some((c) => c.url === relayUrl)) {
            setCandidates((list) => [
              ...list,
              {
                url: relayUrl,
                tier: 4,
                tierLabel: 'Tier 4: Edge CORS Relay',
                latencyMs: 260,
                isHls: false,
                mirrorHost: 'edge-relay',
              },
            ]);
            flashMirrorNotice('Routed through Edge Relay');
            return prev + 1;
          }
        }
        if (offlinePlaybackUrlRef.current) {
          setCandidates((list) => {
            if (list.some((c) => c.url === offlinePlaybackUrlRef.current)) return list;
            return [
              ...list,
              {
                url: offlinePlaybackUrlRef.current!,
                tier: 1,
                tierLabel: 'Tier 1: Offline Cached Copy',
                latencyMs: 0,
                isHls: false,
              },
            ];
          });
          flashMirrorNotice('Playing from HarunOfflineVideoDB');
          return prev + 1;
        }
        setFormatGuardError(
          'Unable to stream this link directly. Make sure it points to a direct media file (.mp4, .m3u8, .webm, .ogg, Cloudinary) or open a local video file.'
        );
        return prev;
      });
    },
    [candidates, flashMirrorNotice]
  );

  // Attach HLS.js or direct video element src for the active candidate
  useEffect(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    setHlsLevels([]);
    setSelectedHlsLevel(-1);
    setCurrentAutoHeight(0);

    const v = videoRef.current;
    if (!v || activeCandidate.isEmbed || !activeUrl || formatGuardError) return;

    watchdogRef.current = { lastTime: pendingSeekRef.current || 0, lastAdvanceAt: Date.now() };
    const treatAsHls = activeCandidate.isHls || isHlsStreamUrl(activeUrl);

    if (treatAsHls) {
      if (Hls.isSupported()) {
        const hls = new Hls({
          lowLatencyMode: false,
          enableWorker: true,
          capLevelToPlayerSize: true,
        });
        hlsRef.current = hls;
        hls.loadSource(activeUrl);
        hls.attachMedia(v);
        hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
          const levels = (data?.levels || []).map((lvl, idx) => ({
            index: idx,
            height: lvl.height || 0,
            bitrate: lvl.bitrate || 0,
            label: lvl.height
              ? `${lvl.height}p`
              : lvl.name || `${Math.max(100, Math.round((lvl.bitrate || 0) / 1000))} kbps`,
          }));
          setHlsLevels(levels);
          setSelectedHlsLevel(-1);
          if (pendingSeekRef.current && pendingSeekRef.current > 0.5) {
            v.currentTime = pendingSeekRef.current;
            pendingSeekRef.current = null;
          }
          v.play().catch(() => {});
        });
        hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
          const lvl = hls.levels?.[data.level];
          if (lvl?.height) setCurrentAutoHeight(lvl.height);
        });
        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) {
            hls.destroy();
            hlsRef.current = null;
            rotateVideoMirror('Switched to backup video mirror');
          }
        });
      } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
        v.src = activeUrl;
      } else {
        rotateVideoMirror('Switching to compatible video format');
      }
    } else {
      v.src = activeUrl;
      v.load();
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [activeCandidate.isEmbed, activeCandidate.isHls, activeUrl, formatGuardError, rotateVideoMirror]);

  useEffect(() => {
    if (theater) {
      registerBackHandler('cinema_theater', () => setTheater(false));
    } else {
      unregisterBackHandler('cinema_theater');
    }
    return () => unregisterBackHandler('cinema_theater');
  }, [registerBackHandler, theater, unregisterBackHandler]);

  const videoBookmarksForCurrent = useMemo(() => {
    const list = vault?.featuresV6?.mediaBookmarks || [];
    return list.filter(
      (b) => b.mediaType === 'video' && (b.mediaId === src || (title && b.title === title))
    );
  }, [src, title, vault?.featuresV6?.mediaBookmarks]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || activeCandidate.isEmbed) return;
    const onTime = () => {
      setCurrentTime(v.currentTime);
      if (Math.abs(v.currentTime - watchdogRef.current.lastTime) > 0.05) {
        watchdogRef.current.lastTime = v.currentTime;
        watchdogRef.current.lastAdvanceAt = Date.now();
      }
      safeStorageSet(`vid_pos_${src}`, String(Math.floor(v.currentTime)));
      if (loopA !== null && loopB !== null && loopB > loopA && v.currentTime >= loopB) {
        v.currentTime = loopA;
      }
    };
    const onMeta = () => {
      const dur = Number.isFinite(v.duration) ? v.duration : 0;
      setDuration(dur);
      setFormatGuardError('');
      if (pendingSeekRef.current && pendingSeekRef.current > 0.5) {
        const target = Math.min(dur > 1 ? dur - 0.5 : pendingSeekRef.current, pendingSeekRef.current);
        pendingSeekRef.current = null;
        try {
          v.currentTime = Math.max(0, target);
        } catch {
          // ignore
        }
      }
    };
    const onPlay = () => {
      requestAudioFocus('video');
      playingRef.current = true;
      setPlaying(true);
      watchdogRef.current.lastAdvanceAt = Date.now();
    };
    const onPause = () => {
      playingRef.current = false;
      setPlaying(false);
    };

    v.addEventListener('timeupdate', onTime);
    v.addEventListener('loadedmetadata', onMeta);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);

    // 6-second video stall watchdog
    const wdTimer = setInterval(() => {
      if (!playingRef.current || v.paused || v.ended) return;
      if (Date.now() - watchdogRef.current.lastAdvanceAt >= 6000 && v.readyState < 3) {
        watchdogRef.current.lastAdvanceAt = Date.now();
        rotateVideoMirror('Switched to faster mirror');
      }
    }, 1500);

    const unsubscribe = subscribeAudioFocus('video', () => {
      if (!v.paused) v.pause();
    });

    return () => {
      clearInterval(wdTimer);
      unsubscribe();
      try {
        if (!v.paused) v.pause();
      } catch {
        // ignore
      }
      v.removeEventListener('timeupdate', onTime);
      v.removeEventListener('loadedmetadata', onMeta);
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
    };
  }, [activeCandidate.isEmbed, loopA, loopB, rotateVideoMirror, src]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v || activeCandidate.isEmbed || formatGuardError) return;
    SoundFX.click();
    if (v.paused) {
      requestAudioFocus('video');
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const handleVideoTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeCandidate.isEmbed || formatGuardError) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const side = e.clientX - rect.left < rect.width / 2 ? 'left' : 'right';
    const now = Date.now();
    if (now - lastTapRef.current.time < 320 && lastTapRef.current.side === side && videoRef.current) {
      const delta = side === 'left' ? -10 : 10;
      videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime + delta);
      setTapOverlay(delta < 0 ? '⏪ -10s' : '+10s ⏩');
      setTimeout(() => setTapOverlay(''), 700);
    } else {
      togglePlay();
    }
    lastTapRef.current = { time: now, side };
  };

  const captureScreenshot = () => {
    const v = videoRef.current;
    if (!v || activeCandidate.isEmbed) return;
    SoundFX.chime();
    try {
      const c = document.createElement('canvas');
      c.width = v.videoWidth || 640;
      c.height = v.videoHeight || 360;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL('image/png');
      updateVault((prev) => ({
        ...prev,
        mirror: {
          ...prev.mirror,
          moments: [
            {
              id: `snap_${Date.now()}`,
              title: title || 'Video Frame Capture',
              caption: `Captured at ${Math.floor(v.currentTime)}s`,
              imageDataUrl: dataUrl,
              date: new Date().toISOString().slice(0, 10),
            },
            ...prev.mirror.moments,
          ],
        },
      }));
      setSavedSnapMsg('Snapshot saved to Mirror -> Saved Moments!');
      setTimeout(() => setSavedSnapMsg(''), 3000);
    } catch {
      setSavedSnapMsg('Remote stream blocked canvas pixel export (CORS). Local/proxied streams work!');
      setTimeout(() => setSavedSnapMsg(''), 3000);
    }
  };

  const saveVideoOfflineChunked = async () => {
    if (savingOffline) return;
    SoundFX.click();

    let targetUrl = src;
    if (
      !src.startsWith('blob:') &&
      (activeCandidate.isEmbed || isLikelyNonMediaWebpageUrl(src))
    ) {
      const directCand = candidates.find(
        (c) => !c.isEmbed && !c.isHls && c.url && !c.url.includes('youtube.com/embed')
      );
      if (directCand?.url) {
        targetUrl = directCand.url;
      } else {
        setSavedSnapMsg('Offline saving supports direct MP4/WebM/Cloudinary streams or local video files.');
        setTimeout(() => setSavedSnapMsg(''), 4000);
        return;
      }
    } else if (!src.startsWith('blob:') && activeUrl && !activeCandidate.isEmbed && !isHlsStreamUrl(activeUrl)) {
      targetUrl = activeUrl;
    }

    const controller = new AbortController();
    offlineAbortRef.current = controller;
    setSavingOffline(true);
    incrementUpload();
    setOfflineProgress({
      loadedBytes: 0,
      totalBytes: 0,
      percent: 0,
      mbPerSec: 0,
      phase: 'connecting',
    });

    try {
      const result = await saveVideoChunkedToIDB(targetUrl, title || 'Harun Cinema Video', {
        poster,
        signal: controller.signal,
        onProgress: (p) => setOfflineProgress(p),
      });
      if (result.ok) {
        SoundFX.chime();
        setIsOfflineCached(true);
        const rec = await getOfflineVideoRecord(targetUrl, title);
        if (rec?.blob) {
          if (offlinePlaybackUrlRef.current) URL.revokeObjectURL(offlinePlaybackUrlRef.current);
          const u = URL.createObjectURL(rec.blob);
          offlinePlaybackUrlRef.current = u;
          setOfflinePlaybackUrl(u);
        }
        onOfflineLibraryChanged?.();
        setSavedSnapMsg(
          `Saved offline in HarunOfflineVideoDB (${formatVideoBytes(result.record?.bytes || 0)})!`
        );
      } else {
        setSavedSnapMsg(result.error || 'Could not cache video offline.');
      }
    } finally {
      offlineAbortRef.current = null;
      decrementUpload();
      setSavingOffline(false);
      setTimeout(() => setOfflineProgress(null), 1200);
      setTimeout(() => setSavedSnapMsg(''), 4500);
    }
  };

  const downloadVideo = async () => {
    if (downloadingVid) return;
    SoundFX.click();
    setDownloadingVid(true);
    incrementUpload();
    setSavedSnapMsg('Preparing video download...');

    const safeFileName = (title || 'harun-video').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 64);

    try {
      // 1. Blob URL local video
      if (src.startsWith('blob:')) {
        const a = document.createElement('a');
        a.href = src;
        a.download = `${safeFileName}.mp4`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        SoundFX.chime();
        setSavedSnapMsg('Video download started!');
        setTimeout(() => setSavedSnapMsg(''), 3000);
        return;
      }

      // 2. Collect non-HLS, non-embed downloadable stream URLs
      let downloadCandidate = candidates.find(
        (c) => !c.isEmbed && !c.isHls && c.url && !c.url.includes('youtube.com/embed')
      )?.url;

      if (!downloadCandidate) {
        const resolved = await resolveUniversalMediaUrl(src);
        if (resolved?.primaryStreamUrl && !resolved.primaryStreamUrl.includes('.m3u8')) {
          downloadCandidate = resolved.primaryStreamUrl;
        }
      }

      if (!downloadCandidate && activeUrl && !activeCandidate.isEmbed && !activeCandidate.isHls) {
        downloadCandidate = activeUrl;
      }

      if (!downloadCandidate) {
        setSavedSnapMsg('Only embedded/HLS stream mirrors available for this video (direct MP4 blocked by host).');
        setTimeout(() => setSavedSnapMsg(''), 4000);
        return;
      }

      const tryUrls = [downloadCandidate];
      if (downloadCandidate.startsWith('http') && !downloadCandidate.includes('/api/stream')) {
        const relay = buildEdgeRelayUrl(downloadCandidate);
        if (relay) tryUrls.push(relay);
      }

      let downloadedBlob: Blob | null = null;
      for (const u of tryUrls) {
        try {
          const resp = await fetch(u);
          if (resp.ok) {
            const b = await resp.blob();
            if (b.size > 1024 && !b.type.includes('text/html')) {
              downloadedBlob = b;
              break;
            }
          }
        } catch {
          // try next candidate (e.g. Edge relay)
        }
      }

      if (downloadedBlob) {
        const ext = downloadedBlob.type.includes('webm') ? 'webm' : 'mp4';
        const objUrl = URL.createObjectURL(downloadedBlob);
        const a = document.createElement('a');
        a.href = objUrl;
        a.download = `${safeFileName}.${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
        SoundFX.chime();
        setSavedSnapMsg('Video downloaded cleanly!');
      } else {
        // Trigger browser direct download anchor fallback if CORS blocked fetch
        const relayFallback = buildEdgeRelayUrl(downloadCandidate) || downloadCandidate;
        const a = document.createElement('a');
        a.href = relayFallback;
        a.download = `${safeFileName}.mp4`;
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setSavedSnapMsg('Download triggered via stream relay.');
      }
      setTimeout(() => setSavedSnapMsg(''), 3500);
    } finally {
      decrementUpload();
      setDownloadingVid(false);
    }
  };

  const loadSubtitles = async (file: File) => {
    const text = await file.text();
    const blocks = text.replace(/\r/g, '').split(/\n\n+/);
    const cues: Array<{ start: number; end: number; text: string }> = [];
    const parseT = (str: string) => {
      const m = str.trim().match(/(?:(\d+):)?(\d+):(\d+)[.,](\d+)/);
      if (!m) return 0;
      return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
    };
    for (const b of blocks) {
      const lines = b.split('\n');
      const timeLine = lines.find((l) => l.includes('-->'));
      if (!timeLine) continue;
      const [s, e] = timeLine.split('-->');
      const txt = lines.slice(lines.indexOf(timeLine) + 1).join(' ').trim();
      cues.push({ start: parseT(s), end: parseT(e), text: txt });
    }
    setSubtitleCues(cues);
  };

  const activeCue = subtitleCues.find((c) => currentTime >= c.start && currentTime <= c.end);
  const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

  return (
    <div
      ref={containerRef}
      className={`glass-panel rounded-3xl overflow-hidden border border-white/15 ${
        theater ? 'fixed inset-4 z-modal flex flex-col justify-between bg-black' : ''
      }`}
    >
      <div className="relative bg-black aspect-video w-full overflow-hidden select-none" onClick={handleVideoTap}>
        {formatGuardError ? (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#06080F]">
            <div className="max-w-md p-5 rounded-2xl bg-amber-500/10 border border-amber-400/35 space-y-2.5">
              <div className="flex items-center justify-center gap-2 text-[#F5B041] font-display font-bold text-sm">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                Direct Media Stream Required
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{formatGuardError}</p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {offlinePlaybackUrl && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFormatGuardError('');
                      setCandidates([
                        {
                          url: offlinePlaybackUrl,
                          tier: 1,
                          tierLabel: 'Tier 1: Offline Cached (HarunOfflineVideoDB)',
                          latencyMs: 0,
                          isHls: false,
                        },
                      ]);
                      setCandIdx(0);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-semibold cursor-pointer"
                  >
                    Play Offline Cached Copy
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : activeCandidate.isEmbed ? (
          <iframe
            src={activeUrl}
            title={title || 'Cinema Privacy Player'}
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            className="w-full h-full border-0"
          />
        ) : (
          <video
            ref={videoRef}
            poster={poster}
            preload="metadata"
            crossOrigin={corsMode}
            onError={(e) => {
              if (corsMode === 'anonymous' && !activeUrl.startsWith('blob:')) {
                const el = e.currentTarget;
                el.removeAttribute('crossorigin');
                setCorsMode(undefined);
                el.load();
                el.play().catch(() => {});
                return;
              }
              rotateVideoMirror('Switched to faster mirror');
            }}
            playsInline
            style={{ filter: `brightness(${brightness})`, transform: 'translateZ(0)' }}
            className="w-full h-full object-contain"
          />
        )}

        {tapOverlay && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-3 rounded-2xl bg-black/75 text-[#00F0FF] font-display text-xl font-bold">{tapOverlay}</div>
          </div>
        )}

        {activeCue && !activeCandidate.isEmbed && !formatGuardError && (
          <div className="absolute bottom-6 left-4 right-4 flex justify-center pointer-events-none">
            <div
              style={{ fontSize: `${subFontSize}px`, backgroundColor: `rgba(0,0,0,${subOpacity})` }}
              className="px-4 py-1.5 rounded-xl text-white text-center max-w-2xl"
            >
              {activeCue.text}
            </div>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="p-4 space-y-3 bg-[#0A0F1D]">
        {/* Stream Engine Status Pill & Adaptive HLS Quality Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#00F0FF]/10 border border-[#00F0FF]/30 text-[10px] font-semibold text-[#00F0FF]">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span>{activeCandidate.tierLabel}</span>
              {activeCandidate.latencyMs > 0 && (
                <span className="font-mono text-slate-300">{activeCandidate.latencyMs}ms</span>
              )}
            </span>
            {isOfflineCached && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-semibold text-emerald-300">
                <CheckCircle2 className="w-3 h-3" />
                Offline Cached
              </span>
            )}
            {mirrorNotice && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-semibold text-emerald-300">
                {mirrorNotice}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {hlsLevels.length > 0 && (
              <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/50 border border-[#00F0FF]/35 text-[10px] font-semibold text-[#00F0FF]">
                <Sliders className="w-3 h-3 shrink-0" />
                <select
                  aria-label="HLS adaptive quality"
                  value={selectedHlsLevel}
                  onChange={(e) => {
                    const lvl = Number(e.target.value);
                    setSelectedHlsLevel(lvl);
                    if (hlsRef.current) {
                      hlsRef.current.currentLevel = lvl;
                    }
                  }}
                  className="bg-transparent text-[#00F0FF] focus:outline-none cursor-pointer"
                >
                  <option value={-1} className="bg-[#06080F] text-white">
                    Auto{currentAutoHeight ? ` (${currentAutoHeight}p)` : ''}
                  </option>
                  {hlsLevels.map((lvl) => (
                    <option key={lvl.index} value={lvl.index} className="bg-[#06080F] text-white">
                      {lvl.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!src.startsWith('blob:') && (
              <button
                type="button"
                onClick={() => {
                  setFormatGuardError('');
                  rotateVideoMirror('Switched mirror manually');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/5 hover:bg-[#00F0FF]/15 border border-white/15 hover:border-[#00F0FF]/40 text-[10px] font-semibold text-slate-200 hover:text-[#00F0FF] cursor-pointer transition"
              >
                <RefreshCw className="w-3 h-3" />
                Switch Mirror / Relay
              </button>
            )}
          </div>
        </div>

        {/* Real-time MB/s Chunked Offline Saver Progress Bar */}
        {offlineProgress && (
          <div className="p-3 rounded-xl bg-black/50 border border-[#00F0FF]/35 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[#00F0FF]">
                {offlineProgress.phase === 'connecting'
                  ? 'Connecting stream to HarunOfflineVideoDB...'
                  : offlineProgress.phase === 'saving'
                    ? 'Writing encrypted/offline blob to IndexedDB...'
                    : `Saving Offline: ${offlineProgress.percent > 0 ? `${offlineProgress.percent}%` : formatVideoBytes(offlineProgress.loadedBytes)}`}
              </span>
              <div className="flex items-center gap-2 font-mono text-emerald-300">
                <span>
                  {formatVideoBytes(offlineProgress.loadedBytes)}
                  {offlineProgress.totalBytes > 0 ? ` / ${formatVideoBytes(offlineProgress.totalBytes)}` : ''}
                </span>
                {offlineProgress.mbPerSec > 0 && <span>• {offlineProgress.mbPerSec} MB/s</span>}
                {savingOffline && (
                  <button
                    type="button"
                    onClick={() => offlineAbortRef.current?.abort()}
                    className="p-1 rounded-md bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 cursor-pointer"
                    aria-label="Cancel offline save"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#00F0FF] to-[#10B981] transition-all duration-150"
                style={{
                  width: `${
                    offlineProgress.totalBytes > 0
                      ? Math.max(4, offlineProgress.percent)
                      : offlineProgress.phase === 'saving'
                        ? 100
                        : 45
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {savedSnapMsg && <div className="text-xs text-emerald-400 font-semibold">{savedSnapMsg}</div>}
        {!activeCandidate.isEmbed && !formatGuardError && (
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono text-slate-400">{fmt(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.5}
              value={currentTime}
              onChange={(e) => {
                if (videoRef.current) videoRef.current.currentTime = Number(e.target.value);
              }}
              className="flex-1 accent-[#00F0FF] cursor-pointer"
            />
            <span className="text-xs font-mono text-slate-400">{fmt(duration)}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {!activeCandidate.isEmbed && !formatGuardError && (
              <>
                <button
                  type="button"
                  onClick={togglePlay}
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-[#00F0FF] text-slate-950 flex items-center justify-center cursor-pointer"
                >
                  {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const speeds = [0.5, 1, 1.25, 1.5, 2];
                    const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
                    setSpeed(next);
                    if (videoRef.current) videoRef.current.playbackRate = next;
                  }}
                  className="min-h-[40px] px-3 rounded-xl bg-white/5 border border-white/10 text-xs font-mono text-white cursor-pointer"
                >
                  {speed}x
                </button>

                {/* A -> B Study Loop */}
                <button
                  type="button"
                  onClick={() => {
                    if (loopA === null) setLoopA(currentTime);
                    else if (loopB === null) setLoopB(currentTime);
                    else {
                      setLoopA(null);
                      setLoopB(null);
                    }
                  }}
                  className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                    loopB !== null ? 'border-[#F5B041] bg-[#F5B041]/20 text-[#F5B041]' : 'border-white/10 text-slate-300'
                  }`}
                >
                  <Repeat className="w-3.5 h-3.5" />
                  {loopA === null ? 'Loop A-B' : loopB === null ? `A:${fmt(loopA)} Set B` : `Looping ${fmt(loopA)}-${fmt(loopB)}`}
                </button>

                <button
                  type="button"
                  onClick={captureScreenshot}
                  className="min-h-[40px] px-3 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-[#00F0FF]" /> Snap PNG
                </button>
              </>
            )}

            <button
              type="button"
              onClick={saveVideoOfflineChunked}
              disabled={savingOffline}
              className="min-h-[40px] px-3 rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/25 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <HardDriveDownload className="w-3.5 h-3.5" />
              {savingOffline
                ? 'Caching...'
                : isOfflineCached
                  ? 'Saved Offline ✓'
                  : 'Save Offline'}
            </button>

            <button
              type="button"
              onClick={downloadVideo}
              disabled={downloadingVid}
              className="min-h-[40px] px-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" /> {downloadingVid ? 'Downloading...' : 'Download Video'}
            </button>

            <button
              type="button"
              onClick={() => {
                const ts = Math.max(0, Math.floor(videoRef.current?.currentTime || currentTime));
                SoundFX.chime();
                const cleanNote = sanitizePlainText(bookmarkNote.trim() || `Highlight at ${fmt(ts)}`, 200);
                updateVault((prev) => {
                  const f6 = prev.featuresV6 || createDefaultFeaturesV6();
                  return {
                    ...prev,
                    featuresV6: {
                      ...f6,
                      mediaBookmarks: [
                        {
                          id: `vbmk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                          mediaType: 'video',
                          mediaId: src,
                          title: title || 'Cinema Video',
                          timestampSec: ts,
                          note: cleanNote,
                          createdAt: new Date().toISOString(),
                        },
                        ...(f6.mediaBookmarks || []),
                      ],
                    },
                  };
                });
                setBookmarkNote('');
                setSavedSnapMsg(`Bookmarked video moment @ ${fmt(ts)}!`);
                setTimeout(() => setSavedSnapMsg(''), 3000);
              }}
              className="min-h-[40px] px-3 rounded-xl bg-[#F5B041]/15 border border-[#F5B041]/40 text-xs font-semibold text-[#F5B041] flex items-center gap-1.5 cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5" /> Bookmark Moment
            </button>

            {!activeCandidate.isEmbed && !formatGuardError && (
              <>
                <button
                  type="button"
                  onClick={() => subInputRef.current?.click()}
                  className="min-h-[40px] px-3 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <Subtitles className="w-3.5 h-3.5 text-[#F5B041]" /> .VTT/.SRT
                </button>
                <input
                  ref={subInputRef}
                  type="file"
                  accept=".vtt,.srt"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) loadSubtitles(f);
                  }}
                />
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!activeCandidate.isEmbed && !formatGuardError && (
              <>
                {/* Volume & Brightness */}
                <div className="flex items-center gap-1.5 text-xs text-slate-300">
                  <button
                    type="button"
                    onClick={() => {
                      const m = !muted;
                      setMuted(m);
                      if (videoRef.current) videoRef.current.muted = m;
                    }}
                    className="cursor-pointer"
                  >
                    {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-[#00F0FF]" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setVolume(val);
                      if (videoRef.current) videoRef.current.volume = val;
                    }}
                    className="w-16 accent-[#00F0FF]"
                  />
                </div>

                <div className="flex items-center gap-1.5 text-xs text-slate-300">
                  <Sun className="w-4 h-4 text-[#F5B041]" />
                  <input
                    type="range"
                    min={0.4}
                    max={1.4}
                    step={0.05}
                    value={brightness}
                    onChange={(e) => setBrightness(Number(e.target.value))}
                    className="w-16 accent-[#F5B041]"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (videoRef.current && document.pictureInPictureEnabled) {
                      videoRef.current.requestPictureInPicture().catch(() => {});
                    }
                  }}
                  title="Picture-in-Picture"
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-200 cursor-pointer"
                >
                  <PictureInPicture2 className="w-4 h-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setTheater((t) => !t)}
              title="Theater Mode"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-200 cursor-pointer"
            >
              {theater ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => containerRef.current?.requestFullscreen?.().catch(() => {})}
              className="min-h-[40px] px-3 rounded-xl bg-white/10 text-xs font-semibold text-white cursor-pointer"
            >
              Fullscreen
            </button>
          </div>
        </div>

        {subtitleCues.length > 0 && !activeCandidate.isEmbed && (
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400 pt-1">
            <label className="flex items-center gap-2">
              Subtitle Size:
              <input type="range" min={12} max={28} value={subFontSize} onChange={(e) => setSubFontSize(Number(e.target.value))} />
            </label>
            <label className="flex items-center gap-2">
              Background Opacity:
              <input type="range" min={0} max={1} step={0.1} value={subOpacity} onChange={(e) => setSubOpacity(Number(e.target.value))} />
            </label>
          </div>
        )}

        {/* Video Timestamped Highlights */}
        <div className="pt-2 border-t border-white/10 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={bookmarkNote}
              onChange={(e) => setBookmarkNote(e.target.value)}
              placeholder={`Add highlight note for @ ${fmt(currentTime)}...`}
              className="flex-1 min-w-[160px] min-h-[36px] px-3 rounded-xl bg-black/45 border border-white/15 text-xs text-white"
            />
            {videoBookmarksForCurrent.length > 0 && (
              <span className="text-[11px] font-mono text-[#00F0FF]">
                {videoBookmarksForCurrent.length} saved highlight(s)
              </span>
            )}
          </div>
          {videoBookmarksForCurrent.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {videoBookmarksForCurrent.map((b) => (
                <div
                  key={b.id}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      SoundFX.click();
                      if (videoRef.current && !activeCandidate.isEmbed) {
                        videoRef.current.currentTime = b.timestampSec;
                        setCurrentTime(b.timestampSec);
                      }
                    }}
                    className="text-[#00F0FF] hover:underline font-mono cursor-pointer"
                  >
                    🔖 {fmt(b.timestampSec)} · {b.note}
                  </button>
                  <button
                    type="button"
                    aria-label="Remove video bookmark"
                    onClick={() =>
                      updateVault((prev) => {
                        const f6 = prev.featuresV6 || createDefaultFeaturesV6();
                        return {
                          ...prev,
                          featuresV6: {
                            ...f6,
                            mediaBookmarks: (f6.mediaBookmarks || []).filter((x) => x.id !== b.id),
                          },
                        };
                      })
                    }
                    className="text-slate-400 hover:text-rose-400 cursor-pointer ml-1"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
