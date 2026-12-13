import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Cloud,
  Download,
  Edit3,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  ListPlus,
  Mic,
  MicOff,
  Music2,
  Play,
  Plus,
  Quote,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useMusic } from '../context/MusicContext';
import { useVault } from '../context/VaultContext';
import { TrackItem } from '../types/vault';
import { SoundFX } from '../utils/soundfx';
import { requestAudioFocus } from '../utils/audioCoordinator';
import { getOfflineTrackSignature, parseOfflineTrackMeta } from '../utils/offlineLyrics';
import { fetchWithTimeout, isJsonResponse, safeStorageGet } from '../utils/safeWeb';
import { formatBytesCompact } from '../utils/offlineAudioDB';
import { tokenizeLyricsForSongbook } from '../utils/lyricsEngine';
import { compressArtworkFileToDataUrl } from '../utils/musicArtwork';
import { sanitizePlainText } from '../utils/sanitize';

export const MusicView: React.FC = () => {
  const {
    vault,
    updateVault,
    incrementUpload,
    decrementUpload,
    registerBackHandler,
    unregisterBackHandler,
  } = useVault();
  const {
    playTrack,
    playNextInQueue,
    addToQueue,
    queue,
    setDeckExpanded,
    fetchLyricsForTrack,
    searchAndSaveLyricsForTrack,
    saveTrackLyricsToVault,
    localTracks,
    offlineTracksMeta,
    offlineStorageMb,
    offlineLoading,
    importOfflineFiles,
    importSingleOfflineTrack,
    removeOfflineTrack,
    refreshTrackArtwork,
    saveTrackArtwork,
  } = useMusic();

  const [query, setQuery] = useState('');
  const [correctedNote, setCorrectedNote] = useState('');
  const [results, setResults] = useState<TrackItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [localFilter, setLocalFilter] = useState('');
  const [importNotice, setImportNotice] = useState('');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [tab, setTab] = useState<'discover' | 'local' | 'playlists' | 'favorites' | 'songbook'>('discover');

  // Songbook & Karaoke Reader State
  const [songbookFilter, setSongbookFilter] = useState('');
  const [selectedSongbookSig, setSelectedSongbookSig] = useState<string>('');
  const [pickedWord, setPickedWord] = useState<{ word: string; line: string; detectedLang: 'en' | 'am' | 'om' } | null>(null);
  const [vocabEn, setVocabEn] = useState('');
  const [vocabOm, setVocabOm] = useState('');
  const [vocabAm, setVocabAm] = useState('');
  const [songbookToast, setSongbookToast] = useState('');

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
  const [editArtworkPreview, setEditArtworkPreview] = useState('');
  const [artRefreshing, setArtRefreshing] = useState(false);
  const [failedArtIds, setFailedArtIds] = useState<Record<string, boolean>>({});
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
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const singleInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  // Single Music File Quick-Edit Import Modal State (v7)
  const [pendingSingleFile, setPendingSingleFile] = useState<File | null>(null);
  const [singleTitle, setSingleTitle] = useState('');
  const [singleArtist, setSingleArtist] = useState('');
  const [singleLang, setSingleLang] = useState<'auto' | 'en' | 'am' | 'om'>('auto');
  const [singlePlaylistId, setSinglePlaylistId] = useState('');
  const [singleSaving, setSingleSaving] = useState(false);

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
    };
  }, []);

  useEffect(() => {
    if (editingTrack) {
      registerBackHandler('music_lyrics_modal', () => setEditingTrack(null));
    } else {
      unregisterBackHandler('music_lyrics_modal');
    }
    return () => unregisterBackHandler('music_lyrics_modal');
  }, [editingTrack, registerBackHandler, unregisterBackHandler]);

  useEffect(() => {
    if (pendingSingleFile) {
      registerBackHandler('v7_single_song_modal', () => {
        if (!singleSaving) setPendingSingleFile(null);
      });
    } else {
      unregisterBackHandler('v7_single_song_modal');
    }
    return () => unregisterBackHandler('v7_single_song_modal');
  }, [pendingSingleFile, registerBackHandler, singleSaving, unregisterBackHandler]);

  useEffect(() => {
    if (tab !== 'discover') {
      registerBackHandler('music_subtab', () => setTab('discover'));
    } else {
      unregisterBackHandler('music_subtab');
    }
    return () => unregisterBackHandler('music_subtab');
  }, [registerBackHandler, tab, unregisterBackHandler]);

  const runSearch = async (searchText: string) => {
    const q = searchText.trim();
    if (!q) return;
    SoundFX.click();
    setSearching(true);
    setCorrectedNote('');

    try {
      const { isHttpMediaUrl, resolveUniversalMediaUrl } = await import('../utils/streamingEngine');
      if (isHttpMediaUrl(q)) {
        const resolved = await resolveUniversalMediaUrl(q);
        if (resolved && (resolved.audioUrl || resolved.primaryStreamUrl || resolved.embedUrl)) {
          const resolvedTrack: TrackItem = {
            id: `url_${Date.now()}`,
            title: resolved.title || 'Resolved Audio Stream',
            artist: resolved.author || resolved.provider,
            duration: 210,
            artwork: resolved.thumbnail || '',
            streamUrl: resolved.audioUrl || resolved.primaryStreamUrl || resolved.embedUrl || q,
            embedUrl: resolved.embedUrl || undefined,
            source: `${resolved.provider} Direct`,
          };
          setResults((prev) => [resolvedTrack, ...prev]);
          setCorrectedNote(`Resolved link via ${resolved.provider}`);
          playTrack(resolvedTrack);
          setSearching(false);
          return;
        }
      }
    } catch {
      // fall through to standard music search
    }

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
        const data = (await res.json()) as { tracks?: TrackItem[] };
        if (Array.isArray(data.tracks) && data.tracks.length > 0) {
          setResults(data.tracks);
          return;
        }
      }

      const { searchAudioMirrorsClient } = await import('../utils/streamingEngine');
      const tracks = await searchAudioMirrorsClient(finalQuery);
      setResults(tracks);
    } catch {
      try {
        const { searchAudioMirrorsClient } = await import('../utils/streamingEngine');
        const tracks = await searchAudioMirrorsClient(finalQuery);
        if (tracks.length > 0) setResults(tracks);
      } catch {
        // offline safe exit
      }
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

  const handleBulkFolderImport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    incrementUpload();
    setImportNotice('');
    try {
      const count = await importOfflineFiles(files);
      setTab('local');
      if (count > 0) {
        SoundFX.chime();
        setImportNotice(`Saved ${count} song(s) permanently to Offline IndexedDB Storage.`);
      } else {
        setImportNotice('No supported audio files (.mp3, .m4a, .wav, .ogg, .flac) found in selection.');
      }
    } catch (err) {
      setImportNotice(
        err instanceof Error && err.message ? err.message : 'Failed to save one or more audio files into offline storage.'
      );
    } finally {
      decrementUpload();
    }
  };

  const handleOpenSingleSongPicker = (file: File | null) => {
    if (!file) return;
    SoundFX.click();
    const parsed = parseOfflineTrackMeta(file.name);
    setPendingSingleFile(file);
    setSingleTitle(parsed.title);
    setSingleArtist(parsed.artist === 'Local Library' ? '' : parsed.artist);
    setSingleLang('auto');
    setSinglePlaylistId('');
  };

  const handleConfirmSingleImport = async (playImmediately: boolean) => {
    if (!pendingSingleFile || singleSaving) return;
    SoundFX.chime();
    setSingleSaving(true);
    incrementUpload();
    try {
      const savedTrack = await importSingleOfflineTrack(pendingSingleFile, {
        title: singleTitle.trim() || pendingSingleFile.name,
        artist: singleArtist.trim() || 'Local Library',
        folderName: 'Single Track Vault',
        playlistId: singlePlaylistId || undefined,
      });

      if (!savedTrack) {
        setImportNotice('Unsupported audio file format. Please choose MP3, M4A, WAV, OGG, or FLAC.');
        setPendingSingleFile(null);
        return;
      }

      setTab('local');
      setPendingSingleFile(null);

      // Auto-search lyrics right away (if online and not in low-data mode)
      const canFetchOnline =
        (typeof navigator === 'undefined' || navigator.onLine !== false) &&
        vault?.settings.performanceMode !== 'low-data';

      if (canFetchOnline) {
        searchAndSaveLyricsForTrack(savedTrack, savedTrack.title, savedTrack.artist, singleLang)
          .then((res) => {
            if (res.found) {
              setImportNotice(`Saved "${savedTrack.title}" to Offline Vault + cached ${res.source} lyrics!`);
            }
          })
          .catch(() => {});
      }

      if (playImmediately) {
        playTrack(savedTrack, [savedTrack, ...localTracks.filter((x) => x.id !== savedTrack.id)]);
        setImportNotice(`Now playing "${savedTrack.title}" (saved permanently in IndexedDB).`);
      } else {
        setImportNotice(`Added "${savedTrack.title}" permanently to Offline Vault${singlePlaylistId ? ' & Playlist' : ''}.`);
      }
    } catch (err) {
      setImportNotice(
        err instanceof Error && err.message ? err.message : 'Failed to save single track into offline storage.'
      );
    } finally {
      setSingleSaving(false);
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
        const sig = tr.signature || getOfflineTrackSignature(tr.artist, tr.title);
        const hasArt = tr.artwork || vault.entertainment?.trackArtworks?.[sig] || safeStorageGet(`art_sig_${sig}`);
        if (!hasArt) {
          await refreshTrackArtwork(tr).catch(() => {});
        }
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
    const cachedArt =
      track.artwork || vault?.entertainment?.trackArtworks?.[sig] || safeStorageGet(`art_sig_${sig}`) || '';
    setEditingTrack(track);
    setEditTitle(track.title);
    setEditArtist(track.artist === 'Local Library' ? '' : track.artist);
    setEditLang('auto');
    setEditArtworkPreview(cachedArt);
    setEditLyricsText(cached?.syncedLyrics || cached?.plainLyrics || track.lrcLyrics || '');
    setModalNotice(cached ? `Loaded from Vault (${cached.source || 'Cached'})` : '');
  };

  const handleRefreshModalArtwork = async () => {
    if (!editingTrack || artRefreshing) return;
    SoundFX.click();
    setArtRefreshing(true);
    setModalNotice('');
    try {
      const fetched = await refreshTrackArtwork(editingTrack, editTitle, editArtist, editLang);
      if (fetched) {
        setEditArtworkPreview(fetched);
        setFailedArtIds((prev) => ({ ...prev, [editingTrack.id]: false }));
        setModalNotice('Fetched & cached high-res album cover artwork for offline playback!');
        SoundFX.chime();
      } else {
        setModalNotice('No matching online cover art found — try editing the title/artist or upload a custom photo.');
      }
    } finally {
      setArtRefreshing(false);
    }
  };

  const handleUploadCustomArtwork = async (file: File | null) => {
    if (!file || !editingTrack) return;
    SoundFX.click();
    const dataUrl = await compressArtworkFileToDataUrl(file);
    if (!dataUrl) {
      setModalNotice('Could not process that image file. Choose a valid JPG/PNG/WebP image.');
      return;
    }
    saveTrackArtwork(editingTrack, dataUrl);
    setEditArtworkPreview(dataUrl);
    setFailedArtIds((prev) => ({ ...prev, [editingTrack.id]: false }));
    SoundFX.chime();
    setModalNotice('Custom cover artwork saved offline to IndexedDB & Encrypted Vault!');
  };

  const handleModalOnlineSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTrack) return;
    SoundFX.click();
    setModalSearching(true);
    setModalNotice('');
    try {
      const res = await searchAndSaveLyricsForTrack(editingTrack, editTitle, editArtist, editLang);
      if (!editArtworkPreview) {
        refreshTrackArtwork(editingTrack, editTitle, editArtist, editLang)
          .then((art) => {
            if (art) setEditArtworkPreview(art);
          })
          .catch(() => {});
      }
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
    requestAudioFocus('voice');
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

  const savedLyricsVault = useMemo(
    () => ({
      ...(vault?.entertainment?.offlineLyricsMap || {}),
      ...(vault?.entertainment?.savedLyricsVault || {}),
    }),
    [vault?.entertainment?.offlineLyricsMap, vault?.entertainment?.savedLyricsVault]
  );

  const songbookEntries = useMemo(() => {
    const entries = Object.values(savedLyricsVault).filter(
      (e) => Boolean(e.wordSyncedLyrics || e.syncedLyrics || e.plainLyrics)
    );
    const q = songbookFilter.trim().toLowerCase();
    return entries
      .filter((e) => !q || e.title.toLowerCase().includes(q) || e.artist.toLowerCase().includes(q))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }, [savedLyricsVault, songbookFilter]);

  useEffect(() => {
    if (songbookEntries.length > 0 && (!selectedSongbookSig || !savedLyricsVault[selectedSongbookSig])) {
      setSelectedSongbookSig(songbookEntries[0].signature);
    }
  }, [savedLyricsVault, selectedSongbookSig, songbookEntries]);

  if (!vault) return null;

  const totalVaultLyricsCount = Object.keys(savedLyricsVault).length;

  const filteredLocalTracks = localFilter.trim()
    ? localTracks.filter(
        (t) =>
          t.title.toLowerCase().includes(localFilter.trim().toLowerCase()) ||
          t.artist.toLowerCase().includes(localFilter.trim().toLowerCase())
      )
    : localTracks;

  const favoriteTracks = [
    ...results,
    ...localTracks,
    ...vault.playlists.flatMap((p) => p.tracks),
  ].filter((t, idx, arr) => vault.favoriteTrackIds.includes(t.id) && arr.findIndex((x) => x.id === t.id) === idx);

  const visibleTracks = tab === 'discover' ? results : tab === 'local' ? filteredLocalTracks : favoriteTracks;

  const activeSongbookEntry = selectedSongbookSig ? savedLyricsVault[selectedSongbookSig] : songbookEntries[0];
  const songbookLines = activeSongbookEntry
    ? tokenizeLyricsForSongbook(
        activeSongbookEntry.wordSyncedLyrics || activeSongbookEntry.syncedLyrics || '',
        activeSongbookEntry.plainLyrics || ''
      )
    : [];

  const handlePickSongbookWord = (rawWord: string, lineText: string) => {
    SoundFX.click();
    const cleaned = rawWord.replace(/^[("'«„]+|[)"'».,!?;:።፣፤፥]+$/g, '').trim() || rawWord;
    const isAmharic = /[\u1200-\u137F]/.test(cleaned);
    const detectedLang: 'en' | 'am' | 'om' = isAmharic ? 'am' : 'en';
    setPickedWord({ word: cleaned, line: lineText, detectedLang });
    setVocabEn(isAmharic ? '' : cleaned);
    setVocabOm('');
    setVocabAm(isAmharic ? cleaned : '');
    setSongbookToast('');
  };

  const handleSaveWordToVocab = () => {
    if (!pickedWord) return;
    if (!vocabEn.trim() && !vocabOm.trim() && !vocabAm.trim()) return;
    SoundFX.chime();
    updateVault((prev) => ({
      ...prev,
      mirror: {
        ...prev.mirror,
        xp: prev.mirror.xp + 5,
        vocab: [
          {
            id: `voc_${Date.now()}`,
            en: sanitizePlainText(vocabEn.trim() || pickedWord.word, 120),
            om: sanitizePlainText(vocabOm.trim() || '-', 120),
            am: sanitizePlainText(vocabAm.trim() || '-', 120),
          },
          ...prev.mirror.vocab,
        ],
      },
    }));
    setSongbookToast(`Saved "${pickedWord.word}" to Trilingual Vocabulary (+5 XP)!`);
    setPickedWord(null);
  };

  const handleSaveLineAsQuote = () => {
    if (!pickedWord || !activeSongbookEntry) return;
    SoundFX.chime();
    const cleanLine = sanitizePlainText(pickedWord.line, 400);
    const isAmharic = /[\u1200-\u137F]/.test(cleanLine);
    updateVault((prev) => ({
      ...prev,
      mirror: { ...prev.mirror, xp: prev.mirror.xp + 5 },
      customQuotes: [
        {
          id: `sq_${Date.now()}`,
          text: cleanLine,
          author: `${activeSongbookEntry.artist} — ${activeSongbookEntry.title}`,
          lang: isAmharic ? 'am' : pickedWord.detectedLang === 'om' ? 'om' : 'en',
          isCustom: true,
        },
        ...prev.customQuotes,
      ],
    }));
    setSongbookToast('Saved lyric line to Quotes Sanctuary (+5 XP)!');
    setPickedWord(null);
  };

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
            id="v7_import_single_song_btn"
            onClick={() => singleInputRef.current?.click()}
            className="min-h-[44px] px-4 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-xs font-semibold text-emerald-300 flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            Import Single Song
          </button>
          <input
            ref={singleInputRef}
            id="v7_single_audio_input"
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] || null;
              e.target.value = '';
              handleOpenSingleSongPicker(f);
            }}
          />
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
            placeholder="Search songs, artists, Amharic (አማርኛ), Afaan Oromo, or paste a YouTube/TikTok/audio link..."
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
          { id: 'local', label: `Offline Vault (${localTracks.length})` },
          { id: 'songbook', label: `Songbook Reader (${songbookEntries.length})` },
          { id: 'playlists', label: `Playlists (${vault.playlists.length})` },
          { id: 'favorites', label: `Favorites (${favoriteTracks.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              SoundFX.click();
              setTab(t.id as typeof tab);
            }}
            className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold cursor-pointer transition ${
              tab === t.id ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* OFFLINE LIBRARY AUTO-LYRICS & INDEXEDDB STORAGE HEADER */}
      {tab === 'local' && (
        <div className="glass-panel rounded-2xl p-4 border border-[#00F0FF]/25 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-display font-bold text-white flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-[#00F0FF] shrink-0" />
                Persistent Offline Audio Vault (IndexedDB) &amp; Synced Lyrics
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {offlineLoading
                  ? 'Restoring saved offline tracks from IndexedDB...'
                  : `${localTracks.length} track(s) stored permanently (${offlineStorageMb.toFixed(2)} MB) · ${totalVaultLyricsCount} lyrics cached for 100% offline playback.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {localTracks.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const rnd = localTracks[Math.floor(Math.random() * localTracks.length)];
                    playTrack(rnd, [...localTracks].sort(() => Math.random() - 0.5));
                  }}
                  className="min-h-[44px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-[#00F0FF] flex items-center gap-1.5 cursor-pointer"
                >
                  <Shuffle className="w-4 h-4" /> Shuffle Offline
                </button>
              )}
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

          {localTracks.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="auth-input-row flex-1 min-w-[200px] !min-h-[40px] !px-3">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={localFilter}
                  onChange={(e) => setLocalFilter(e.target.value)}
                  placeholder="Filter offline songs by title or artist..."
                  className="auth-input !text-xs !min-h-[38px]"
                />
              </div>
            </div>
          )}

          {importNotice && (
            <div className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/35 text-xs text-emerald-300">
              {importNotice}
            </div>
          )}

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
              <span>
                Import a single MP3/M4A/WAV song or an entire folder — audio files save permanently to IndexedDB so they stay ready offline even after closing or reloading.
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => singleInputRef.current?.click()}
                  className="min-h-[44px] px-4 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-semibold cursor-pointer"
                >
                  + Add 1 Track
                </button>
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="min-h-[44px] px-4 rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF] font-semibold cursor-pointer"
                >
                  Choose Music Folder
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TRACK LISTINGS — TWO-ROW FLEX CARD LAYOUT (ZERO VERTICAL LETTER-STACKING) */}
      {(tab === 'discover' || tab === 'local' || tab === 'favorites') && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visibleTracks.map((track, _, list) => {
            const sig = track.signature || getOfflineTrackSignature(track.artist, track.title);
            const cachedLyric = savedLyricsVault[sig];
            const hasSynced = Boolean(cachedLyric?.wordSyncedLyrics || cachedLyric?.syncedLyrics);
            const hasPlain = Boolean(cachedLyric?.plainLyrics);
            const idbMeta = track.isLocal ? offlineTracksMeta.find((m) => m.id === track.id) : undefined;
            const resolvedArt =
              track.artwork ||
              vault.entertainment?.trackArtworks?.[sig] ||
              safeStorageGet(`art_sig_${sig}`) ||
              '';
            const showCover = Boolean(resolvedArt) && !failedArtIds[track.id];

            return (
              <div
                key={track.id}
                className="glass-panel rounded-2xl p-3.5 flex flex-col gap-2.5 tactile-card min-w-0 cursor-pointer"
                onClick={() => playTrack(track, list)}
              >
                {/* TOP ROW: 52x52 Cover Thumbnail + Title/Artist + Horizontal LRC Pill Badge */}
                <div className="flex items-center gap-3 w-full min-w-0">
                  <div className="w-[52px] h-[52px] rounded-xl overflow-hidden bg-slate-900 border border-[#00F0FF]/35 shadow-[0_0_12px_rgba(0,240,255,0.18)] shrink-0 flex items-center justify-center">
                    {showCover ? (
                      <img
                        src={resolvedArt}
                        alt={track.title}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                        onError={() => setFailedArtIds((prev) => ({ ...prev, [track.id]: true }))}
                      />
                    ) : (
                      <Music2 className="w-6 h-6 text-[#00F0FF]" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-white whitespace-nowrap overflow-hidden text-ellipsis">
                      {track.title}
                    </div>
                    <div className="text-xs text-slate-400 whitespace-nowrap overflow-hidden text-ellipsis mt-0.5">
                      {track.artist} · {track.source}
                      {idbMeta ? ` · ${formatBytesCompact(idbMeta.sizeBytes)}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {(track.cloudUrl || idbMeta?.cloudUrl) && (
                      <span
                        title="Synced to Cloudinary (25 GB)"
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 px-2 py-1 rounded-full bg-[#00F0FF]/15 border border-[#00F0FF]/35 text-[10px] font-semibold text-[#00F0FF]"
                      >
                        <Cloud className="w-3 h-3 shrink-0" />
                        <span>Cloud</span>
                      </span>
                    )}
                    {(hasSynced || hasPlain) && (
                      <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 px-2 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-semibold text-emerald-300">
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>
                          {cachedLyric?.wordSyncedLyrics
                            ? 'Word-Synced LRC'
                            : hasSynced
                              ? 'Synced LRC Saved'
                              : 'Lyrics Cached'}
                        </span>
                      </span>
                    )}
                  </div>
                </div>

                {/* BOTTOM ROW: Dedicated Action Controls Bar */}
                <div
                  className="flex items-center justify-end gap-2 w-full pt-2 border-t border-white/5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    title="Play Now"
                    onClick={() => playTrack(track, list)}
                    className="min-w-[40px] min-h-[40px] px-3 rounded-xl bg-[#00F0FF]/15 text-[#00F0FF] hover:bg-[#00F0FF] hover:text-slate-950 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer transition"
                  >
                    <Play className="w-4 h-4 shrink-0" />
                    <span className="hidden sm:inline">Play</span>
                  </button>
                  <button
                    type="button"
                    title="Play Next"
                    onClick={() => playNextInQueue(track)}
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/15 text-slate-300 flex items-center justify-center cursor-pointer transition"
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
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/15 text-[#F5B041] flex items-center justify-center cursor-pointer transition"
                  >
                    <Subtitles className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="Edit Lyrics & Cover Art"
                    onClick={() => openLyricsModal(track)}
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/15 text-slate-200 flex items-center justify-center cursor-pointer transition"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  {track.isLocal ? (
                    <button
                      type="button"
                      title="Remove from Offline Storage"
                      aria-label="Remove from Offline Storage"
                      onClick={() => removeOfflineTrack(track.id)}
                      className="min-w-[40px] min-h-[40px] rounded-xl bg-rose-500/12 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center cursor-pointer transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      title="Download Audio"
                      onClick={() => handleDownloadTrack(track)}
                      className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/15 text-emerald-400 flex items-center justify-center cursor-pointer transition"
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

      {/* OFFLINE LYRICS & SONGBOOK READER / KARAOKE PRACTICE MODE */}
      {tab === 'songbook' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display font-bold text-white text-sm flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#00F0FF]" /> Offline Songbook ({songbookEntries.length})
              </h2>
            </div>
            <div className="auth-input-row !min-h-[40px] !px-3">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={songbookFilter}
                onChange={(e) => setSongbookFilter(e.target.value)}
                placeholder="Search saved songs..."
                className="auth-input !text-xs !min-h-[38px]"
              />
            </div>
            <div className="space-y-1.5 max-h-[440px] overflow-y-auto pr-1">
              {songbookEntries.length === 0 ? (
                <div className="p-4 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-400 text-center">
                  No cached lyrics in your Songbook yet. Play any song or use Auto-Search Lyrics in Offline Vault to build your offline Songbook.
                </div>
              ) : (
                songbookEntries.map((entry) => {
                  const active = activeSongbookEntry?.signature === entry.signature;
                  return (
                    <button
                      key={entry.signature}
                      type="button"
                      onClick={() => {
                        SoundFX.click();
                        setSelectedSongbookSig(entry.signature);
                        setPickedWord(null);
                      }}
                      className={`w-full p-3 rounded-xl border text-left cursor-pointer transition ${
                        active
                          ? 'bg-[#00F0FF]/15 border-[#00F0FF]/50 text-white'
                          : 'bg-black/35 border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-bold truncate">{entry.title}</div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {entry.artist} · {entry.source}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="lg:col-span-8 glass-panel rounded-2xl p-5 space-y-4">
            {activeSongbookEntry ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-lg font-bold text-white truncate">
                      {activeSongbookEntry.title}
                    </h3>
                    <p className="text-xs text-slate-400 truncate">
                      {activeSongbookEntry.artist} · Tap any word (EN / አማርኛ / Afaan Oromo) to save to Vocabulary or Quotes Sanctuary
                    </p>
                  </div>
                  {(() => {
                    const matchedTrack = [...localTracks, ...results].find(
                      (t) => (t.signature || getOfflineTrackSignature(t.artist, t.title)) === activeSongbookEntry.signature
                    );
                    return matchedTrack ? (
                      <button
                        type="button"
                        onClick={() => {
                          playTrack(matchedTrack, matchedTrack.isLocal ? localTracks : results);
                          setDeckExpanded(true);
                        }}
                        className="min-h-[42px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Play className="w-3.5 h-3.5" /> Play &amp; Practice Karaoke
                      </button>
                    ) : null;
                  })()}
                </div>

                {songbookToast && (
                  <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-300">
                    {songbookToast}
                  </div>
                )}

                {pickedWord && (
                  <div className="p-4 rounded-2xl bg-[#00F0FF]/10 border border-[#00F0FF]/35 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-[#00F0FF]">
                          Selected Word: <span className="text-white font-display text-sm">{pickedWord.word}</span>
                        </div>
                        <div className="text-[11px] text-slate-300 mt-0.5 italic">“{pickedWord.line}”</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPickedWord(null)}
                        className="p-1.5 rounded-lg bg-white/10 text-slate-300 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={vocabEn}
                        onChange={(e) => setVocabEn(e.target.value)}
                        placeholder="English meaning..."
                        className="min-h-[38px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                      />
                      <input
                        type="text"
                        value={vocabOm}
                        onChange={(e) => setVocabOm(e.target.value)}
                        placeholder="Afaan Oromo..."
                        className="min-h-[38px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                      />
                      <input
                        type="text"
                        value={vocabAm}
                        onChange={(e) => setVocabAm(e.target.value)}
                        placeholder="አማርኛ..."
                        className="min-h-[38px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleSaveWordToVocab}
                        className="min-h-[40px] px-4 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Save to Trilingual Vocabulary
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveLineAsQuote}
                        className="min-h-[40px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Quote className="w-3.5 h-3.5" /> Save Line to Quotes Sanctuary
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-3 max-h-[460px] overflow-y-auto pr-2 leading-relaxed">
                  {songbookLines.map((line) => (
                    <div key={line.lineIndex} className="space-y-1">
                      {line.partTag && (
                        <span className="inline-block px-2 py-0.5 rounded-md bg-[#F5B041]/15 border border-[#F5B041]/30 text-[10px] font-bold uppercase tracking-wider text-[#F5B041]">
                          {line.partTag}
                        </span>
                      )}
                      {!line.isSectionHeader && (
                        <div className="flex flex-wrap gap-x-1.5 gap-y-1 text-sm text-slate-200">
                          {line.words.map((w, wIdx) => (
                            <button
                              key={`${line.lineIndex}_${wIdx}`}
                              type="button"
                              onClick={() => handlePickSongbookWord(w, line.rawLine)}
                              className="px-1 py-0.5 rounded-md hover:bg-[#00F0FF]/20 hover:text-[#00F0FF] transition cursor-pointer"
                            >
                              {w}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-sm text-slate-400">
                Select a song on the left to read lyrics offline and collect vocabulary words.
              </div>
            )}
          </div>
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
                  Edit Lyrics &amp; Cover Art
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

            {/* Cover Art Preview + Refresh / Custom Upload Controls */}
            <div className="mb-4 p-3 rounded-2xl bg-black/45 border border-white/10 flex items-center gap-3">
              <div className="w-16 h-16 rounded-xl overflow-hidden bg-slate-900 border border-[#00F0FF]/35 shrink-0 flex items-center justify-center">
                {editArtworkPreview ? (
                  <img
                    src={editArtworkPreview}
                    alt={editTitle || editingTrack.title}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <ImageIcon className="w-6 h-6 text-[#00F0FF]" />
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="text-xs font-semibold text-white">Song Cover Thumbnail</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={artRefreshing}
                    onClick={handleRefreshModalArtwork}
                    className="min-h-[34px] px-3 rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/35 text-[11px] font-bold text-[#00F0FF] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${artRefreshing ? 'animate-spin' : ''}`} />
                    {artRefreshing ? 'Searching Art...' : 'Refresh Cover Art'}
                  </button>
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="min-h-[34px] px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#F5B041]" />
                    Upload Custom Cover
                  </button>
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      e.target.value = '';
                      handleUploadCustomArtwork(f);
                    }}
                  />
                </div>
              </div>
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
      {/* SINGLE SONG QUICK-EDIT IMPORT MODAL (v7) */}
      {pendingSingleFile && (
        <div
          id="v7_single_song_modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="v7_single_song_title"
          className="auth-modal-overlay"
        >
          <div className="auth-card glass-panel rounded-3xl p-5 sm:p-6 shadow-2xl border border-emerald-400/35 max-w-lg">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="min-w-0">
                <h2 id="v7_single_song_title" className="font-display text-lg font-bold text-white truncate">
                  Import Single Offline Song
                </h2>
                <p className="text-xs text-slate-400 truncate">
                  {pendingSingleFile.name} · {formatBytesCompact(pendingSingleFile.size)}
                </p>
              </div>
              <button
                type="button"
                disabled={singleSaving}
                onClick={() => setPendingSingleFile(null)}
                aria-label="Cancel single song import"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center text-white shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 mb-5">
              <div className="auth-field !mb-0">
                <label className="auth-label">Cleaned Song Title</label>
                <div className="auth-input-row">
                  <input
                    id="v7_single_title_input"
                    type="text"
                    value={singleTitle}
                    onChange={(e) => setSingleTitle(e.target.value)}
                    placeholder="Song title..."
                    className="auth-input"
                  />
                </div>
              </div>

              <div className="auth-field !mb-0">
                <label className="auth-label">Artist Name</label>
                <div className="auth-input-row">
                  <input
                    id="v7_single_artist_input"
                    type="text"
                    value={singleArtist}
                    onChange={(e) => setSingleArtist(e.target.value)}
                    placeholder="e.g. Teddy Afro, Hachalu, Maher Zain..."
                    className="auth-input"
                  />
                </div>
              </div>

              <div>
                <div className="auth-label mb-1.5">Lyrics Search Language Tag</div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'auto', label: 'Auto' },
                    { id: 'en', label: '[EN] English' },
                    { id: 'om', label: '[OM] Afaan Oromo' },
                    { id: 'am', label: '[AM] አማርኛ' },
                  ].map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setSingleLang(l.id as typeof singleLang)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                        singleLang === l.id ? 'bg-[#F5B041] text-slate-950' : 'bg-white/5 text-slate-300'
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>

              {vault.playlists.length > 0 && (
                <div>
                  <label className="auth-label mb-1.5 block">Add to Playlist (Optional)</label>
                  <select
                    id="v7_single_playlist_select"
                    value={singlePlaylistId}
                    onChange={(e) => setSinglePlaylistId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-black/55 border border-white/15 text-xs text-white"
                  >
                    <option value="">Offline Vault Only (No specific playlist)</option>
                    {vault.playlists.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name} ({pl.tracks.length} tracks)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={singleSaving}
                onClick={() => handleConfirmSingleImport(true)}
                className="min-h-[46px] flex-1 px-4 rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Play className="w-4 h-4 shrink-0" />
                {singleSaving ? 'Saving to IndexedDB...' : 'Play Immediately'}
              </button>
              <button
                type="button"
                disabled={singleSaving}
                onClick={() => handleConfirmSingleImport(false)}
                className="min-h-[46px] flex-1 px-4 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <ListPlus className="w-4 h-4 shrink-0" />
                Add to Offline Playlist
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
