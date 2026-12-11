import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronUp,
  ChevronDown,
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
  Timer,
  Volume2,
  VolumeX,
  X,
  ArrowUp,
  ArrowDown,
  Trash2,
} from 'lucide-react';
import { EQ_FREQUENCIES, EQ_PRESETS, useMusic } from '../context/MusicContext';
import { useVault } from '../context/VaultContext';
import { SoundFX } from '../utils/soundfx';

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
    lyricsLines,
    plainLyrics,
    lyricsSource,
    lyricsLoading,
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
    stampLyricLine,
  } = useMusic();

  const { vault, updateVault } = useVault();
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [deckTab, setDeckTab] = useState<'lyrics' | 'eq' | 'queue'>('lyrics');
  const [stampInput, setStampInput] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);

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

  // Active Lyric index + smooth auto-scroll
  const activeLyricIdx = lyricsLines.findIndex((line, idx) => {
    const next = lyricsLines[idx + 1];
    return currentTime >= line.timeSec && (!next || currentTime < next.timeSec);
  });

  useEffect(() => {
    if (deckExpanded && deckTab === 'lyrics' && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIdx, deckExpanded, deckTab]);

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

      if (analyserNode && isPlaying) {
        analyserNode.getByteFrequencyData(dataArray);
      } else {
        for (let i = 0; i < dataArray.length; i++) {
          dataArray[i] = isPlaying ? 70 + Math.sin(Date.now() * 0.006 + i * 0.6) * 45 : 14;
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
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
        ctx.fillStyle = '#F5B041';
        ctx.fill();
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
  }, [analyserNode, deckExpanded, isPlaying, visualizerMode]);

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
            <div className={`w-11 h-11 rounded-xl overflow-hidden bg-slate-900 border border-white/15 shrink-0 ${isPlaying ? 'ring-2 ring-[#00F0FF]/50' : ''}`}>
              {currentTrack.artwork ? (
                <img src={currentTrack.artwork} alt={currentTrack.title} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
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
              <button
                type="button"
                onClick={() => setDeckExpanded(false)}
                className="min-h-[44px] px-3.5 sm:px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer"
              >
                <ChevronDown className="w-4 h-4" /> Minimize Player
              </button>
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
                  <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-2xl overflow-hidden border border-white/15 bg-slate-900 shrink-0 shadow-2xl">
                    {currentTrack.artwork ? (
                      <img
                        src={currentTrack.artwork}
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
              </div>

              {/* Right Column: Time-Synced Lyrics / 10-Band EQ / Up Next Queue */}
              <div className="lg:col-span-6 glass-panel rounded-3xl p-4 sm:p-6 flex flex-col min-h-[440px] lg:h-[520px] min-w-0">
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

                {/* TAB: TIME-SYNCED LYRICS */}
                {deckTab === 'lyrics' && (
                  <div className="flex-1 flex flex-col min-h-0">
                    <div className="text-[11px] text-slate-400 mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span>Source: {lyricsSource || 'Tap line to seek'}</span>
                      <span>{lyricsLoading ? 'Searching lyrics...' : 'Auto-scrolling enabled'}</span>
                    </div>
                    <div className="flex-1 overflow-y-auto space-y-2 pr-2">
                      {lyricsLoading ? (
                        <p className="text-sm text-[#00F0FF] py-8 text-center">
                          Searching synced &amp; plain lyrics (English / አማርኛ / Afaan Oromo)...
                        </p>
                      ) : lyricsLines.length > 0 ? (
                        lyricsLines.map((l, idx) => {
                          const isActive = idx === activeLyricIdx;
                          return (
                            <button
                              key={`${l.timeSec}_${idx}`}
                              ref={isActive ? activeLyricRef : null}
                              type="button"
                              onClick={() => seekTo(l.timeSec)}
                              className={`w-full text-left px-3 py-2 rounded-xl transition cursor-pointer ${
                                isActive
                                  ? 'bg-[#00F0FF]/15 text-[#00F0FF] font-display text-base sm:text-lg font-bold scale-[1.01]'
                                  : 'text-slate-400 hover:text-white text-sm'
                              }`}
                            >
                              {l.text}
                            </button>
                          );
                        })
                      ) : plainLyrics ? (
                        <pre className="whitespace-pre-wrap text-sm text-slate-300 leading-relaxed font-sans">{plainLyrics}</pre>
                      ) : (
                        <div className="py-8 text-center space-y-3">
                          <p className="text-sm text-slate-400">
                            No saved lyrics matched yet. Search online or stamp lines below as the song plays.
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
                    {/* Tap to Sync Line Stamper */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        stampLyricLine(stampInput);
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
                  </div>
                )}

                {/* TAB: 10-BAND GRAPHIC EQUALIZER */}
                {deckTab === 'eq' && (
                  <div className="flex-1 flex flex-col justify-between">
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
                    <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 py-4">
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
                            className="h-28 accent-[#00F0FF] cursor-pointer"
                            style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                          />
                          <span className="text-[10px] font-mono text-slate-400">
                            {freq >= 1000 ? `${freq / 1000}k` : freq}
                          </span>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Real-time Web Audio 10-Band BiquadFilter EQ with automatic CORS fallback for remote streams.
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
