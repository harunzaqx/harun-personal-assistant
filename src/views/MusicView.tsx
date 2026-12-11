import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  FolderOpen,
  ListPlus,
  Mic,
  MicOff,
  Music2,
  Play,
  Plus,
  Search,
  Sparkles,
  Subtitles,
  X,
} from 'lucide-react';
import { useMusic } from '../context/MusicContext';
import { useVault } from '../context/VaultContext';
import { TrackItem } from '../types/vault';
import { SoundFX } from '../utils/soundfx';
import { getOfflineTrackSignature, parseOfflineTrackMeta } from '../utils/offlineLyrics';
import { fetchWithTimeout } from '../utils/safeWeb';
import { isJsonResponse } from '../utils/localAuth';

export const MusicView: React.FC = () => {
  const { vault, updateVault, incrementUpload, decrementUpload } = useVault();
  const {
    playTrack,
    playNextInQueue,
    addToQueue,
    queue,
    setDeckExpanded,
    fetchLyricsForTrack,
    searchAndSaveLyricsForTrack,
    saveTrackLyricsToVault,
  } = useMusic();

  const [query, setQuery] = useState('');
  const [correctedNote, setCorrectedNote] = useState('');
  const [results, setResults] = useState<TrackItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [localTracks, setLocalTracks] = useState<TrackItem[]>([]);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [tab, setTab] = useState<'discover' | 'local' | 'playlists' | 'favorites'>('discover');

  // Batch Offline Auto-Lyrics Search State
  const [batchProgress, setBatchProgress] = useState<{
    running: boolean;
    current: number;
    total: number;
    found: number;
    statusText: string;
  }>({ running: false, current: 0, total: 0, found: 0, statusText: '' });
  const batchCancelRef = useRef(false);

  // Manual Search / Edit Lyrics Modal State
  const [editingTrack, setEditingTrack] = useState<TrackItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editLang, setEditLang] = useState<'auto' | 'en' | 'am' | 'om'>('auto');
  const [editLyricsText, setEditLyricsText] = useState('');
  const [modalSearching, setModalSearching] = useState(false);
  const [modalNotice, setModalNotice] = useState('');

  // Sound Search (Microphone Song Identifier)
  const [listening, setListening] = useState(false);
  const [heardTranscript, setHeardTranscript] = useState('');
  const micCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micRecRef = useRef<{ stop?: () => void } | null>(null);
  const micRafRef = useRef<number>(0);
  const localBlobUrlsRef = useRef<string[]>([]);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const stopSoundSearchResources = () => {
    cancelAnimationFrame(micRafRef.current);
    try {
      micRecRef.current?.stop?.();
    } catch {
      // ignore
    }
    micRecRef.current = null;
    micStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    micStreamRef.current = null;
    if (micCtxRef.current) {
      micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      batchCancelRef.current = true;
      stopSoundSearchResources();
      localBlobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      localBlobUrlsRef.current = [];
    };
  }, []);

  const runSearch = async (searchText: string) => {
    const q = searchText.trim();
    if (!q) return;
    SoundFX.click();
    setSearching(true);
    setCorrectedNote('');

    let finalQuery = q;
    try {
      const fixRes = await fetchWithTimeout('/api/ai/fix-query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
        timeoutMs: 5000,
      });
      if (fixRes.ok && isJsonResponse(fixRes)) {
        const fixData = (await fixRes.json()) as { corrected?: string; changed?: boolean };
        if (fixData.corrected && fixData.changed) {
          finalQuery = fixData.corrected;
          setCorrectedNote(`Showing results for: ${finalQuery}`);
        }
      }
    } catch {
      // ignore offline or timeout
    }

    try {
      const res = await fetchWithTimeout(`/api/media/music-search?q=${encodeURIComponent(finalQuery)}`, {
        timeoutMs: 8500,
      });
      if (res.ok && isJsonResponse(res)) {
        const data = (await res.json()) as { tracks: TrackItem[] };
        setResults(data.tracks || []);
        return;
      }

      // Direct CORS fallback via Audius Discovery when deployed on static hosting (e.g. Vercel)
      const audRes = await fetchWithTimeout(
        `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(finalQuery)}&app_name=HarunPersonalAssistant`,
        { timeoutMs: 8000 }
      );
      if (audRes.ok && isJsonResponse(audRes)) {
        const audData = (await audRes.json()) as {
          data?: Array<{
            id: string;
            title?: string;
            user?: { name?: string };
            duration?: number;
            artwork?: { '480x480'?: string; '150x150'?: string };
          }>;
        };
        const mapped: TrackItem[] = (audData.data || []).slice(0, 20).map((item) => ({
          id: `aud_${item.id}`,
          title: item.title || 'Untitled Track',
          artist: item.user?.name || 'Independent Artist',
          duration: item.duration || 0,
          artwork: item.artwork?.['480x480'] || item.artwork?.['150x150'] || '',
          streamUrl: `https://discoveryprovider.audius.co/v1/tracks/${item.id}/stream?app_name=HarunPersonalAssistant`,
          source: 'Audius Direct',
        }));
        setResults(mapped);
      }
    } catch {
      // offline safe exit
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (results.length === 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      runSearch('Lo-Fi Study Beats');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleBulkFolderImport = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    incrementUpload();
    try {
      const imported: TrackItem[] = [];
      Array.from(files).forEach((file) => {
        if (!file.type.startsWith('audio/') && !/\.(mp3|m4a|wav|ogg|flac|aac|opus|wma)$/i.test(file.name)) return;
        const meta = parseOfflineTrackMeta(file.name);
        const blobUrl = URL.createObjectURL(file);
        localBlobUrlsRef.current.push(blobUrl);
        imported.push({
          id: `local_${file.name}_${file.size}`,
          title: meta.title,
          artist: meta.artist,
          duration: 0,
          artwork: '',
          streamUrl: blobUrl,
          source: 'Local Device Audio',
          isLocal: true,
          signature: meta.signature,
        });
      });

      setLocalTracks((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const fresh = imported.filter((t) => !existingIds.has(t.id));
        return [...fresh, ...prev];
      });
      setTab('local');
      SoundFX.chime();
    } finally {
      decrementUpload();
    }
  };

  const handleBatchAutoFetchLyrics = async () => {
    if (!vault || localTracks.length === 0) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setBatchProgress({
        running: false,
        current: 0,
        total: 0,
        found: 0,
        statusText: 'You are currently offline. Connect briefly to fetch and cache lyrics for offline playback.',
      });
      return;
    }
    if (vault.settings.performanceMode === 'low-data') {
      setBatchProgress({
        running: false,
        current: 0,
        total: 0,
        found: 0,
        statusText: 'Low-Data Field Mode is enabled. Switch Performance Mode in Customizer or use Search / Edit per song.',
      });
      return;
    }

    const lyricsMap = vault.entertainment?.offlineLyricsMap || {};
    const pendingTracks = localTracks.filter((t) => {
      const sig = t.signature || getOfflineTrackSignature(t.artist, t.title);
      const cached = lyricsMap[sig];
      return !cached || (!cached.syncedLyrics && !cached.plainLyrics);
    });

    if (pendingTracks.length === 0) {
      setBatchProgress({
        running: false,
        current: localTracks.length,
        total: localTracks.length,
        found: localTracks.length,
        statusText: 'All imported offline songs already have cached lyrics in your encrypted vault!',
      });
      return;
    }

    SoundFX.click();
    batchCancelRef.current = false;
    incrementUpload(); // Keeps session alive during batch lyrics fetch
    let foundCount = 0;

    try {
      for (let i = 0; i < pendingTracks.length; i++) {
        if (batchCancelRef.current) {
          setBatchProgress({
            running: false,
            current: i,
            total: pendingTracks.length,
            found: foundCount,
            statusText: `Paused after ${i} / ${pendingTracks.length} songs (${foundCount} saved).`,
          });
          return;
        }
        const tr = pendingTracks[i];
        setBatchProgress({
          running: true,
          current: i + 1,
          total: pendingTracks.length,
          found: foundCount,
          statusText: `Searching lyrics ${i + 1} / ${pendingTracks.length}: ${tr.title}`,
        });

        const res = await searchAndSaveLyricsForTrack(tr);
        if (res.found) foundCount += 1;
      }

      SoundFX.chime();
      setBatchProgress({
        running: false,
        current: pendingTracks.length,
        total: pendingTracks.length,
        found: foundCount,
        statusText: `Completed: cached lyrics for ${foundCount} of ${pendingTracks.length} offline songs into your encrypted vault.`,
      });
    } finally {
      decrementUpload();
    }
  };

  const openLyricsModal = (track: TrackItem) => {
    SoundFX.click();
    const sig = track.signature || getOfflineTrackSignature(track.artist, track.title);
    const cached = vault?.entertainment?.offlineLyricsMap?.[sig];
    setEditingTrack(track);
    setEditTitle(track.title);
    setEditArtist(track.artist === 'Local Library' ? '' : track.artist);
    setEditLang('auto');
    setEditLyricsText(cached?.syncedLyrics || cached?.plainLyrics || track.lrcLyrics || '');
    setModalNotice(cached ? `Loaded from Vault (${cached.source || 'Cached'})` : '');
  };

  const handleModalOnlineSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTrack) return;
    SoundFX.click();
    setModalSearching(true);
    setModalNotice('');
    try {
      const res = await searchAndSaveLyricsForTrack(editingTrack, editTitle, editArtist, editLang);
      if (res.found) {
        setEditLyricsText(res.syncedLyrics || res.plainLyrics);
        setModalNotice(`Found via ${res.source} and cached to encrypted vault!`);
        SoundFX.chime();
      } else {
        setModalNotice('No exact match found online. You can adjust the title/artist or paste LRC/plain lyrics below.');
      }
    } finally {
      setModalSearching(false);
    }
  };

  const handleSaveModalLyrics = () => {
    if (!editingTrack) return;
    SoundFX.chime();
    const raw = editLyricsText.trim();
    const hasTimestamps = /\[\d{1,2}:\d{2}/.test(raw);
    saveTrackLyricsToVault(
      editingTrack,
      hasTimestamps ? raw : '',
      hasTimestamps ? '' : raw,
      'Manual Vault Edit'
    );
    setModalNotice('Lyrics saved to your encrypted vault for 100% offline playback!');
  };

  const handleDownloadTrack = async (t: TrackItem) => {
    incrementUpload();
    SoundFX.click();
    try {
      const res = await fetchWithTimeout(t.streamUrl, { timeoutMs: 25000 });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${t.artist} - ${t.title}.mp3`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore timeout/network error
    } finally {
      decrementUpload();
    }
  };

  const startSoundSearch = async () => {
    if (listening) {
      stopSoundSearchResources();
      setListening(false);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setHeardTranscript('Microphone access is unavailable in this browser.');
      return;
    }
    SoundFX.click();
    setHeardTranscript('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      setListening(true);

      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        micCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);

        const draw = () => {
          if (!micStreamRef.current) return;
          if (!document.hidden) {
            const canvas = micCanvasRef.current;
            if (canvas) {
              const c = canvas.getContext('2d');
              if (c) {
                analyser.getByteFrequencyData(buf);
                c.clearRect(0, 0, canvas.width, canvas.height);
                const bw = canvas.width / buf.length;
                buf.forEach((v, i) => {
                  const h = (v / 255) * canvas.height;
                  c.fillStyle = i % 2 === 0 ? '#00F0FF' : '#F5B041';
                  c.fillRect(i * bw, canvas.height - h, bw - 2, h);
                });
              }
            }
          }
          micRafRef.current = requestAnimationFrame(draw);
        };
        draw();
      }

      const SR =
        (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
          .SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
      if (SR) {
        const rec = new SR();
        micRecRef.current = rec;
        rec.lang = 'en-US';
        rec.interimResults = true;
        rec.onresult = (ev: any) => {
          const text = Array.from(ev.results)
            .map((r: any) => r[0].transcript)
            .join(' ');
          setHeardTranscript(text);
          if (ev.results[0]?.isFinal) {
            setQuery(text);
            runSearch(text);
            stopSoundSearchResources();
            setListening(false);
          }
        };
        rec.onerror = () => {};
        rec.start();
      }
    } catch {
      stopSoundSearchResources();
      setListening(false);
    }
  };

  if (!vault) return null;

  const offlineLyricsMap = vault.entertainment?.offlineLyricsMap || {};
  const totalVaultLyricsCount = Object.keys(offlineLyricsMap).length;

  const favoriteTracks = [
    ...results,
    ...localTracks,
    ...vault.playlists.flatMap((p) => p.tracks),
  ].filter((t, idx, arr) => vault.favoriteTrackIds.includes(t.id) && arr.findIndex((x) => x.id === t.id) === idx);

  const visibleTracks = tab === 'discover' ? results : tab === 'local' ? localTracks : favoriteTracks;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-white">Studio Music Player &amp; Multi-Node Streamer</h1>
          <p className="text-sm text-slate-400">
            Full-track Audius, Archive &amp; Piped search (English, አማርኛ, Afaan Oromo) + Offline Folder Library with Synced Lyrics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={startSoundSearch}
            className={`min-h-[44px] px-4 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
              listening ? 'bg-rose-500 text-white' : 'bg-[#F5B041]/15 border border-[#F5B041]/40 text-[#F5B041]'
            }`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            {listening ? 'Stop Sound Search' : 'Sound Search (Mic)'}
          </button>
          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4 text-[#00F0FF]" />
            Import Music Folder
          </button>
          <input
            ref={folderInputRef}
            type="file"
            multiple
            accept="audio/*"
            webkitdirectory=""
            className="hidden"
            onChange={(e) => handleBulkFolderImport(e.target.files)}
          />
        </div>
      </div>

      {/* Sound Search Visualizer Panel */}
      {listening && (
        <div className="glass-panel rounded-2xl p-4 border border-[#00F0FF]/40 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#00F0FF] font-semibold">
            <span>Listening for melody / lyrics nearby...</span>
            <span className="truncate">{heardTranscript || 'Speak or play music near mic'}</span>
          </div>
          <canvas ref={micCanvasRef} width={600} height={60} className="w-full h-14 rounded-xl bg-black/50" />
        </div>
      )}

      {/* Search Bar (clean flex row, zero absolute overlap) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSearch(query);
        }}
        className="glass-panel rounded-2xl p-3 flex flex-col sm:flex-row gap-2.5"
      >
        <div className="auth-input-row flex-1">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search songs, artists, Amharic (አማርኛ), Afaan Oromo, or partial lyrics..."
            className="w-full min-w-0 min-h-[44px] bg-transparent border-none text-sm text-white focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={searching}
          className="min-h-[44px] px-6 rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950 font-bold text-xs cursor-pointer whitespace-nowrap"
        >
          {searching ? 'Searching Nodes...' : 'Search Full Tracks'}
        </button>
      </form>

      {correctedNote && (
        <div className="flex items-center gap-2 text-xs text-[#00F0FF] px-1">
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{correctedNote}</span>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'discover', label: `Online Results (${results.length})` },
          { id: 'local', label: `Local Folder (${localTracks.length})` },
          { id: 'playlists', label: `Playlists (${vault.playlists.length})` },
          { id: 'favorites', label: `Favorites (${favoriteTracks.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold cursor-pointer transition ${
              tab === t.id ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* OFFLINE LIBRARY AUTO-LYRICS ENGINE HEADER */}
      {tab === 'local' && (
        <div className="glass-panel rounded-2xl p-4 border border-[#00F0FF]/25 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-display font-bold text-white flex items-center gap-2">
                <Subtitles className="w-4 h-4 text-[#F5B041] shrink-0" />
                Offline Library &amp; Auto-Synced Vault Lyrics
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Filenames are cleaned automatically (EN / አማርኛ / Afaan Oromo). Saved lyrics play 100% offline from your encrypted vault ({totalVaultLyricsCount} cached).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {batchProgress.running ? (
                <button
                  type="button"
                  onClick={() => {
                    batchCancelRef.current = true;
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 font-bold text-xs cursor-pointer"
                >
                  Stop ({batchProgress.current}/{batchProgress.total})
                </button>
              ) : (
                <button
                  type="button"
                  disabled={localTracks.length === 0}
                  onClick={handleBatchAutoFetchLyrics}
                  className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-[#F5B041] to-[#D97706] text-slate-950 font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-40"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  Auto-Search Lyrics for All Offline Songs
                </button>
              )}
            </div>
          </div>

          {batchProgress.statusText && (
            <div className="p-3 rounded-xl bg-black/50 border border-white/10 text-xs text-[#00F0FF] flex items-center justify-between gap-2">
              <span className="min-w-0 break-words">{batchProgress.statusText}</span>
              {batchProgress.running && (
                <span className="font-mono shrink-0 text-[#F5B041]">
                  {batchProgress.current} / {batchProgress.total}
                </span>
              )}
            </div>
          )}

          {localTracks.length === 0 && (
            <div className="p-4 rounded-xl bg-black/35 border border-dashed border-white/15 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-3">
              <span>Import an entire folder of MP3/M4A/WAV songs from your phone or PC to clean tags and auto-cache synced lyrics.</span>
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="min-h-[44px] px-4 rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF] font-semibold cursor-pointer"
              >
                Choose Music Folder
              </button>
            </div>
          )}
        </div>
      )}

      {/* TRACK LISTINGS */}
      {(tab === 'discover' || tab === 'local' || tab === 'favorites') && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visibleTracks.map((track, _, list) => {
            const sig = track.signature || getOfflineTrackSignature(track.artist, track.title);
            const cachedLyric = offlineLyricsMap[sig];
            const hasSynced = Boolean(cachedLyric?.syncedLyrics);
            const hasPlain = Boolean(cachedLyric?.plainLyrics);

            return (
              <div
                key={track.id}
                className="glass-panel rounded-2xl p-3.5 flex flex-wrap sm:flex-nowrap items-center gap-3 tactile-card min-w-0"
                onClick={() => playTrack(track, list)}
              >
                <div className="w-14 h-14 rounded-xl overflow-hidden bg-slate-900 border border-white/10 shrink-0 flex items-center justify-center">
                  {track.artwork ? (
                    <img
                      src={track.artwork}
                      alt={track.title}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <Music2 className="w-6 h-6 text-[#00F0FF]" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-white truncate">{track.title}</div>
                  <div className="text-xs text-slate-400 truncate">
                    {track.artist} · {track.source}
                  </div>
                  {(hasSynced || hasPlain) && (
                    <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{hasSynced ? 'Synced LRC Saved' : 'Lyrics Cached'}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    title="Play Now"
                    onClick={() => playTrack(track, list)}
                    className="min-w-[44px] min-h-[44px] rounded-xl bg-[#00F0FF]/15 text-[#00F0FF] hover:bg-[#00F0FF] hover:text-slate-950 flex items-center justify-center cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Play Next"
                    onClick={() => playNextInQueue(track)}
                    className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/15 text-slate-300 flex items-center justify-center cursor-pointer"
                  >
                    <ListPlus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="View Synced Lyrics"
                    onClick={() => {
                      playTrack(track, list);
                      fetchLyricsForTrack(track);
                      setDeckExpanded(true);
                    }}
                    className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/15 text-[#F5B041] flex items-center justify-center cursor-pointer"
                  >
                    <Subtitles className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Search / Edit Lyrics"
                    onClick={() => openLyricsModal(track)}
                    className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/15 text-slate-200 flex items-center justify-center cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  {!track.isLocal && (
                    <button
                      type="button"
                      title="Download Audio"
                      onClick={() => handleDownloadTrack(track)}
                      className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/15 text-emerald-400 flex items-center justify-center cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* PLAYLISTS TAB */}
      {tab === 'playlists' && (
        <div className="space-y-4">
          <div className="glass-panel rounded-2xl p-4 flex flex-wrap gap-2">
            <input
              type="text"
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              placeholder="New playlist name (or save current queue)..."
              className="flex-1 min-w-[200px] min-h-[44px] px-4 rounded-xl bg-black/50 border border-white/15 text-sm text-white"
            />
            <button
              type="button"
              onClick={() => {
                if (!newPlaylistName.trim()) return;
                SoundFX.chime();
                updateVault((prev) => ({
                  ...prev,
                  playlists: [
                    ...prev.playlists,
                    { id: `pl_${Date.now()}`, name: newPlaylistName.trim(), tracks: [...queue] },
                  ],
                }));
                setNewPlaylistName('');
              }}
              className="min-h-[44px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Save Queue as Playlist
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {vault.playlists.map((pl) => (
              <div key={pl.id} className="glass-panel rounded-2xl p-4 space-y-3 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-display font-bold text-white truncate">{pl.name}</div>
                    <div className="text-xs text-slate-400">{pl.tracks.length} tracks</div>
                  </div>
                  {pl.tracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => playTrack(pl.tracks[0], pl.tracks)}
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer shrink-0"
                    >
                      Play All
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  {pl.tracks.slice(0, 4).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => playTrack(t, pl.tracks)}
                      className="w-full text-left text-xs text-slate-300 hover:text-[#00F0FF] truncate block cursor-pointer py-1"
                    >
                      ♪ {t.title} — {t.artist}
                    </button>
                  ))}
                  {queue.length > 0 && (
                    <button type="button" onClick={() => addToQueue(queue[0])} className="hidden" />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MANUAL SEARCH / EDIT LYRICS MODAL */}
      {editingTrack && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="lyrics-modal-title"
          className="auth-modal-overlay"
        >
          <div className="auth-card glass-panel rounded-3xl p-5 sm:p-6 shadow-2xl border border-[#00F0FF]/30 max-w-lg">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="min-w-0">
                <h2 id="lyrics-modal-title" className="font-display text-lg font-bold text-white truncate">
                  Search &amp; Edit Offline Lyrics
                </h2>
                <p className="text-xs text-slate-400 truncate">
                  {editingTrack.title} · {editingTrack.artist}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTrack(null)}
                aria-label="Close lyrics editor"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center text-white shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {modalNotice && (
              <div className="mb-4 p-3 rounded-xl bg-[#00F0FF]/12 border border-[#00F0FF]/30 text-xs text-[#00F0FF]">
                {modalNotice}
              </div>
            )}

            <form onSubmit={handleModalOnlineSearch} className="space-y-3 mb-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="auth-field !mb-0">
                  <label className="auth-label">Song Title Query</label>
                  <div className="auth-input-row">
                    <input
                      type="text"
                      required
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="auth-input"
                    />
                  </div>
                </div>
                <div className="auth-field !mb-0">
                  <label className="auth-label">Artist Name (Optional)</label>
                  <div className="auth-input-row">
                    <input
                      type="text"
                      value={editArtist}
                      onChange={(e) => setEditArtist(e.target.value)}
                      placeholder="e.g. Teddy Afro, Hachalu..."
                      className="auth-input"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'auto', label: 'Auto' },
                    { id: 'en', label: 'English' },
                    { id: 'am', label: 'አማርኛ' },
                    { id: 'om', label: 'Afaan Oromo' },
                  ].map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setEditLang(l.id as typeof editLang)}
                      className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                        editLang === l.id ? 'bg-[#F5B041] text-slate-950' : 'bg-white/5 text-slate-300'
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
                <button
                  type="submit"
                  disabled={modalSearching}
                  className="min-h-[44px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Search className="w-4 h-4" />
                  {modalSearching ? 'Searching...' : 'Search Online Lyrics'}
                </button>
              </div>
            </form>

            <div className="auth-field">
              <label className="auth-label">Synced LRC ([mm:ss.xx]) or Plain Lyrics</label>
              <textarea
                rows={8}
                value={editLyricsText}
                onChange={(e) => setEditLyricsText(e.target.value)}
                placeholder={'[00:12.40] Paste or edit synced LRC lines...\n[00:18.10] Works offline in English, አማርኛ, and Afaan Oromo.'}
                className="auth-textarea font-mono text-xs min-h-[180px]"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSaveModalLyrics}
                className="auth-btn flex-1 min-w-[200px] rounded-xl bg-gradient-to-r from-[#10B981] to-[#059669] text-slate-950 font-bold px-4"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Save Lyrics to Encrypted Vault
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingTrack(null);
                }}
                className="auth-btn rounded-xl bg-white/10 text-white font-semibold px-4"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
