import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Subtitles,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { SoundFX } from '../utils/soundfx';
import { requestAudioFocus, subscribeAudioFocus } from '../utils/audioCoordinator';
import { safeStorageGet, safeStorageSet } from '../utils/safeWeb';
import { createDefaultFeaturesV6 } from '../data/seedData';
import { sanitizePlainText } from '../utils/sanitize';

interface CinemaVideoPlayerProps {
  src: string;
  title: string;
  poster?: string;
}

export const CinemaVideoPlayer: React.FC<CinemaVideoPlayerProps> = ({ src, title, poster }) => {
  const { vault, updateVault, registerBackHandler, unregisterBackHandler } = useVault();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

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
  const [corsMode, setCorsMode] = useState<'anonymous' | undefined>(() => getInitialCorsMode(src));

  useEffect(() => {
    setCorsMode(getInitialCorsMode(src));
  }, [src]);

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

  // Restore saved timestamp
  useEffect(() => {
    const saved = safeStorageGet(`vid_pos_${src}`);
    if (saved && videoRef.current) {
      videoRef.current.currentTime = Number(saved) || 0;
    }
  }, [src]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      setCurrentTime(v.currentTime);
      safeStorageSet(`vid_pos_${src}`, String(Math.floor(v.currentTime)));
      if (loopA !== null && loopB !== null && loopB > loopA && v.currentTime >= loopB) {
        v.currentTime = loopA;
      }
    };
    const onMeta = () => setDuration(Number.isFinite(v.duration) ? v.duration : 0);
    const onPlay = () => {
      requestAudioFocus('video');
      setPlaying(true);
    };
    const onPause = () => setPlaying(false);
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('loadedmetadata', onMeta);
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);

    const unsubscribe = subscribeAudioFocus('video', () => {
      if (!v.paused) v.pause();
    });

    return () => {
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
  }, [loopA, loopB, src]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    SoundFX.click();
    if (v.paused) {
      requestAudioFocus('video');
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const handleVideoTap = (e: React.MouseEvent<HTMLDivElement>) => {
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
    if (!v) return;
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
        <video
          ref={videoRef}
          src={src}
          poster={poster}
          crossOrigin={corsMode}
          onError={() => {
            if (corsMode === 'anonymous' && !src.startsWith('blob:')) {
              setCorsMode(undefined);
            }
          }}
          playsInline
          style={{ filter: `brightness(${brightness})` }}
          className="w-full h-full object-contain"
        />

        {tapOverlay && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-3 rounded-2xl bg-black/75 text-[#00F0FF] font-display text-xl font-bold">{tapOverlay}</div>
          </div>
        )}

        {activeCue && (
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
        {savedSnapMsg && <div className="text-xs text-emerald-400 font-semibold">{savedSnapMsg}</div>}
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

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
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
              <Bookmark className="w-3.5 h-3.5" /> Bookmark Moment (🔖)
            </button>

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
          </div>

          <div className="flex flex-wrap items-center gap-2">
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

        {subtitleCues.length > 0 && (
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
                      if (videoRef.current) {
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
