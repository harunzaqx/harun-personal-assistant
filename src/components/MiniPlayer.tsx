import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ChevronDown,
  Download,
  Heart,
  ListMusic,
  Maximize2,
  Mic2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Timer,
  Volume2,
  VolumeX,
  X,
  ArrowUp,
  ArrowDown,
  Trash2,
  Crosshair,
  RefreshCw,
} from 'lucide-react';
import { EQ_FREQUENCIES, EQ_PRESETS, useMusic } from '../context/MusicContext';
import { useVault } from '../context/VaultContext';
import { SoundFX } from '../utils/soundfx';
import { getWordFillProgress, serializeWordStampedLyrics } from '../utils/lyricsEngine';
import { resolveTrackAudioCandidates } from '../utils/streamingEngine';
import { getOfflineTrackSignature } from '../utils/offlineLyrics';
import { createDefaultFeaturesV6 } from '../data/seedData';
import { safeStorageGet } from '../utils/safeWeb';
import { sanitizePlainText } from '../utils/sanitize';
import {
  analyzeRealtimeVocalFrame,
  createAdaptiveVadTracker,
  isTimeInsideVocalRegions,
  VocalSensitivity,
} from '../utils/vocalDetector';
import { AudioMixMode } from '../utils/audioSeparator';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const MiniPlayer: React.FC = () => {
  const {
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
    analyserNode,
    vocalAnalyserNode,
    audioSampleRate,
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
    timedLyrics,
    rawSyncedLyrics,
    plainLyrics,
    lyricsSource,
    lyricsLoading,
    lyricOffsetSec,
    adjustLyricOffset,
    resetLyricOffset,
    getRawAudioTime,
    bookmarkCurrentAudioMoment,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
    skipBy,
    setVolume,
    toggleMute,
    setPlaybackRate,
    toggleShuffle,
    cycleRepeat,
    toggleCrossfade,
    setSleepTimer,
    setEqBand,
    applyEqPreset,
    playTrack,
    removeFromQueue,
    moveQueueItem,
    searchAndSaveLyricsForTrack,
    saveTrackLyricsToVault,
    stampLyricLine,
    aiAutoSyncLyrics,
    aiSyncingLyrics,
    streamStatus,
    switchAudioMirror,
  } = useMusic();

  const { vault, updateVault, incrementUpload, decrementUpload, registerBackHandler, unregisterBackHandler } = useVault();
  const [downloadingAudio, setDownloadingAudio] = useState(false);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [deckTab, setDeckTab] = useState<'lyrics' | 'eq' | 'queue'>('lyrics');
  const [stampInput, setStampInput] = useState('');
  const [rafTime, setRafTime] = useState(0);
  const [wordClockTime, setWordClockTime] = useState(0);
  const [vadStatus, setVadStatus] = useState<'vocal' | 'instrumental' | 'paused'>('paused');
  const [rescanningVocals, setRescanningVocals] = useState(false);
  const [vocalSyncMsg, setVocalSyncMsg] = useState('');
  const [aiSyncMsg, setAiSyncMsg] = useState('');

  // Tap Word-by-Word Sync Studio state
  const [tapStudioOpen, setTapStudioOpen] = useState(false);
  const [studioDraftText, setStudioDraftText] = useState('');
  const [studioCursor, setStudioCursor] = useState(0);
  const [stampedWords, setStampedWords] = useState<Array<{ text: string; timeSec: number; lineIndex: number }>>([]);
  const [studioSavedMsg, setStudioSavedMsg] = useState('');

  // Audio Timestamp Bookmark note
  const [bookmarkNote, setBookmarkNote] = useState('');
  const [bookmarkMsg, setBookmarkMsg] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeLyricRef = useRef<HTMLDivElement | null>(null);
  const vinylArtImgRef = useRef<HTMLImageElement | null>(null);

  // Real-time 300Hz-3400Hz Vocal Activity Detector refs (zero GC allocation per 60fps frame)
  const vadTrackerRef = useRef(createAdaptiveVadTracker());
  const freqBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const timeBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const vocalClockRef = useRef({
    lastPerfMs: 0,
    lastRawTime: 0,
    heldWordTime: 0,
    lastLineIdx: -1,
  });

  const timedLyricsRef = useRef(timedLyrics);
  timedLyricsRef.current = timedLyrics;
  const lyricOffsetRef = useRef(lyricOffsetSec);
  lyricOffsetRef.current = lyricOffsetSec;
  const vocalRegionsRef = useRef(vocalRegions);
  vocalRegionsRef.current = vocalRegions;
  const vocalSensRef = useRef(vocalSensitivity);
  vocalSensRef.current = vocalSensitivity;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const vocalAnalyserRef = useRef(vocalAnalyserNode);
  vocalAnalyserRef.current = vocalAnalyserNode;
  const sampleRateRef = useRef(audioSampleRate);
  sampleRateRef.current = audioSampleRate;

  useEffect(() => {
    vadTrackerRef.current = createAdaptiveVadTracker();
    const raw = getRawAudioTime();
    vocalClockRef.current = {
      lastPerfMs: performance.now(),
      lastRawTime: raw,
      heldWordTime: raw + lyricOffsetRef.current,
      lastLineIdx: -1,
    };
    setVocalSyncMsg('');
  }, [currentTrack?.id, getRawAudioTime]);

  useEffect(() => {
    if (deckExpanded) {
      registerBackHandler('miniplayer_deck', () => setDeckExpanded(false));
    } else {
      unregisterBackHandler('miniplayer_deck');
    }
    return () => unregisterBackHandler('miniplayer_deck');
  }, [deckExpanded, registerBackHandler, setDeckExpanded, unregisterBackHandler]);

  // 60fps requestAnimationFrame Vocal-Only Lyrics Clock (pauses word highlight during silence/instrumentals)
  useEffect(() => {
    if (!deckExpanded || deckTab !== 'lyrics') {
      const t = currentTime + lyricOffsetRef.current;
      setRafTime(currentTime);
      setWordClockTime(t);
      setVadStatus(isPlaying ? 'vocal' : 'paused');
      return;
    }

    let rafId = 0;
    const rawInit = getRawAudioTime();
    vocalClockRef.current.lastPerfMs = performance.now();
    vocalClockRef.current.lastRawTime = rawInit;
    if (Math.abs(vocalClockRef.current.heldWordTime - (rawInit + lyricOffsetRef.current)) > 1.5) {
      vocalClockRef.current.heldWordTime = rawInit + lyricOffsetRef.current;
    }

    const tick = () => {
      if (!document.hidden) {
        const nowMs = performance.now();
        const rawNow = getRawAudioTime();
        const offset = lyricOffsetRef.current;
        const effectiveRaw = rawNow + offset;
        const lines = timedLyricsRef.current;
        const clock = vocalClockRef.current;
        const dt = Math.min(0.08, Math.max(0, (nowMs - clock.lastPerfMs) / 1000));

        // Snap immediately on user seek / skip jumps
        if (Math.abs(rawNow - clock.lastRawTime) > 0.65) {
          clock.heldWordTime = effectiveRaw;
          clock.lastLineIdx = -1;
        }

        // Locate current LRC line & snap cleanly at [mm:ss.xx] line boundaries
        let lineIdx = -1;
        for (let i = 0; i < lines.length; i++) {
          if (effectiveRaw >= lines[i].timeSec) lineIdx = i;
          else break;
        }
        if (lineIdx !== clock.lastLineIdx && lineIdx >= 0) {
          clock.heldWordTime = Math.max(effectiveRaw, lines[lineIdx].timeSec);
          clock.lastLineIdx = lineIdx;
        } else if (lineIdx < 0) {
          clock.lastLineIdx = -1;
        }

        if (!isPlayingRef.current) {
          setVadStatus('paused');
        } else {
          const regions = vocalRegionsRef.current;
          const inRegion = regions.length > 0 ? isTimeInsideVocalRegions(rawNow, regions, 0.25) : true;
          const vAnalyser = vocalAnalyserRef.current;
          let vocalActive = inRegion;

          if (vAnalyser) {
            if (!freqBufRef.current || freqBufRef.current.length !== vAnalyser.frequencyBinCount) {
              freqBufRef.current = new Uint8Array(new ArrayBuffer(vAnalyser.frequencyBinCount));
            }
            if (!timeBufRef.current || timeBufRef.current.length !== vAnalyser.fftSize) {
              timeBufRef.current = new Uint8Array(new ArrayBuffer(vAnalyser.fftSize));
            }
            const frame = analyzeRealtimeVocalFrame(
              vAnalyser,
              sampleRateRef.current,
              vocalSensRef.current,
              vadTrackerRef.current,
              freqBufRef.current,
              timeBufRef.current,
              true
            );
            if (!vadTrackerRef.current.isCorsBlocked) {
              vocalActive =
                frame.state === 'VOCAL_ACTIVE' &&
                (regions.length === 0 || isTimeInsideVocalRegions(rawNow, regions, 0.35));
            }
          }

          if (!vocalActive) {
            // Silence or instrumental solo: hold word highlight steady without advancing
            setVadStatus('instrumental');
          } else {
            setVadStatus('vocal');
            const activeLine = lineIdx >= 0 ? lines[lineIdx] : null;
            const lineMin = activeLine ? activeLine.timeSec : 0;
            const lineMax = activeLine ? activeLine.endSec : effectiveRaw + 4;
            if (clock.heldWordTime < lineMin) {
              clock.heldWordTime = lineMin;
            }
            const target = Math.min(lineMax, Math.max(lineMin, effectiveRaw));
            if (clock.heldWordTime < target) {
              const gap = target - clock.heldWordTime;
              const step = gap > 0.25 ? Math.min(gap, dt * 2.1) : Math.min(gap, dt * 1.15);
              clock.heldWordTime = Math.min(target, clock.heldWordTime + step);
            } else {
              clock.heldWordTime = target;
            }
          }
        }

        clock.lastPerfMs = nowMs;
        clock.lastRawTime = rawNow;
        setRafTime(rawNow);
        setWordClockTime(clock.heldWordTime);
      }
      rafId = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(rafId);
  }, [currentTime, deckExpanded, deckTab, getRawAudioTime, isPlaying]);

  const effectiveTime = (deckExpanded && deckTab === 'lyrics' ? rafTime : currentTime) + lyricOffsetSec;
  const effectiveWordTime = deckExpanded && deckTab === 'lyrics' ? wordClockTime : effectiveTime;

  const isFav = Boolean(currentTrack && vault?.favoriteTrackIds.includes(currentTrack.id));

  const toggleFavorite = () => {
    if (!currentTrack || !vault) return;
    SoundFX.click();
    updateVault((prev) => {
      const exists = prev.favoriteTrackIds.includes(currentTrack.id);
      return {
        ...prev,
        favoriteTrackIds: exists
          ? prev.favoriteTrackIds.filter((id) => id !== currentTrack.id)
          : [...prev.favoriteTrackIds, currentTrack.id],
      };
    });
  };

  // Active Lyric line index + smooth center auto-scroll
  const activeLyricIdx = useMemo(() => {
    if (timedLyrics.length === 0) return -1;
    let found = -1;
    for (let i = 0; i < timedLyrics.length; i++) {
      if (effectiveTime >= timedLyrics[i].timeSec) found = i;
      else break;
    }
    return found;
  }, [effectiveTime, timedLyrics]);

  useEffect(() => {
    if (deckExpanded && deckTab === 'lyrics' && !tapStudioOpen && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIdx, deckExpanded, deckTab, tapStudioOpen]);

  // Flatten words for Tap Word-by-Word Sync Studio
  const studioWordsQueue = useMemo(() => {
    const source =
      studioDraftText.trim() ||
      plainLyrics.trim() ||
      timedLyrics.map((l) => l.text).join('\n');
    if (!source) return [];
    const tokens: Array<{ text: string; lineIndex: number }> = [];
    source.split(/\r?\n/).forEach((line, lIdx) => {
      const clean = line
        .replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '')
        .replace(/<\d{1,2}:\d{2}(?:\.\d{1,3})?>/g, '')
        .trim();
      if (!clean) return;
      clean.split(/\s+/).filter(Boolean).forEach((w) => tokens.push({ text: w, lineIndex: lIdx }));
    });
    return tokens;
  }, [plainLyrics, studioDraftText, timedLyrics]);

  const handleStampNextWord = () => {
    if (studioCursor >= studioWordsQueue.length) return;
    SoundFX.click();
    const token = studioWordsQueue[studioCursor];
    const t = getRawAudioTime();
    setStampedWords((prev) => [...prev, { text: token.text, lineIndex: token.lineIndex, timeSec: t }]);
    setStudioCursor((c) => c + 1);
  };

  const handleSaveWordSyncedStudio = () => {
    if (!currentTrack || stampedWords.length === 0) return;
    SoundFX.chime();
    const serialized = serializeWordStampedLyrics(stampedWords);
    saveTrackLyricsToVault(currentTrack, serialized, plainLyrics || studioDraftText, 'Tap Word Sync Studio', {
      wordSyncedLyrics: serialized,
    });
    setStudioSavedMsg(`Saved ${stampedWords.length} word-timed lyrics to your encrypted vault!`);
    setTimeout(() => setStudioSavedMsg(''), 4000);
  };

  // Resolve artwork across track object, encrypted vault cache, or localStorage mirror
  const resolvedArtwork = useMemo(() => {
    if (!currentTrack) return '';
    const sig = currentTrack.signature || getOfflineTrackSignature(currentTrack.artist, currentTrack.title);
    return (
      currentTrack.artwork ||
      vault?.entertainment?.trackArtworks?.[sig] ||
      safeStorageGet(`art_sig_${sig}`) ||
      ''
    );
  }, [currentTrack, vault?.entertainment?.trackArtworks]);

  useEffect(() => {
    setAiSyncMsg('');
    if (!resolvedArtwork) {
      vinylArtImgRef.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      vinylArtImgRef.current = img;
    };
    img.onerror = () => {
      vinylArtImgRef.current = null;
    };
    img.src = resolvedArtwork;
  }, [resolvedArtwork]);

  // Bookmarks for the currently playing track
  const currentTrackBookmarks = useMemo(() => {
    if (!currentTrack || !vault?.featuresV6?.mediaBookmarks) return [];
    const sig = currentTrack.signature || getOfflineTrackSignature(currentTrack.artist, currentTrack.title);
    return vault.featuresV6.mediaBookmarks.filter(
      (b) => b.mediaType === 'audio' && (b.mediaId === currentTrack.id || (b.signature && b.signature === sig))
    );
  }, [currentTrack, vault?.featuresV6?.mediaBookmarks]);

  // HTML5 Canvas Audio Visualizer (only runs when deckExpanded is open!)
  useEffect(() => {
    if (!deckExpanded) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const dataArray = new Uint8Array(analyserNode ? analyserNode.frequencyBinCount : 48);
    let angleOffset = 0;

    const draw = () => {
      if (document.hidden) {
        rafId = requestAnimationFrame(draw);
        return;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      let usedLiveFft = false;
      if (analyserNode && isPlaying && !separatorCorsBlocked) {
        analyserNode.getByteFrequencyData(dataArray);
        for (let i = 0; i < dataArray.length; i++) {
          if (dataArray[i] > 0) {
            usedLiveFft = true;
            break;
          }
        }
      }
      if (!usedLiveFft) {
        const tNow = Date.now() * 0.006;
        for (let i = 0; i < dataArray.length; i++) {
          if (!isPlaying) {
            dataArray[i] = 14;
          } else {
            const wave =
              88 +
              Math.sin(tNow + i * 0.55) * 44 +
              Math.cos(tNow * 1.7 + i * 0.32) * 32 +
              Math.sin(tNow * 2.4 + i * 0.9) * 18;
            dataArray[i] = Math.max(16, Math.min(235, Math.round(wave)));
          }
        }
      }

      if (visualizerMode === 'bars') {
        const barW = canvas.width / dataArray.length;
        for (let i = 0; i < dataArray.length; i++) {
          const val = dataArray[i] / 255;
          const h = Math.max(4, val * (canvas.height - 16));
          const grad = ctx.createLinearGradient(0, canvas.height, 0, canvas.height - h);
          grad.addColorStop(0, '#00F0FF');
          grad.addColorStop(1, '#F5B041');
          ctx.fillStyle = grad;
          ctx.fillRect(i * barW + 2, canvas.height - h, Math.max(2, barW - 4), h);
        }
      } else if (visualizerMode === 'ring') {
        const cx = canvas.width / 2;
        const cy = canvas.height / 2;
        const radius = Math.min(cx, cy) * 0.48;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.25)';
        ctx.lineWidth = 2;
        ctx.stroke();

        for (let i = 0; i < dataArray.length; i++) {
          const ang = (i / dataArray.length) * Math.PI * 2;
          const amp = (dataArray[i] / 255) * 34;
          const x1 = cx + Math.cos(ang) * radius;
          const y1 = cy + Math.sin(ang) * radius;
          const x2 = cx + Math.cos(ang) * (radius + amp);
          const y2 = cy + Math.sin(ang) * (radius + amp);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.strokeStyle = i % 2 === 0 ? '#00F0FF' : '#F5B041';
          ctx.lineWidth = 3;
          ctx.stroke();
        }
      } else {
        // Spinning Vinyl Disc
        const cx = canvas.width / 2;
        const cy = canvas.height / 2;
        const r = Math.min(cx, cy) * 0.78;
        if (isPlaying) angleOffset += 0.02;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angleOffset);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fillStyle = '#090D16';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#00F0FF';
        ctx.stroke();
        for (let g = 18; g < r - 12; g += 10) {
          ctx.beginPath();
          ctx.arc(0, 0, g, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255,255,255,0.08)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        const labelR = r * 0.34;
        ctx.beginPath();
        ctx.arc(0, 0, labelR, 0, Math.PI * 2);
        ctx.fillStyle = '#F5B041';
        ctx.fill();
        const coverImg = vinylArtImgRef.current;
        if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(0, 0, labelR - 2, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(coverImg, -labelR, -labelR, labelR * 2, labelR * 2);
          ctx.restore();
        }
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#06080F';
        ctx.fill();
        ctx.restore();
      }

      rafId = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(rafId);
  }, [analyserNode, deckExpanded, isPlaying, separatorCorsBlocked, visualizerMode]);

  if (!currentTrack) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <>
      {/* FLOATING DOCKED MINI-PLAYER */}
      <div className="fixed bottom-[68px] lg:bottom-4 left-3 right-3 lg:left-[276px] lg:right-6 z-[190] lg:z-floating no-print">
        <div className="glass-panel rounded-2xl px-3.5 py-2.5 shadow-2xl border border-[#00F0FF]/25 flex items-center gap-3">
          {/* Album Art / Expand Trigger */}
          <button
            type="button"
            onClick={() => setDeckExpanded(true)}
            className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
          >
            <div className={`w-11 h-11 rounded-xl overflow-hidden bg-slate-900 border border-[#00F0FF]/30 shrink-0 ${isPlaying ? 'ring-2 ring-[#00F0FF]/50' : ''}`}>
              {resolvedArtwork ? (
                <img src={resolvedArtwork} alt={currentTrack.title} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[#00F0FF] font-display font-bold">♪</div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs sm:text-sm font-semibold text-white truncate group-hover:text-[#00F0FF] transition">
                {currentTrack.title}
              </div>
              <div className="text-[11px] text-slate-400 truncate font-mono tabular-nums">
                {currentTrack.artist} · {formatTime(currentTime)} / {formatTime(duration)}
              </div>
              <div className="w-full h-1 bg-white/10 rounded-full mt-1 overflow-hidden">
                <div className="h-full bg-gradient-to-r from-[#00F0FF] to-[#F5B041]" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
          </button>

          {/* Mini Transport */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={prevTrack}
              aria-label="Previous track"
              className="hidden sm:flex min-w-[40px] min-h-[40px] items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#00F0FF] text-slate-950 font-bold hover:opacity-90 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={nextTrack}
              aria-label="Next track"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setDeckExpanded(true)}
              aria-label="Expand Now Playing Deck"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-300 hover:text-[#00F0FF] hover:bg-white/10 cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* EXPANDABLE FULL-SCREEN CINEMA / VINYL NOW-PLAYING DECK */}
      {deckExpanded && (
        <div className="fixed inset-0 z-modal bg-[#06080F]/95 backdrop-blur-2xl flex flex-col overflow-y-auto p-4 sm:p-6 no-print">
          <div className="max-w-6xl w-full mx-auto flex-1 flex flex-col gap-6">
            {/* Top Deck Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDeckExpanded(false)}
                  className="min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/35 hover:bg-[#00F0FF]/25 text-xs font-bold text-[#00F0FF] flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" /> Back
                </button>
                <button
                  type="button"
                  onClick={() => setDeckExpanded(false)}
                  className="min-h-[44px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white hidden sm:flex items-center gap-1.5 cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" /> Minimize Player
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {(['bars', 'ring', 'vinyl'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setVisualizerMode(m)}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold capitalize cursor-pointer ${
                      visualizerMode === m ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    {m}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setDeckExpanded(false)}
                  aria-label="Close deck"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/15 flex items-center justify-center text-slate-300 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Art + Visualizer + Audiophile Transport */}
              <div className="lg:col-span-6 glass-panel rounded-3xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row items-center gap-5">
                  <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-2xl overflow-hidden border border-[#00F0FF]/35 bg-slate-900 shrink-0 shadow-2xl">
                    {resolvedArtwork ? (
                      <img
                        src={resolvedArtwork}
                        alt={currentTrack.title}
                        className={`w-full h-full object-cover ${visualizerMode === 'vinyl' && isPlaying ? 'animate-spin-slow rounded-full' : ''}`}
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-4xl text-[#00F0FF]">♪</div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 text-center sm:text-left">
                    <div className="text-xs text-[#00F0FF] font-semibold mb-1">{currentTrack.source}</div>
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-white truncate">{currentTrack.title}</h2>
                    <p className="text-sm text-slate-400 truncate mt-0.5">{currentTrack.artist}</p>

                    {/* Stream Engine Status Pill + 1-Tap Switch Mirror / Relay */}
                    <div className="mt-2.5 flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#00F0FF]/10 border border-[#00F0FF]/30 text-[10px] font-semibold text-[#00F0FF]">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        <span>{streamStatus.tierLabel}</span>
                        {streamStatus.latencyMs > 0 && (
                          <span className="font-mono text-slate-300">{streamStatus.latencyMs}ms</span>
                        )}
                      </span>
                      {!currentTrack.isLocal && (
                        <button
                          type="button"
                          onClick={switchAudioMirror}
                          title="Switch to next fastest mirror or Edge Relay"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/5 hover:bg-[#00F0FF]/15 border border-white/15 hover:border-[#00F0FF]/40 text-[10px] font-semibold text-slate-200 hover:text-[#00F0FF] cursor-pointer transition"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Switch Mirror / Relay
                        </button>
                      )}
                      {streamStatus.notice && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-semibold text-emerald-300">
                          {streamStatus.notice}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mt-4">
                      <button
                        type="button"
                        onClick={toggleFavorite}
                        className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                          isFav ? 'border-rose-400/50 bg-rose-500/20 text-rose-300' : 'border-white/15 text-slate-300'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${isFav ? 'fill-rose-400' : ''}`} />
                        {isFav ? 'Favorited' : 'Favorite'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const speeds = [0.75, 1, 1.25, 1.5];
                          const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
                          setPlaybackRate(next);
                        }}
                        className="min-h-[40px] px-3 rounded-xl border border-white/15 text-xs font-mono text-white cursor-pointer"
                      >
                        {playbackRate}x Speed
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (bookmarkCurrentAudioMoment(bookmarkNote)) {
                            setBookmarkNote('');
                            setBookmarkMsg(`Saved moment @ ${formatTime(currentTime)}`);
                            setTimeout(() => setBookmarkMsg(''), 2500);
                          }
                        }}
                        className="min-h-[40px] px-3 rounded-xl border border-[#F5B041]/40 bg-[#F5B041]/15 text-[#F5B041] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Bookmark className="w-3.5 h-3.5" /> Bookmark Moment
                      </button>
                      <button
                        type="button"
                        disabled={downloadingAudio}
                        onClick={async () => {
                          if (!currentTrack || downloadingAudio) return;
                          SoundFX.click();
                          setDownloadingAudio(true);
                          incrementUpload();
                          try {
                            const candidates = await resolveTrackAudioCandidates(currentTrack);
                            const rawUrl = candidates[0]?.url || currentTrack.streamUrl;
                            if (!rawUrl) return;
                            const cleanName = sanitizePlainText(`${currentTrack.artist} - ${currentTrack.title}`, 80) || 'harun-audio';
                            let blob: Blob | null = null;
                            try {
                              const r = await fetch(rawUrl);
                              if (r.ok) blob = await r.blob();
                            } catch {
                              // try Edge relay
                            }
                            if (!blob && rawUrl.startsWith('http')) {
                              const r2 = await fetch(`/api/stream?url=${encodeURIComponent(rawUrl)}`);
                              if (r2.ok) blob = await r2.blob();
                            }
                            if (blob) {
                              const obj = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = obj;
                              a.download = `${cleanName}.${blob.type.includes('mp4') ? 'm4a' : 'mp3'}`;
                              a.click();
                              setTimeout(() => URL.revokeObjectURL(obj), 4000);
                              SoundFX.chime();
                            }
                          } finally {
                            setDownloadingAudio(false);
                            decrementUpload();
                          }
                        }}
                        className="min-h-[40px] px-3 rounded-xl border border-emerald-400/40 bg-emerald-500/15 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {downloadingAudio ? 'Saving...' : 'Download Audio'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Live Canvas Visualizer */}
                <canvas
                  ref={canvasRef}
                  width={480}
                  height={120}
                  className="w-full h-28 rounded-2xl bg-black/45 border border-white/10"
                />

                {/* Interactive Seek Timeline with Hover Timestamp Preview */}
                <div className="space-y-1.5">
                  <div className="relative">
                    {hoverTime !== null && (
                      <div className="text-[11px] font-mono text-[#00F0FF] mb-1">
                        Preview Seek: {formatTime(hoverTime)}
                      </div>
                    )}
                    <input
                      type="range"
                      min={0}
                      max={duration || 100}
                      step={0.5}
                      value={currentTime}
                      onChange={(e) => seekTo(Number(e.target.value))}
                      onMouseMove={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        setHoverTime(ratio * (duration || 0));
                      }}
                      onMouseLeave={() => setHoverTime(null)}
                      className="w-full accent-[#00F0FF] cursor-pointer"
                    />
                  </div>
                  <div className="flex justify-between text-xs font-mono tabular-nums text-slate-400">
                    <span>{formatTime(currentTime)}</span>
                    <span>-{formatTime(Math.max(0, duration - currentTime))}</span>
                    <span>{formatTime(duration)}</span>
                  </div>
                </div>

                {/* Full Audiophile Transport Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={toggleShuffle}
                    className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center cursor-pointer ${
                      shuffle ? 'text-[#00F0FF] bg-[#00F0FF]/15' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Shuffle className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={prevTrack}
                    className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
                  >
                    <SkipBack className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => skipBy(-10)}
                    className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer text-xs font-mono"
                  >
                    <RotateCcw className="w-4 h-4 mr-0.5" />10
                  </button>
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    className="min-w-[56px] min-h-[56px] rounded-2xl bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950 flex items-center justify-center shadow-lg cursor-pointer hover:scale-105 transition"
                  >
                    {isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => skipBy(10)}
                    className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer text-xs font-mono"
                  >
                    10<RotateCw className="w-4 h-4 ml-0.5" />
                  </button>
                  <button
                    type="button"
                    onClick={nextTrack}
                    className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
                  >
                    <SkipForward className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={cycleRepeat}
                    className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center cursor-pointer ${
                      repeatMode !== 'off' ? 'text-[#F5B041] bg-[#F5B041]/15' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
                  </button>
                </div>

                {/* Volume, Crossfade & Sleep Timer */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
                  <div className="flex items-center gap-2 flex-1 min-w-[140px]">
                    <button type="button" onClick={toggleMute} className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-300 cursor-pointer">
                      {muted || volume === 0 ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-[#00F0FF]" />}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={muted ? 0 : volume}
                      onChange={(e) => setVolume(Number(e.target.value))}
                      className="w-full accent-[#00F0FF] cursor-pointer"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={toggleCrossfade}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                      crossfade ? 'border-[#00F0FF] bg-[#00F0FF]/15 text-[#00F0FF]' : 'border-white/10 text-slate-400'
                    }`}
                  >
                    Crossfade {crossfade ? 'On' : 'Off'}
                  </button>
                  <div className="flex items-center gap-1.5">
                    <Timer className="w-4 h-4 text-[#F5B041]" />
                    <select
                      value={sleepTimerMin ?? ''}
                      onChange={(e) => setSleepTimer(e.target.value === '' ? null : Number(e.target.value))}
                      className="min-h-[38px] px-2.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    >
                      <option value="">Sleep Off</option>
                      <option value="15">15 min</option>
                      <option value="30">30 min</option>
                      <option value="60">60 min</option>
                      <option value="0">End of Track</option>
                    </select>
                  </div>
                </div>

                {/* Audio Timestamped Highlights */}
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={bookmarkNote}
                      onChange={(e) => setBookmarkNote(e.target.value)}
                      placeholder={`Optional note for @ ${formatTime(currentTime)}...`}
                      className="flex-1 min-w-0 min-h-[36px] px-3 rounded-xl bg-black/45 border border-white/15 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (bookmarkCurrentAudioMoment(bookmarkNote)) {
                          setBookmarkNote('');
                          setBookmarkMsg(`Saved @ ${formatTime(currentTime)}`);
                          setTimeout(() => setBookmarkMsg(''), 2500);
                        }
                      }}
                      className="min-h-[36px] px-3 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer shrink-0"
                    >
                      Save 🔖
                    </button>
                  </div>
                  {bookmarkMsg && <div className="text-[11px] text-emerald-400 font-semibold">{bookmarkMsg}</div>}
                  {currentTrackBookmarks.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                      {currentTrackBookmarks.map((b) => (
                        <div
                          key={b.id}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              SoundFX.click();
                              seekTo(b.timestampSec);
                            }}
                            className="text-[#00F0FF] hover:underline font-mono cursor-pointer"
                          >
                            🔖 {formatTime(b.timestampSec)} · {b.note}
                          </button>
                          <button
                            type="button"
                            aria-label="Delete bookmark"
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

              {/* Right Column: Time-Synced Lyrics / 10-Band EQ / Up Next Queue */}
              <div className="lg:col-span-6 glass-panel rounded-3xl p-4 sm:p-6 flex flex-col min-h-[480px] lg:h-[590px] min-w-0">
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2 p-1 rounded-2xl bg-black/40 border border-white/10 mb-4 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDeckTab('lyrics')}
                    className={`min-h-[42px] px-2 rounded-xl text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      deckTab === 'lyrics' ? 'bg-[#00F0FF] text-slate-950' : 'text-slate-300'
                    }`}
                  >
                    <Mic2 className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">Lyrics</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeckTab('eq')}
                    className={`min-h-[42px] px-2 rounded-xl text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      deckTab === 'eq' ? 'bg-[#00F0FF] text-slate-950' : 'text-slate-300'
                    }`}
                  >
                    <Sliders className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">10-Band EQ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeckTab('queue')}
                    className={`min-h-[42px] px-2 rounded-xl text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      deckTab === 'queue' ? 'bg-[#00F0FF] text-slate-950' : 'text-slate-300'
                    }`}
                  >
                    <ListMusic className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">Queue ({queue.length})</span>
                  </button>
                </div>

                {/* TAB: 60FPS WORD-BY-WORD SYNCED LYRICS & TAP STUDIO */}
                {deckTab === 'lyrics' && (
                  <div className="flex-1 flex flex-col min-h-0">
                    {/* Sync Bar: Vocal VAD Status + Fine-Tune Offset + Sensitivity Micro-Slider + Snap to Voice */}
                    <div className="space-y-2 mb-2.5 pb-2.5 border-b border-white/10">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="text-[11px] text-slate-400 truncate max-w-[155px]">
                            {lyricsLoading ? 'Searching lyrics...' : lyricsSource || '60fps Vocal Sync'}
                          </div>
                          {vadStatus === 'instrumental' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F5B041]/15 border border-[#F5B041]/40 text-[10px] font-semibold text-[#F5B041] shrink-0">
                              ♪ Instrumental / Pause
                            </span>
                          ) : vadStatus === 'vocal' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-semibold text-emerald-300 shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Vocal Active
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <button
                            type="button"
                            onClick={() => adjustLyricOffset(-0.2)}
                            title="Delay lyrics -0.2s"
                            className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[11px] font-mono text-slate-200 cursor-pointer"
                          >
                            -0.2s
                          </button>
                          <button
                            type="button"
                            onClick={() => adjustLyricOffset(-0.05)}
                            title="Delay lyrics -0.05s"
                            className="px-1.5 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[11px] font-mono text-slate-300 cursor-pointer"
                          >
                            -0.05
                          </button>
                          <button
                            type="button"
                            onClick={resetLyricOffset}
                            title="Reset timing offset to 0.00s"
                            className="px-2 py-1 rounded-lg bg-black/50 border border-[#00F0FF]/35 text-[11px] font-mono text-[#00F0FF] cursor-pointer"
                          >
                            {lyricOffsetSec >= 0 ? `+${lyricOffsetSec.toFixed(2)}s` : `${lyricOffsetSec.toFixed(2)}s`}
                          </button>
                          <button
                            type="button"
                            onClick={() => adjustLyricOffset(0.05)}
                            title="Advance lyrics +0.05s"
                            className="px-1.5 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[11px] font-mono text-slate-300 cursor-pointer"
                          >
                            +0.05
                          </button>
                          <button
                            type="button"
                            onClick={() => adjustLyricOffset(0.2)}
                            title="Advance lyrics +0.2s"
                            className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[11px] font-mono text-slate-200 cursor-pointer"
                          >
                            +0.2s
                          </button>
                        </div>
                      </div>

                      {/* Real-Time Vocal & Instrumental Mix Separator (Full Mix | Vocal Only | Instrumental Only) */}
                      <div className="p-2 rounded-xl bg-black/45 border border-white/10 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div
                            role="group"
                            aria-label="Vocal and Instrumental Mix Mode"
                            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/60 border border-white/10 flex-1 min-w-[230px]"
                          >
                            {(
                              [
                                { id: 'full', label: 'Full Mix' },
                                { id: 'vocal', label: 'Vocal Only' },
                                { id: 'instrumental', label: 'Instrumental' },
                              ] as Array<{ id: AudioMixMode; label: string }>
                            ).map((opt) => {
                              const active = mixMode === opt.id;
                              const activeStyle =
                                opt.id === 'vocal'
                                  ? 'bg-[#10B981] text-slate-950 shadow-[0_0_14px_rgba(16,185,129,0.4)]'
                                  : opt.id === 'instrumental'
                                    ? 'bg-[#F5B041] text-slate-950 shadow-[0_0_14px_rgba(245,176,65,0.4)]'
                                    : 'bg-[#00F0FF] text-slate-950 shadow-[0_0_14px_rgba(0,240,255,0.35)]';
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    SoundFX.click();
                                    setMixMode(opt.id);
                                  }}
                                  className={`min-h-[44px] px-2 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                                    active ? activeStyle : 'text-slate-300 hover:text-white hover:bg-white/5'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                          <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                            <span className="text-[10px] font-semibold text-slate-300 whitespace-nowrap">
                              Isolation Strength:
                            </span>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              step={1}
                              aria-label="Vocal Isolation Strength"
                              value={isolationStrength}
                              onChange={(e) => setIsolationStrength(Number(e.target.value))}
                              className="flex-1 min-w-[80px] accent-[#00F0FF] cursor-pointer"
                            />
                            <span className="text-[10px] font-mono text-[#00F0FF] w-8 text-right tabular-nums">
                              {isolationStrength}%
                            </span>
                          </div>
                          {separatorCorsBlocked && (
                            <span
                              title="External stream blocks Web Audio CORS routing; normal playback continues uninterrupted."
                              className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300 whitespace-nowrap"
                            >
                              Offline / CORS-Enabled Tracks Only
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Vocal Sensitivity (Low / Auto / High) + Snap to Voice */}
                      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-black/40 border border-white/10">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[10px] font-semibold text-slate-300 whitespace-nowrap">
                            Vocal Sensitivity:
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={2}
                            step={1}
                            aria-label="Vocal Sensitivity"
                            value={vocalSensitivity === 'low' ? 0 : vocalSensitivity === 'auto' ? 1 : 2}
                            onChange={(e) => {
                              const idx = Number(e.target.value);
                              const nextSens: VocalSensitivity = idx === 0 ? 'low' : idx === 2 ? 'high' : 'auto';
                              SoundFX.click();
                              setVocalSensitivity(nextSens);
                              if (currentTrack?.isLocal) {
                                rescanTrackVocals(currentTrack, nextSens).then((res) => {
                                  setVocalSyncMsg(res.message);
                                  setTimeout(() => setVocalSyncMsg(''), 3500);
                                });
                              }
                            }}
                            className="w-16 sm:w-20 accent-[#00F0FF] cursor-pointer"
                          />
                          <span className="text-[10px] font-mono uppercase text-[#00F0FF] w-8">
                            {vocalSensitivity}
                          </span>
                          {vocalRegions.length > 0 && (
                            <span className="hidden sm:inline text-[10px] text-slate-400">
                              · {vocalRegions.length} zones
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={rescanningVocals || vocalScanStatus === 'scanning'}
                          onClick={async () => {
                            if (!currentTrack) return;
                            setRescanningVocals(true);
                            try {
                              const res = await rescanTrackVocals(currentTrack);
                              vadTrackerRef.current = createAdaptiveVadTracker();
                              const nowEff = getRawAudioTime() + lyricOffsetSec;
                              vocalClockRef.current.heldWordTime = nowEff;
                              vocalClockRef.current.lastLineIdx = -1;
                              setWordClockTime(nowEff);
                              setVocalSyncMsg(res.message);
                              setTimeout(() => setVocalSyncMsg(''), 4500);
                            } finally {
                              setRescanningVocals(false);
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/40 hover:bg-[#00F0FF]/25 text-[10px] font-bold text-[#00F0FF] flex items-center gap-1 cursor-pointer disabled:opacity-45"
                        >
                          <Crosshair className={`w-3 h-3 ${rescanningVocals || vocalScanStatus === 'scanning' ? 'animate-spin' : ''}`} />
                          {rescanningVocals || vocalScanStatus === 'scanning' ? 'Detecting Vocals...' : 'Snap to Voice'}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={aiSyncingLyrics || timedLyrics.length === 0}
                          onClick={async () => {
                            const res = await aiAutoSyncLyrics(currentTrack);
                            setAiSyncMsg(res.message);
                            setTimeout(() => setAiSyncMsg(''), 5000);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-[#F5B041]/25 to-[#00F0FF]/20 border border-[#F5B041]/45 text-[11px] font-bold text-[#F5B041] flex items-center gap-1.5 cursor-pointer hover:brightness-110 disabled:opacity-40"
                        >
                          <Sparkles className={`w-3.5 h-3.5 ${aiSyncingLyrics ? 'animate-spin' : ''}`} />
                          {aiSyncingLyrics ? 'AI Calibrating Vocal Timing...' : 'AI Auto-Sync & Adjust Timing'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            SoundFX.click();
                            setTapStudioOpen((v) => !v);
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                            tapStudioOpen
                              ? 'bg-[#F5B041] text-slate-950'
                              : 'bg-[#00F0FF]/15 border border-[#00F0FF]/35 text-[#00F0FF]'
                          }`}
                        >
                          <Sparkles className="w-3 h-3" /> {tapStudioOpen ? 'Back to Lyrics' : 'Word Sync Studio'}
                        </button>
                      </div>

                      {(aiSyncMsg || vocalSyncMsg) && (
                        <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-400/30 rounded-lg px-2.5 py-1.5">
                          {vocalSyncMsg || aiSyncMsg}
                        </div>
                      )}
                    </div>

                    {tapStudioOpen ? (
                      <div className="flex-1 flex flex-col gap-3 min-h-0 overflow-y-auto pr-1">
                        <div className="p-3 rounded-xl bg-black/45 border border-[#F5B041]/30 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-[#F5B041]">Tap Word-by-Word Sync Studio</span>
                            <span className="font-mono text-slate-300">
                              {studioCursor}/{studioWordsQueue.length} words stamped
                            </span>
                          </div>
                          {studioWordsQueue.length > 0 ? (
                            <div className="p-3 rounded-xl bg-black/60 border border-white/10 space-y-2">
                              <div className="text-[11px] text-slate-400">Tap as you hear each word:</div>
                              <div className="flex flex-wrap items-baseline gap-2">
                                <span className="text-xl font-display font-extrabold text-[#00F0FF] px-2.5 py-1 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/40">
                                  {studioWordsQueue[studioCursor]?.text || 'Finished!'}
                                </span>
                                {studioWordsQueue.slice(studioCursor + 1, studioCursor + 6).map((nw, i) => (
                                  <span key={i} className="text-xs text-slate-400">
                                    {nw.text}
                                  </span>
                                ))}
                              </div>
                              <div className="flex flex-wrap gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={studioCursor >= studioWordsQueue.length}
                                  onClick={handleStampNextWord}
                                  className="min-h-[44px] flex-1 px-4 rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-40"
                                >
                                  Tap Word [{formatTime(getRawAudioTime())}]
                                </button>
                                <button
                                  type="button"
                                  disabled={stampedWords.length === 0}
                                  onClick={() => {
                                    setStampedWords((prev) => prev.slice(0, -1));
                                    setStudioCursor((c) => Math.max(0, c - 1));
                                  }}
                                  className="min-h-[44px] px-3 rounded-xl bg-white/10 text-xs text-white cursor-pointer disabled:opacity-40"
                                >
                                  Undo
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setStampedWords([]);
                                    setStudioCursor(0);
                                    setStudioSavedMsg('');
                                  }}
                                  className="min-h-[44px] px-3 rounded-xl bg-white/10 text-xs text-slate-300 cursor-pointer"
                                >
                                  Reset
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="text-xs text-slate-400">
                              Paste song lyrics below first to stamp word-by-word timestamps.
                            </div>
                          )}

                          <textarea
                            rows={4}
                            value={studioDraftText}
                            onChange={(e) => {
                              setStudioDraftText(e.target.value);
                              setStudioCursor(0);
                              setStampedWords([]);
                            }}
                            placeholder={
                              plainLyrics || rawSyncedLyrics
                                ? 'Using loaded track lyrics automatically — or paste custom lyrics here to override...'
                                : 'Paste lyrics here (EN / አማርኛ / Afaan Oromo) to tap word-by-word...'
                            }
                            className="w-full p-2.5 rounded-xl bg-black/55 border border-white/15 text-xs text-white font-sans"
                          />

                          {studioSavedMsg && (
                            <div className="text-xs text-emerald-400 font-semibold">{studioSavedMsg}</div>
                          )}

                          <button
                            type="button"
                            disabled={stampedWords.length === 0}
                            onClick={handleSaveWordSyncedStudio}
                            className="w-full min-h-[42px] rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-40"
                          >
                            Save Word-Synced LRC (&lt;mm:ss.xx&gt;) to Encrypted Vault
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex-1 overflow-y-auto space-y-2.5 pr-2">
                        {lyricsLoading ? (
                          <p className="text-sm text-[#00F0FF] py-8 text-center">
                            Searching synced &amp; plain lyrics (English / አማርኛ / Afaan Oromo)...
                          </p>
                        ) : timedLyrics.length > 0 ? (
                          timedLyrics.map((line, idx) => {
                            const isActive = idx === activeLyricIdx;
                            const isPast = activeLyricIdx >= 0 && idx < activeLyricIdx;
                            return (
                              <div
                                key={`${line.timeSec}_${idx}`}
                                ref={isActive ? activeLyricRef : null}
                                style={
                                  isActive
                                    ? {
                                        border: '1.5px solid transparent',
                                        backgroundImage:
                                          'linear-gradient(135deg, rgba(6, 30, 30, 0.92), rgba(24, 20, 10, 0.88)), linear-gradient(95deg, #00F0FF, #10B981, #F5B041)',
                                        backgroundOrigin: 'border-box',
                                        backgroundClip: 'padding-box, border-box',
                                        boxShadow:
                                          '0 8px 26px rgba(0, 240, 255, 0.16), 0 0 18px rgba(245, 176, 65, 0.12)',
                                        transform: 'scale(1.03)',
                                        transition: 'all 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
                                      }
                                    : {
                                        transition: 'all 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
                                      }
                                }
                                className={`px-3.5 py-2.5 rounded-2xl mx-1 ${
                                  isActive
                                    ? 'backdrop-blur-md'
                                    : isPast
                                      ? 'hover:bg-white/5 opacity-60 hover:opacity-90'
                                      : 'hover:bg-white/5 opacity-85 hover:opacity-100'
                                }`}
                              >
                                {line.partTag && (
                                  <div className="mb-1">
                                    <span className="inline-block px-2 py-0.5 rounded-md bg-[#F5B041]/20 border border-[#F5B041]/40 text-[10px] font-bold uppercase tracking-wider text-[#F5B041]">
                                      {line.partTag}
                                    </span>
                                  </div>
                                )}
                                {!line.isSectionHeader && (
                                  <div className="flex flex-wrap gap-x-1.5 gap-y-1.5 leading-relaxed">
                                    {line.words.map((word, wIdx) => {
                                      const fill = getWordFillProgress(word, effectiveWordTime);
                                      const pct = Math.round(fill * 100);
                                      const isCurrentWord = fill > 0 && fill < 1;
                                      const isSungWord = fill >= 1;

                                      let wordStyle: React.CSSProperties | undefined;
                                      if (isActive && pct > 0 && pct < 100) {
                                        wordStyle = {
                                          backgroundImage: `linear-gradient(90deg, #F5B041 0%, #00F0FF ${pct}%, rgba(226, 232, 240, 0.55) ${pct}%)`,
                                          WebkitBackgroundClip: 'text',
                                          backgroundClip: 'text',
                                          color: 'transparent',
                                          filter: 'drop-shadow(0 0 10px rgba(245, 176, 65, 0.5))',
                                          transform: 'translateY(-1px) scale(1.03)',
                                          transition: 'transform 120ms ease-out',
                                        };
                                      } else if (isActive && isSungWord) {
                                        wordStyle = {
                                          backgroundImage: 'linear-gradient(90deg, #F5B041, #00F0FF)',
                                          WebkitBackgroundClip: 'text',
                                          backgroundClip: 'text',
                                          color: 'transparent',
                                          filter: 'drop-shadow(0 0 6px rgba(0, 240, 255, 0.35))',
                                        };
                                      } else if (!isActive) {
                                        wordStyle = {
                                          color: isPast
                                            ? 'rgba(148, 163, 184, 0.38)'
                                            : 'rgba(226, 232, 240, 0.55)',
                                        };
                                      }

                                      return (
                                        <button
                                          key={`${idx}_${wIdx}`}
                                          type="button"
                                          onClick={() => seekTo(Math.max(0, word.startSec - lyricOffsetSec))}
                                          title={`Jump to ${formatTime(Math.max(0, word.startSec - lyricOffsetSec))}`}
                                          style={wordStyle}
                                          className={`text-left font-display cursor-pointer transition-all ${
                                            isActive
                                              ? 'text-base sm:text-lg font-extrabold tracking-wide'
                                              : 'text-sm font-medium hover:text-white'
                                          } ${isCurrentWord ? 'underline decoration-[#F5B041]/50 decoration-2 underline-offset-4' : ''}`}
                                        >
                                          {word.text}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        ) : (
                          <div className="py-8 text-center space-y-3">
                            <p className="text-sm text-slate-400">
                              No saved lyrics matched yet. Search online, stamp lines below, or open Word Sync Studio.
                            </p>
                            <button
                              type="button"
                              onClick={() => searchAndSaveLyricsForTrack(currentTrack)}
                              className="min-h-[40px] px-4 rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-xs font-semibold text-[#00F0FF] cursor-pointer hover:bg-[#00F0FF]/25"
                            >
                              Retry Auto-Search &amp; Save to Vault
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Quick Tap to Sync Line Stamper */}
                    {!tapStudioOpen && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          stampLyricLine(sanitizePlainText(stampInput, 300));
                          setStampInput('');
                        }}
                        className="flex gap-2 mt-3 pt-3 border-t border-white/10"
                      >
                        <input
                          type="text"
                          value={stampInput}
                          onChange={(e) => setStampInput(e.target.value)}
                          placeholder="Type lyric line (EN / አማርኛ / Afaan Oromo) & press Stamp..."
                          className="flex-1 min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                        />
                        <button
                          type="submit"
                          className="min-h-[42px] px-3.5 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer whitespace-nowrap"
                        >
                          Tap to Sync [{formatTime(currentTime)}]
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {/* TAB: 10-BAND GRAPHIC EQUALIZER & VOCAL SEPARATOR */}
                {deckTab === 'eq' && (
                  <div className="flex-1 flex flex-col justify-between gap-3 overflow-y-auto pr-1">
                    {/* Vocal & Instrumental Mix Separator in EQ Controls */}
                    <div className="p-3 rounded-2xl bg-black/45 border border-white/10 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#00F0FF]">
                          Real-Time Vocal &amp; Beat Separator
                        </span>
                        {separatorCorsBlocked && (
                          <span
                            title="External stream blocks Web Audio CORS routing; normal playback continues uninterrupted."
                            className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300"
                          >
                            Offline / CORS-Enabled Tracks Only
                          </span>
                        )}
                      </div>
                      <div
                        role="group"
                        aria-label="Equalizer Mix Separator Mode"
                        className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-black/60 border border-white/10"
                      >
                        {(
                          [
                            { id: 'full', label: 'Full Mix' },
                            { id: 'vocal', label: 'Vocal Only' },
                            { id: 'instrumental', label: 'Instrumental Only' },
                          ] as Array<{ id: AudioMixMode; label: string }>
                        ).map((opt) => {
                          const active = mixMode === opt.id;
                          const activeStyle =
                            opt.id === 'vocal'
                              ? 'bg-[#10B981] text-slate-950'
                              : opt.id === 'instrumental'
                                ? 'bg-[#F5B041] text-slate-950'
                                : 'bg-[#00F0FF] text-slate-950';
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                SoundFX.click();
                                setMixMode(opt.id);
                              }}
                              className={`min-h-[44px] px-2 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                                active ? activeStyle : 'text-slate-300 hover:text-white hover:bg-white/5'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-300 whitespace-nowrap">
                          Isolation Strength:
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          aria-label="Equalizer Isolation Strength"
                          value={isolationStrength}
                          onChange={(e) => setIsolationStrength(Number(e.target.value))}
                          className="flex-1 accent-[#00F0FF] cursor-pointer"
                        />
                        <span className="text-xs font-mono text-[#00F0FF] w-10 text-right tabular-nums">
                          {isolationStrength}%
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {Object.keys(EQ_PRESETS).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => applyEqPreset(preset)}
                          className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                            eqPresetName === preset ? 'bg-[#F5B041] text-slate-950' : 'bg-white/5 text-slate-300'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 py-2">
                      {EQ_FREQUENCIES.map((freq, idx) => (
                        <div key={freq} className="flex flex-col items-center gap-2">
                          <span className="text-[10px] font-mono text-[#00F0FF]">{eqBands[idx] > 0 ? `+${eqBands[idx]}` : eqBands[idx]}dB</span>
                          <input
                            type="range"
                            min={-12}
                            max={12}
                            step={1}
                            value={eqBands[idx]}
                            onChange={(e) => setEqBand(idx, Number(e.target.value))}
                            className="h-24 accent-[#00F0FF] cursor-pointer"
                            style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                          />
                          <span className="text-[10px] font-mono text-slate-400">
                            {freq >= 1000 ? `${freq / 1000}k` : freq}
                          </span>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Real-time Web Audio 10-Band EQ &amp; Mid/Side Vocal Separator with automatic CORS fallback for remote streams.
                    </p>
                  </div>
                )}

                {/* TAB: UP NEXT QUEUE */}
                {deckTab === 'queue' && (
                  <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                    {queue.map((t, idx) => (
                      <div
                        key={`${t.id}_${idx}`}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                          idx === currentIndex ? 'border-[#00F0FF]/50 bg-[#00F0FF]/10' : 'border-white/10 bg-black/30'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => playTrack(t, queue)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="text-xs font-semibold text-white truncate">{t.title}</div>
                          <div className="text-[11px] text-slate-400 truncate">{t.artist}</div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button type="button" onClick={() => moveQueueItem(idx, idx - 1)} className="p-1.5 text-slate-400 hover:text-white cursor-pointer">
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => moveQueueItem(idx, idx + 1)} className="p-1.5 text-slate-400 hover:text-white cursor-pointer">
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => removeFromQueue(idx)} className="p-1.5 text-rose-400 hover:text-rose-300 cursor-pointer">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
