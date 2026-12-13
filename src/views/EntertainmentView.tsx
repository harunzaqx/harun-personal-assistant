import React, { useEffect, useRef, useState } from 'react';
import {
  Disc3,
  Film,
  Gamepad2,
  HardDrive,
  Music,
  Play,
  Search,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import { CinemaVideoPlayer } from '../components/CinemaVideoPlayer';
import { ArcadeStudio } from '../components/ArcadeGames';
import { FootballMatchdayHub } from '../components/FootballMatchdayHub';
import { useVault } from '../context/VaultContext';
import { SoundFX } from '../utils/soundfx';
import { requestAudioFocus, subscribeAudioFocus } from '../utils/audioCoordinator';
import { fetchWithTimeout, isJsonResponse } from '../utils/safeWeb';
import { sanitizeMediaUrl } from '../utils/sanitize';
import {
  isHttpMediaUrl,
  isLikelyNonMediaWebpageUrl,
  resolveUniversalMediaUrl,
} from '../utils/streamingEngine';
import {
  deleteOfflineVideoFromIDB,
  formatVideoBytes,
  getOfflineVideoRecord,
  listOfflineVideosFromIDB,
  OfflineVideoMeta,
} from '../utils/offlineVideoDB';

const PIANO_NOTES = [
  { label: 'C4', freq: 261.63 },
  { label: 'D4', freq: 293.66 },
  { label: 'E4', freq: 329.63 },
  { label: 'F4', freq: 349.23 },
  { label: 'G4', freq: 392.0 },
  { label: 'A4', freq: 440.0 },
  { label: 'B4', freq: 493.88 },
  { label: 'C5', freq: 523.25 },
  { label: 'D5', freq: 587.33 },
  { label: 'E5', freq: 659.25 },
  { label: 'F5', freq: 698.46 },
  { label: 'G5', freq: 783.99 },
  { label: 'A5', freq: 880.0 },
  { label: 'C6', freq: 1046.5 },
];

export const EntertainmentView: React.FC = () => {
  const { vault, updateVault, registerBackHandler, unregisterBackHandler } = useVault();
  const [section, setSection] = useState<'cinema' | 'arcade' | 'musiclab' | 'culture'>('cinema');

  // Cinema Video Search & Streamer
  const [vidQuery, setVidQuery] = useState('');
  const [vidUrlInput, setVidUrlInput] = useState('');
  const [vidResults, setVidResults] = useState<Array<{ id: string; title: string; channel: string; thumbnail: string; streamUrl: string; embedUrl?: string; source: string }>>([]);
  const [activeVideo, setActiveVideo] = useState<{ src: string; title: string; poster?: string; embedUrl?: string } | null>(null);
  const [searchingVids, setSearchingVids] = useState(false);
  const [vidError, setVidError] = useState('');
  const [offlineVideos, setOfflineVideos] = useState<OfflineVideoMeta[]>([]);
  const localVidRef = useRef<HTMLInputElement | null>(null);
  const localVidUrlRef = useRef<string | null>(null);

  const refreshOfflineVideos = React.useCallback(async () => {
    const list = await listOfflineVideosFromIDB();
    setOfflineVideos(list);
  }, []);

  // 8-Step Drum Beat Maker
  const [beatGrid, setBeatGrid] = useState<boolean[][]>([
    [true, false, false, false, true, false, false, false],
    [false, false, true, false, false, false, true, false],
    [true, true, true, true, true, true, true, true],
    [false, false, false, false, false, false, true, false],
  ]);
  const [beatPlaying, setBeatPlaying] = useState(false);
  const [beatStep, setBeatStep] = useState(0);
  const [pianoEngine, setPianoEngine] = useState<'grand' | 'synth' | 'epiano' | 'organ'>('epiano');

  // Spin Wheel & CYOA & Kaleidoscope
  const [wheelChoice, setWheelChoice] = useState('');
  const [storyNode, setStoryNode] = useState(0);
  const zenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [newWatchTitle, setNewWatchTitle] = useState('');

  useEffect(() => {
    void refreshOfflineVideos();
  }, [refreshOfflineVideos]);

  useEffect(() => {
    const unsubscribe = subscribeAudioFocus('beat', () => setBeatPlaying(false));
    return () => {
      unsubscribe();
      if (localVidUrlRef.current) {
        URL.revokeObjectURL(localVidUrlRef.current);
        localVidUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (section !== 'cinema') {
      registerBackHandler('ent_subtab', () => setSection('cinema'));
    } else {
      unregisterBackHandler('ent_subtab');
    }
    return () => unregisterBackHandler('ent_subtab');
  }, [registerBackHandler, section, unregisterBackHandler]);

  useEffect(() => {
    if (activeVideo) {
      registerBackHandler('ent_active_video', () => setActiveVideo(null));
    } else {
      unregisterBackHandler('ent_active_video');
    }
    return () => unregisterBackHandler('ent_active_video');
  }, [activeVideo, registerBackHandler, unregisterBackHandler]);

  useEffect(() => {
    if (!beatPlaying) return;
    requestAudioFocus('beat');
    const drums: Array<'kick' | 'snare' | 'hihat' | 'clap'> = ['kick', 'snare', 'hihat', 'clap'];
    const id = setInterval(() => {
      setBeatStep((prev) => {
        const next = (prev + 1) % 8;
        beatGrid.forEach((row, rIdx) => {
          if (row[next]) SoundFX.playDrum(drums[rIdx]);
        });
        return next;
      });
    }, 190);
    return () => clearInterval(id);
  }, [beatGrid, beatPlaying]);

  // Neon Kaleidoscope Zen Canvas (only animates when culture tab active and tab visible)
  useEffect(() => {
    if (section !== 'culture') return;
    const canvas = zenCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let rafId = 0;
    let t = 0;
    const draw = () => {
      if (!document.hidden) {
        t += 0.015;
        ctx.fillStyle = 'rgba(6, 8, 15, 0.12)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const cx = canvas.width / 2;
        const cy = canvas.height / 2;
        for (let i = 0; i < 12; i++) {
          const ang = (i / 12) * Math.PI * 2 + t;
          const r = 40 + Math.sin(t * 2 + i) * 35;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, 4, 0, Math.PI * 2);
          ctx.fillStyle = i % 2 === 0 ? '#00F0FF' : '#F5B041';
          ctx.fill();
        }
      }
      rafId = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(rafId);
  }, [section]);

  const resolveAndPlayUrl = async (rawUrl: string) => {
    const safeUrl = sanitizeMediaUrl(rawUrl.trim());
    if (!safeUrl) {
      setVidError('Invalid or unsafe stream URL. Only http://, https://, or blob: video URLs are allowed.');
      return;
    }
    SoundFX.click();
    setSearchingVids(true);
    setVidError('');
    try {
      const resolved = await resolveUniversalMediaUrl(safeUrl);
      if (resolved && (resolved.primaryStreamUrl || resolved.embedUrl)) {
        const playSrc = resolved.primaryStreamUrl || resolved.embedUrl || safeUrl;
        setActiveVideo({
          src: playSrc,
          title: resolved.title || 'Resolved Stream',
          poster: resolved.thumbnail || undefined,
          embedUrl: resolved.embedUrl || undefined,
        });
        setVidResults((prev) => [
          {
            id: `resolved_${Date.now()}`,
            title: resolved.title || 'Universal Link Stream',
            channel: resolved.author || resolved.provider,
            thumbnail: resolved.thumbnail || '',
            streamUrl: playSrc,
            embedUrl: resolved.embedUrl || undefined,
            source: resolved.provider,
          },
          ...prev.filter((item) => item.streamUrl !== playSrc),
        ]);
        return;
      }
      if (isLikelyNonMediaWebpageUrl(safeUrl)) {
        setVidError(
          'This looks like a webpage URL rather than a direct media stream. Paste a direct .mp4, .m3u8 (HLS), .webm, .ogg, Cloudinary media URL, supported video link, or open a local video file.'
        );
        return;
      }
      setActiveVideo({ src: safeUrl, title: 'Direct Stream' });
    } catch {
      if (isLikelyNonMediaWebpageUrl(safeUrl)) {
        setVidError(
          'This looks like a webpage URL rather than a direct media stream. Direct media stream links (.mp4, .m3u8, .webm) or local files are supported.'
        );
      } else {
        setActiveVideo({ src: safeUrl, title: 'Direct Stream' });
      }
    } finally {
      setSearchingVids(false);
    }
  };

  const searchVideos = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    if (isHttpMediaUrl(trimmed)) {
      await resolveAndPlayUrl(trimmed);
      return;
    }
    SoundFX.click();
    setSearchingVids(true);
    setVidError('');
    try {
      const res = await fetchWithTimeout(`/api/media/video-search?q=${encodeURIComponent(trimmed)}`, {
        timeoutMs: 8500,
      });
      if (res.ok && isJsonResponse(res)) {
        const j = (await res.json()) as { videos: typeof vidResults };
        if (j.videos && j.videos.length > 0) {
          setVidResults(j.videos);
          if (!activeVideo && j.videos[0]) {
            setActiveVideo({
              src: j.videos[0].streamUrl,
              title: j.videos[0].title,
              poster: j.videos[0].thumbnail,
              embedUrl: j.videos[0].embedUrl,
            });
          }
          return;
        }
      }

      const { searchVideoMirrorsClient } = await import('../utils/streamingEngine');
      const mirrorVids = await searchVideoMirrorsClient(trimmed);
      if (mirrorVids.length > 0) {
        setVidResults(mirrorVids);
        if (!activeVideo) {
          setActiveVideo({
            src: mirrorVids[0].streamUrl,
            title: mirrorVids[0].title,
            poster: mirrorVids[0].thumbnail,
            embedUrl: mirrorVids[0].embedUrl,
          });
        }
      } else {
        setVidError('Could not reach video search mirrors right now. Try pasting a YouTube/TikTok/IG/Drive/.m3u8/MP4 URL or local file.');
      }
    } catch {
      setVidError('Video search timed out or offline. Paste a YouTube, TikTok, Drive, Dropbox, .m3u8, MP4 URL, or open a local video.');
    } finally {
      setSearchingVids(false);
    }
  };

  if (!vault) return null;

  const storyNodes = [
    {
      text: 'It is 05:30 AM in Shashemene. Fajr is complete. You have 90 undisturbed minutes before school.',
      choices: [
        { label: 'Tackle hardest Calculus set first', next: 1 },
        { label: 'Build a real IT security script', next: 2 },
      ],
    },
    {
      text: 'Momentum locks in! You solve 12 tough problems cleanly and earn +20 Focus XP.',
      choices: [{ label: 'Restart Scenario', next: 0 }],
    },
    {
      text: 'Your code compiles on the first test! You log the lesson in Cornell Notes.',
      choices: [{ label: 'Restart Scenario', next: 0 }],
    },
  ];

  const spinIdeas = ['20-Min Power Nap', 'Play 1 Round Penalty', 'Read 10 Pages', 'Make Tea for Mother', '15m Beat Maker', 'Review 10 Flashcards'];

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Cinema Video Studio & Entertainment Hub</h1>
          <p className="text-sm text-slate-400">Online/Local Cinema Video Player, 10 Arcade Games, Beat Maker, Digital Piano & Culture Lounge.</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'cinema', label: 'Cinema Video Player', icon: Film },
          { id: 'arcade', label: '10 Mini-Arcade Games', icon: Gamepad2 },
          { id: 'musiclab', label: 'Beat Maker & Piano', icon: Music },
          { id: 'culture', label: 'Football XI, Watchlist & Zen', icon: Trophy },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => { SoundFX.click(); setSection(t.id as typeof section); }}
              className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer transition ${
                section === t.id ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* SECTION 1: CINEMA VIDEO PLAYER & SEARCH */}
      {section === 'cinema' && (
        <div className="space-y-5">
          <div className="glass-panel rounded-2xl p-4 grid grid-cols-1 lg:grid-cols-2 gap-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                searchVideos(vidQuery);
              }}
              className="flex flex-wrap sm:flex-nowrap gap-2 min-w-0"
            >
              <div className="auth-input-row flex-1 min-w-0 !px-3 !min-h-[44px]">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={vidQuery}
                  onChange={(e) => setVidQuery(e.target.value)}
                  placeholder="Search lectures, tutorials, football highlights..."
                  className="auth-input !text-xs !py-2"
                />
              </div>
              <button
                type="submit"
                disabled={searchingVids}
                className="min-h-[44px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer shrink-0"
              >
                {searchingVids ? 'Searching...' : 'Search Video'}
              </button>
            </form>

            <div className="flex flex-wrap sm:flex-nowrap gap-2 min-w-0">
              <input
                type="text"
                value={vidUrlInput}
                onChange={(e) => setVidUrlInput(e.target.value)}
                placeholder="Paste YouTube, TikTok, IG, FB, X, Drive, Dropbox, .m3u8 or MP4 URL..."
                className="flex-1 min-w-[160px] min-h-[44px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
              <button
                type="button"
                disabled={searchingVids}
                onClick={() => {
                  const trimmed = vidUrlInput.trim();
                  if (!trimmed) return;
                  resolveAndPlayUrl(trimmed);
                }}
                className="min-h-[44px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer shrink-0 disabled:opacity-60"
              >
                {searchingVids ? 'Resolving...' : 'Stream URL'}
              </button>
              <button
                type="button"
                onClick={() => localVidRef.current?.click()}
                className="min-h-[44px] px-3.5 rounded-xl bg-white/10 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Upload className="w-4 h-4 text-[#00F0FF]" /> Local File
              </button>
              <input
                ref={localVidRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) {
                    if (localVidUrlRef.current) URL.revokeObjectURL(localVidUrlRef.current);
                    const url = URL.createObjectURL(f);
                    localVidUrlRef.current = url;
                    setActiveVideo({ src: url, title: f.name });
                  }
                }}
              />
            </div>
          </div>

          {vidError && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 px-4 py-2.5 text-xs text-amber-200">
              {vidError}
            </div>
          )}

          {activeVideo ? (
            <CinemaVideoPlayer
              src={activeVideo.src}
              title={activeVideo.title}
              poster={activeVideo.poster}
              fallbackEmbedUrl={activeVideo.embedUrl}
              onOfflineLibraryChanged={() => void refreshOfflineVideos()}
            />
          ) : (
            <div className="glass-panel rounded-2xl p-10 text-center text-sm text-slate-400">
              Search an online lecture/video above, paste a `.m3u8` / `.mp4` / `.webm` / Cloudinary / YouTube / Drive link, or open a local video file to launch the Cinema Video Player.
            </div>
          )}

          {offlineVideos.length > 0 && (
            <div className="glass-panel rounded-2xl p-4 space-y-3 border border-emerald-500/25">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display font-bold text-white text-sm flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-[#10B981]" />
                  Offline Cached Videos (HarunOfflineVideoDB · {offlineVideos.length})
                </h3>
                <span className="text-[11px] font-mono text-emerald-300">100% Offline Ready</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {offlineVideos.map((ov) => (
                  <div
                    key={ov.id}
                    className="p-3 rounded-xl bg-black/45 border border-white/10 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        SoundFX.click();
                        const rec = await getOfflineVideoRecord(ov.id);
                        if (!rec?.blob) return;
                        if (localVidUrlRef.current) URL.revokeObjectURL(localVidUrlRef.current);
                        const objUrl = URL.createObjectURL(rec.blob);
                        localVidUrlRef.current = objUrl;
                        setVidError('');
                        setActiveVideo({
                          src: objUrl,
                          title: rec.title,
                          poster: rec.poster,
                        });
                      }}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
                        <Play className="w-4 h-4 text-emerald-300" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{ov.title}</div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {formatVideoBytes(ov.bytes)} · {ov.savedAt.slice(0, 10)}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        SoundFX.click();
                        await deleteOfflineVideoFromIDB(ov.id);
                        void refreshOfflineVideos();
                      }}
                      aria-label={`Delete offline video ${ov.title}`}
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {vidResults.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {vidResults.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    SoundFX.click();
                    setActiveVideo({
                      src: v.streamUrl,
                      title: v.title,
                      poster: v.thumbnail,
                      embedUrl: v.embedUrl,
                    });
                  }}
                  className="glass-panel rounded-2xl p-3 text-left tactile-card flex items-center gap-3"
                >
                  <div className="w-20 h-14 rounded-xl overflow-hidden bg-slate-900 shrink-0 flex items-center justify-center">
                    {v.thumbnail ? (
                      <img src={v.thumbnail} alt={v.title} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    ) : (
                      <Play className="w-5 h-5 text-[#00F0FF]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white line-clamp-2">{v.title}</div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">{v.channel} · {v.source}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: 10 ARCADE GAMES */}
      {section === 'arcade' && <ArcadeStudio />}

      {/* SECTION 3: BEAT MAKER, PIANO & SOUNDBOARD */}
      {section === 'musiclab' && (
        <div className="space-y-6">
          {/* 8-Step Drum Beat Maker */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-white flex items-center gap-2">
                <Disc3 className="w-5 h-5 text-[#00F0FF]" /> 8-Step Web Audio Drum Beat Maker
              </h3>
              <button
                type="button"
                onClick={() => setBeatPlaying((p) => !p)}
                className={`min-h-[42px] px-5 rounded-xl font-bold text-xs cursor-pointer ${
                  beatPlaying ? 'bg-rose-500 text-white' : 'bg-[#00F0FF] text-slate-950'
                }`}
              >
                {beatPlaying ? 'Stop Loop' : 'Play Loop'}
              </button>
            </div>
            {(['Kick', 'Snare', 'Hi-Hat', 'Clap'] as const).map((rowLabel, rIdx) => (
              <div key={rowLabel} className="flex items-center gap-2">
                <span className="w-16 text-xs font-semibold text-slate-300">{rowLabel}</span>
                <div className="grid grid-cols-8 gap-1.5 flex-1">
                  {beatGrid[rIdx].map((active, cIdx) => (
                    <button
                      key={cIdx}
                      type="button"
                      onClick={() => {
                        SoundFX.click();
                        setBeatGrid((prev) =>
                          prev.map((r, ri) => (ri === rIdx ? r.map((v, ci) => (ci === cIdx ? !v : v)) : r))
                        );
                      }}
                      className={`h-10 rounded-lg border cursor-pointer transition ${
                        active ? 'bg-[#00F0FF] border-[#00F0FF]' : 'bg-white/5 border-white/10'
                      } ${beatPlaying && beatStep === cIdx ? 'ring-2 ring-[#F5B041]' : ''}`}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* 2-Octave Digital Piano */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display font-bold text-white">2-Octave Digital Piano</h3>
              <div className="flex gap-1.5">
                {(['epiano', 'grand', 'synth', 'organ'] as const).map((eng) => (
                  <button
                    key={eng}
                    type="button"
                    onClick={() => setPianoEngine(eng)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold capitalize cursor-pointer ${
                      pianoEngine === eng ? 'bg-[#F5B041] text-slate-950' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    {eng}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-7 sm:grid-cols-14 gap-1.5">
              {PIANO_NOTES.map((n) => (
                <button
                  key={n.label}
                  type="button"
                  onPointerDown={() => SoundFX.playPianoNote(n.freq, pianoEngine)}
                  className="h-24 rounded-xl bg-white/90 hover:bg-[#00F0FF] active:scale-95 text-slate-950 font-mono text-xs font-bold flex items-end justify-center pb-2 cursor-pointer transition"
                >
                  {n.label}
                </button>
              ))}
            </div>
          </div>

          {/* 12-Pad DJ Soundboard */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-white">12-Pad DJ Soundboard</h3>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {[
                { label: 'Sub Drop', fn: () => SoundFX.playDrum('kick') },
                { label: 'Crisp Snare', fn: () => SoundFX.playDrum('snare') },
                { label: 'Hi-Hat Tick', fn: () => SoundFX.playDrum('hihat') },
                { label: 'Club Clap', fn: () => SoundFX.playDrum('clap') },
                { label: 'Victory Chime', fn: () => SoundFX.chime() },
                { label: 'Laser Swoosh', fn: () => SoundFX.swoosh() },
                { label: 'C Chord', fn: () => { SoundFX.playPianoNote(261.6, 'synth'); SoundFX.playPianoNote(329.6, 'synth'); SoundFX.playPianoNote(392, 'synth'); } },
                { label: 'Am Chord', fn: () => { SoundFX.playPianoNote(220, 'epiano'); SoundFX.playPianoNote(261.6, 'epiano'); SoundFX.playPianoNote(329.6, 'epiano'); } },
                { label: 'F Chord', fn: () => { SoundFX.playPianoNote(349.2, 'grand'); SoundFX.playPianoNote(440, 'grand'); } },
                { label: 'G Chord', fn: () => { SoundFX.playPianoNote(392, 'grand'); SoundFX.playPianoNote(493.8, 'grand'); } },
                { label: 'Vault Lock', fn: () => SoundFX.lock() },
                { label: 'UI Click', fn: () => SoundFX.click() },
              ].map((pad) => (
                <button
                  key={pad.label}
                  type="button"
                  onPointerDown={pad.fn}
                  className="min-h-[56px] rounded-xl bg-white/5 hover:bg-[#00F0FF]/20 border border-white/15 text-xs font-semibold text-white cursor-pointer active:scale-95 transition"
                >
                  {pad.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: FOOTBALL MATCHDAY HUB, DREAM XI, WATCHLIST, ZEN & SPIN WHEEL */}
      {section === 'culture' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <FootballMatchdayHub
            onLaunchStreamInCinema={(streamUrl, matchTitle) => {
              setVidError('');
              setVidUrlInput(streamUrl);
              setActiveVideo({ src: streamUrl, title: matchTitle });
              setSection('cinema');
            }}
          />

          {/* Brain-Break Spin Wheel & CYOA */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-white">Brain-Break Spin Wheel</h3>
              <button
                type="button"
                onClick={() => {
                  SoundFX.chime();
                  setWheelChoice(spinIdeas[Math.floor(Math.random() * spinIdeas.length)]);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Spin Break
              </button>
            </div>
            {wheelChoice && (
              <div className="p-3 rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/30 text-sm font-bold text-[#00F0FF]">
                Chosen Break: {wheelChoice}
              </div>
            )}
            <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-2">
              <div className="text-xs font-semibold text-[#F5B041]">Interactive Mini-Story</div>
              <p className="text-xs text-slate-200">{storyNodes[storyNode].text}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                {storyNodes[storyNode].choices.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => setStoryNode(c.next)}
                    className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs text-white cursor-pointer"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Neon Kaleidoscope Zen Canvas */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-white">Neon Kaleidoscope Zen Canvas</h3>
            <canvas ref={zenCanvasRef} width={440} height={180} className="w-full h-44 rounded-xl bg-[#06080F] border border-white/10" />
          </div>

          {/* Watchlist & Reading Lounge */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-white">Movies, Series & Books Watchlist</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newWatchTitle.trim()) return;
                updateVault((prev) => ({
                  ...prev,
                  watchlist: [
                    { id: `w_${Date.now()}`, title: newWatchTitle.trim(), type: 'Movie', status: 'Queued', rating: 5, notes: '' },
                    ...prev.watchlist,
                  ],
                }));
                setNewWatchTitle('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newWatchTitle}
                onChange={(e) => setNewWatchTitle(e.target.value)}
                placeholder="Add movie, series, game, or book..."
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
              <button type="submit" className="min-h-[42px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer">
                Add
              </button>
            </form>
            <div className="space-y-2 max-h-44 overflow-y-auto">
              {vault.watchlist.map((w) => (
                <div key={w.id} className="p-2.5 rounded-xl bg-black/30 border border-white/10 flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">{w.title}</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateVault((prev) => ({
                        ...prev,
                        watchlist: prev.watchlist.map((x) =>
                          x.id === w.id
                            ? { ...x, status: x.status === 'Queued' ? 'Watching' : x.status === 'Watching' ? 'Finished' : 'Queued' }
                            : x
                        ),
                      }))
                    }
                    className="px-2.5 py-1 rounded-lg bg-white/10 text-[#00F0FF] cursor-pointer"
                  >
                    {w.status}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
