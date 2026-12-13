import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Eye,
  FileImage,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { useVault } from '../../context/VaultContext';
import { createDefaultFeaturesV10 } from '../../data/seedData';
import { ResultPhotoEntryV10 } from '../../types/vault';
import {
  deleteEncryptedMediaBlob,
  loadEncryptedMediaBlob,
  saveEncryptedMediaFile,
} from '../../utils/encryptedMediaDB';
import { DEFAULT_CLOUDINARY_FOLDER, resolveCloudConnectorConfig, uploadToCloudinary } from '../../utils/cloudStorage';
import { SoundFX } from '../../utils/soundfx';
import { sanitizePlainText } from '../../utils/sanitize';

export const ResultsPhotoStorePanel: React.FC = () => {
  const {
    vault,
    updateVault,
    encryptMediaBytes,
    decryptMediaBytes,
    incrementUpload,
    decrementUpload,
  } = useVault();

  const f10 = vault?.featuresV10 || createDefaultFeaturesV10();
  const entries = f10.resultsStore || [];

  const [subjectName, setSubjectName] = useState(vault?.subjects[0]?.name || 'Mathematics');
  const [reason, setReason] = useState('Mid Exam');
  const [scoreGet, setScoreGet] = useState(19);
  const [scoreOutOf, setScoreOutOf] = useState(20);
  const [semesterLabel, setSemesterLabel] = useState('Grade 11 · Sem 2');
  const [notes, setNotes] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const [filterSubj, setFilterSubj] = useState('All');
  const [searchQ, setSearchQ] = useState('');
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [lightboxItem, setLightboxItem] = useState<{ entry: ResultPhotoEntryV10; url: string } | null>(null);
  const [zoomed, setZoomed] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const camInputRef = useRef<HTMLInputElement | null>(null);

  // Decrypt thumbnails on demand for visible list
  useEffect(() => {
    let active = true;
    const loadMissing = async () => {
      for (const item of entries.slice(0, 24)) {
        if (thumbs[item.id] || !item.mediaBlobId) continue;
        try {
          const dec = await loadEncryptedMediaBlob(item.mediaBlobId, decryptMediaBytes);
          if (dec && active) {
            const url = URL.createObjectURL(dec.blob);
            setThumbs((prev) => ({ ...prev, [item.id]: url }));
          }
        } catch {
          // ignore if unavailable
        }
      }
    };
    loadMissing();
    return () => {
      active = false;
    };
  }, [decryptMediaBytes, entries, thumbs]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      Object.values(thumbs).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [thumbs]);

  const filtered = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return entries.filter((e) => {
      if (filterSubj !== 'All' && e.subjectName !== filterSubj) return false;
      if (!q) return true;
      return (
        e.subjectName.toLowerCase().includes(q) ||
        e.reason.toLowerCase().includes(q) ||
        e.semesterLabel.toLowerCase().includes(q) ||
        e.notes.toLowerCase().includes(q)
      );
    });
  }, [entries, filterSubj, searchQ]);

  if (!vault) return null;

  const handleSavePhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingFile) {
      setStatusMsg('Choose an exam paper, transcript, or report card photo first.');
      return;
    }
    SoundFX.click();
    setSaving(true);
    incrementUpload();
    setStatusMsg('Encrypting exam photo with AES-256-GCM...');

    try {
      const saved = await saveEncryptedMediaFile({
        file: pendingFile,
        fileName: pendingFile.name,
        encryptMediaBytes,
        idPrefix: 'result_photo',
      });

      let cloudUrl: string | undefined;
      const cfg = resolveCloudConnectorConfig(vault.finance.cloudConnectors);
      if (cfg.cloudinaryConfigured && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        const up = await uploadToCloudinary(pendingFile, `${DEFAULT_CLOUDINARY_FOLDER}/results`, {
          cloudName: cfg.cloudName,
          uploadPreset: cfg.uploadPreset,
          fileName: `result_${Date.now()}`,
        }).catch(() => null);
        if (up?.ok) cloudUrl = up.secureUrl;
      }

      const newEntry: ResultPhotoEntryV10 = {
        id: `res_${Date.now()}`,
        subjectName: sanitizePlainText(subjectName, 60),
        reason: sanitizePlainText(reason, 60),
        scoreGet: Number(scoreGet) || 0,
        scoreOutOf: Math.max(1, Number(scoreOutOf) || 100),
        semesterLabel: sanitizePlainText(semesterLabel, 60),
        notes: sanitizePlainText(notes, 200),
        mediaBlobId: saved.blobId,
        fileName: pendingFile.name,
        mimeType: saved.mimeType,
        cloudUrl,
        capturedAt: new Date().toISOString().slice(0, 10),
      };

      const objUrl = URL.createObjectURL(pendingFile);
      setThumbs((prev) => ({ ...prev, [newEntry.id]: objUrl }));

      updateVault((prev) => {
        const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
        return {
          ...prev,
          featuresV10: {
            ...prev10,
            resultsStore: [newEntry, ...prev10.resultsStore],
          },
        };
      });

      SoundFX.chime();
      setPendingFile(null);
      setNotes('');
      setStatusMsg('Result photo encrypted & archived in your Academic Results Store!');
      setTimeout(() => setStatusMsg(''), 3500);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to save result photo.');
    } finally {
      decrementUpload();
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="glass-panel rounded-2xl p-5 border border-[#00F0FF]/30 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
              <FileImage className="w-5 h-5 text-[#00F0FF]" /> Academic Results Photo Store
            </h3>
            <p className="text-xs text-slate-400">
              Archive exam papers, marked quizzes, official transcripts, and report cards encrypted via AES-256-GCM.
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer no-print"
          >
            <Printer className="w-4 h-4 text-[#F5B041]" /> Print Transcript Portfolio
          </button>
        </div>

        <form onSubmit={handleSavePhoto} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 no-print">
          <select
            value={subjectName}
            onChange={(e) => setSubjectName(e.target.value)}
            className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
          >
            {vault.subjects.map((s) => (
              <option key={s.id} value={s.name}>{s.name}</option>
            ))}
            <option value="Full Semester Transcript">Full Semester Transcript</option>
          </select>

          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
          >
            {['Mid Exam', 'Final Exam', 'Quiz', 'Assignment', 'Lab Report', 'Official Report Card', 'Transcript'].map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              step="any"
              value={scoreGet}
              onChange={(e) => setScoreGet(Number(e.target.value))}
              placeholder="Get"
              className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
            />
            <input
              type="number"
              step="any"
              min={1}
              value={scoreOutOf}
              onChange={(e) => setScoreOutOf(Number(e.target.value))}
              placeholder="Out Of"
              className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
            />
          </div>

          <input
            type="text"
            value={semesterLabel}
            onChange={(e) => setSemesterLabel(e.target.value)}
            placeholder="Semester / Year (e.g. Grade 11 Sem 2)"
            className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
          />

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Teacher feedback / mistake note..."
            className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
          />

          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) setPendingFile(f);
              }}
            />
            <input
              ref={camInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) setPendingFile(f);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 min-h-[42px] px-3 rounded-xl bg-white/10 text-xs font-semibold text-white cursor-pointer"
            >
              {pendingFile ? pendingFile.name.slice(0, 16) : 'Choose Photo'}
            </button>
            <button
              type="button"
              onClick={() => camInputRef.current?.click()}
              className="min-h-[42px] px-3 rounded-xl bg-[#F5B041]/15 border border-[#F5B041]/40 text-[#F5B041] text-xs font-semibold flex items-center gap-1 cursor-pointer"
              title="Capture Exam Paper with Camera"
            >
              <Camera className="w-4 h-4" /> Snap
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-4 h-4" /> {saving ? 'Encrypting...' : 'Save'}
            </button>
          </div>
        </form>

        {statusMsg && (
          <div className="p-2.5 rounded-xl bg-[#00F0FF]/10 border border-[#00F0FF]/30 text-xs text-[#00F0FF]">
            {statusMsg}
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 no-print">
        <div className="auth-input-row flex-1 min-w-[200px] !min-h-[40px] !px-3">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Filter exam photos by subject, reason, semester..."
            className="auth-input !text-xs !py-1.5"
          />
        </div>
        <select
          value={filterSubj}
          onChange={(e) => setFilterSubj(e.target.value)}
          className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
        >
          <option value="All">All Subjects ({entries.length})</option>
          {vault.subjects.map((s) => (
            <option key={s.id} value={s.name}>{s.name}</option>
          ))}
          <option value="Full Semester Transcript">Full Semester Transcript</option>
        </select>
      </div>

      {/* Results Gallery Grid */}
      {filtered.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center text-xs text-slate-400">
          No archived exam paper or transcript photos yet. Snap or upload your first marked paper above!
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((item) => {
            const thumbUrl = thumbs[item.id] || item.cloudUrl;
            const pct = item.scoreOutOf > 0 ? Math.round((item.scoreGet / item.scoreOutOf) * 100) : 0;
            return (
              <div key={item.id} className="glass-panel rounded-2xl overflow-hidden border border-white/10 flex flex-col">
                <div className="h-44 bg-black/60 relative flex items-center justify-center overflow-hidden">
                  {thumbUrl ? (
                    <img src={thumbUrl} alt={`${item.subjectName} ${item.reason}`} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-[11px] text-slate-500 font-mono">Encrypted AES-256-GCM Blob</span>
                  )}
                  <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-black/75 border border-[#00F0FF]/40 font-mono text-xs font-bold text-[#00F0FF]">
                    {item.scoreGet}/{item.scoreOutOf} ({pct}%)
                  </span>
                </div>
                <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="font-display font-bold text-white text-sm">{item.subjectName}</div>
                    <div className="text-[11px] text-[#F5B041]">{item.reason} · {item.semesterLabel}</div>
                    {item.notes && <div className="text-xs text-slate-300 mt-1 line-clamp-2">{item.notes}</div>}
                    <div className="text-[10px] font-mono text-slate-500 mt-1">{item.capturedAt}</div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10 no-print">
                    {thumbUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setZoomed(false);
                          setLightboxItem({ entry: item, url: thumbUrl });
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" /> View
                      </button>
                    )}
                    {thumbUrl && (
                      <a
                        href={thumbUrl}
                        download={`${item.subjectName}_${item.reason}_${item.capturedAt}.png`}
                        className="px-2.5 py-1.5 rounded-lg bg-white/10 text-xs font-semibold text-white inline-flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" /> Save
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteEncryptedMediaBlob(item.mediaBlobId);
                        updateVault((prev) => {
                          const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
                          return {
                            ...prev,
                            featuresV10: {
                              ...prev10,
                              resultsStore: prev10.resultsStore.filter((x) => x.id !== item.id),
                            },
                          };
                        });
                      }}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 cursor-pointer ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Zoomable Lightbox Modal */}
      {lightboxItem && (
        <div className="fixed inset-0 z-modal bg-black/90 backdrop-blur-md flex flex-col p-4">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/15">
            <div className="text-sm font-bold text-white">
              {lightboxItem.entry.subjectName} — {lightboxItem.entry.reason} ({lightboxItem.entry.scoreGet}/{lightboxItem.entry.scoreOutOf})
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                className="min-h-[38px] px-3 rounded-xl bg-white/10 text-xs font-semibold text-white flex items-center gap-1 cursor-pointer"
              >
                <ZoomIn className="w-4 h-4 text-[#00F0FF]" /> {zoomed ? 'Fit Screen' : 'Zoom 1.8x'}
              </button>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                className="min-w-[38px] min-h-[38px] rounded-xl bg-rose-500/20 text-rose-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-auto flex items-center justify-center p-4">
            <img
              src={lightboxItem.url}
              alt={lightboxItem.entry.subjectName}
              className={`rounded-2xl border border-white/15 transition-transform duration-200 ${
                zoomed ? 'scale-150 origin-top' : 'max-h-[80vh] object-contain'
              }`}
            />
          </div>
        </div>
      )}
    </div>
  );
};
