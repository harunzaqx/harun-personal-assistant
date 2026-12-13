import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Eye,
  FileText,
  Film,
  Image as ImageIcon,
  Lock,
  Plus,
  Shield,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { useVault } from '../../context/VaultContext';
import { createDefaultFeaturesV10 } from '../../data/seedData';
import { SecretMediaItemV10 } from '../../types/vault';
import { constantTimeEqual, sha256Hex } from '../../utils/crypto';
import {
  deleteEncryptedMediaBlob,
  loadEncryptedMediaBlob,
  saveEncryptedMediaFile,
} from '../../utils/encryptedMediaDB';
import { SoundFX } from '../../utils/soundfx';
import { sanitizePlainText } from '../../utils/sanitize';

export const SecretStorePanel: React.FC = () => {
  const {
    vault,
    updateVault,
    encryptMediaBytes,
    decryptMediaBytes,
    incrementUpload,
    decrementUpload,
  } = useVault();

  const f10 = vault?.featuresV10 || createDefaultFeaturesV10();
  const secret = f10.secretStore;
  const hasPin = Boolean(secret.lockPinHash);

  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // In-memory decrypted preview (revoked immediately on close, lock, ESC, or visibility hide)
  const [activePreview, setActivePreview] = useState<{ item: SecretMediaItemV10; url: string } | null>(null);
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaNotes, setMediaNotes] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const lockNow = () => {
    setActivePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
    setUnlocked(false);
  };

  useEffect(() => {
    if (!unlocked) return;
    const onVis = () => {
      if (document.hidden) lockNow();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') lockNow();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('keydown', onKey);
      setActivePreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return null;
      });
    };
  }, [unlocked]);

  if (!vault) return null;

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setPinError('');
    const clean = pinInput.trim();
    if (clean.length < 4) {
      setPinError('Enter at least 4 characters or digits for your Secret Store PIN.');
      return;
    }

    if (!hasPin) {
      if (clean !== confirmPinInput.trim()) {
        setPinError('PIN confirmation does not match.');
        return;
      }
      const hash = await sha256Hex(`secret_store_pin:${clean}`);
      updateVault((prev) => {
        const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
        return {
          ...prev,
          featuresV10: {
            ...prev10,
            secretStore: {
              ...prev10.secretStore,
              lockPinHash: hash,
            },
          },
        };
      });
      setPinInput('');
      setConfirmPinInput('');
      setUnlocked(true);
      SoundFX.chime();
      return;
    }

    const candidate = await sha256Hex(`secret_store_pin:${clean}`);
    if (constantTimeEqual(candidate, secret.lockPinHash || '')) {
      setPinInput('');
      setUnlocked(true);
      SoundFX.chime();
    } else {
      setPinError('Incorrect Secret Store PIN.');
    }
  };

  const handleUploadSecretFile = async (file: File | undefined) => {
    if (!file) return;
    SoundFX.click();
    setUploading(true);
    incrementUpload();
    setStatusMsg(`Encrypting "${file.name}" with AES-256-GCM...`);

    try {
      const saved = await saveEncryptedMediaFile({
        file,
        fileName: file.name,
        encryptMediaBytes,
        idPrefix: 'secret_media',
      });
      const kind: SecretMediaItemV10['kind'] = file.type.startsWith('video/')
        ? 'video'
        : file.type.startsWith('image/')
        ? 'photo'
        : 'document';

      const item: SecretMediaItemV10 = {
        id: `sec_${Date.now()}`,
        title: sanitizePlainText(mediaTitle.trim() || file.name, 90),
        kind,
        mediaBlobId: saved.blobId,
        fileName: file.name,
        mimeType: saved.mimeType,
        sizeBytes: saved.sizeBytes,
        notes: sanitizePlainText(mediaNotes, 200),
        createdAt: new Date().toISOString().slice(0, 10),
      };

      updateVault((prev) => {
        const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
        return {
          ...prev,
          featuresV10: {
            ...prev10,
            secretStore: {
              ...prev10.secretStore,
              mediaItems: [item, ...prev10.secretStore.mediaItems],
            },
          },
        };
      });

      SoundFX.chime();
      setMediaTitle('');
      setMediaNotes('');
      setStatusMsg('File encrypted and hidden inside Secret Store.');
      setTimeout(() => setStatusMsg(''), 3000);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Encryption error.');
    } finally {
      decrementUpload();
      setUploading(false);
    }
  };

  const openDecryptedPreview = async (item: SecretMediaItemV10) => {
    SoundFX.click();
    try {
      const dec = await loadEncryptedMediaBlob(item.mediaBlobId, decryptMediaBytes);
      if (!dec) {
        setStatusMsg('Encrypted local blob missing from IndexedDB on this browser.');
        return;
      }
      const url = URL.createObjectURL(dec.blob);
      setActivePreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { item, url };
      });
    } catch {
      setStatusMsg('Unable to decrypt private file.');
    }
  };

  const addSecretNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) return;
    SoundFX.chime();
    const now = new Date().toISOString().slice(0, 10);
    updateVault((prev) => {
      const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
      return {
        ...prev,
        featuresV10: {
          ...prev10,
          secretStore: {
            ...prev10.secretStore,
            secretNotes: [
              {
                id: `sn_${Date.now()}`,
                title: sanitizePlainText(noteTitle.trim() || 'Private Note', 80),
                content: noteContent.trim(),
                createdAt: now,
                updatedAt: now,
              },
              ...prev10.secretStore.secretNotes,
            ],
          },
        },
      };
    });
    setNoteTitle('');
    setNoteContent('');
  };

  return (
    <div className="lifeos-vault-print-blocked space-y-5">
      {!unlocked ? (
        <div className="glass-panel rounded-3xl p-6 max-w-md mx-auto border border-rose-400/35 space-y-4 text-center">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-400/40 flex items-center justify-center mx-auto">
            <Shield className="w-6 h-6 text-rose-400" />
          </div>
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              {hasPin ? 'Double-Locked Private Secret Store' : 'Set Private Secret Store PIN'}
            </h3>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Private photos, videos, sensitive PDFs, and personal notes are encrypted with AES-256-GCM, hidden from global search, print-shielded, and auto-relock on ESC or tab switch.
            </p>
          </div>
          {pinError && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
              {pinError}
            </div>
          )}
          <form onSubmit={handlePinSubmit} className="space-y-3 text-left">
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder={hasPin ? 'Enter Secret Store PIN...' : 'Create Secret PIN (4+ chars)'}
              className="w-full min-h-[44px] px-3 rounded-xl bg-black/60 border border-white/15 text-sm text-white text-center tracking-widest"
            />
            {!hasPin && (
              <input
                type="password"
                value={confirmPinInput}
                onChange={(e) => setConfirmPinInput(e.target.value)}
                placeholder="Confirm Secret PIN"
                className="w-full min-h-[44px] px-3 rounded-xl bg-black/60 border border-white/15 text-sm text-white text-center tracking-widest"
              />
            )}
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Unlock className="w-4 h-4" />
              {hasPin ? 'Unlock Secret Store' : 'Create PIN & Open Secret Store'}
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border border-rose-400/35">
            <div>
              <h3 className="font-display font-bold text-white text-sm flex items-center gap-2">
                <Shield className="w-4 h-4 text-rose-400" /> Secret Media &amp; Private Notes Vault (Unlocked)
              </h3>
              <p className="text-[11px] text-slate-400">
                Hidden from main gallery &amp; search · Print-blocked · Auto-locks on ESC or tab switch
              </p>
            </div>
            <button
              type="button"
              onClick={lockNow}
              className="min-h-[38px] px-3.5 rounded-xl bg-rose-500/20 border border-rose-400/45 text-xs font-bold text-rose-200 flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" /> Lock Immediately
            </button>
          </div>

          {statusMsg && (
            <div className="p-3 rounded-xl bg-[#00F0FF]/10 border border-[#00F0FF]/30 text-xs text-[#00F0FF]">
              {statusMsg}
            </div>
          )}

          {/* Encrypted Media Previewer */}
          {activePreview && (
            <div className="glass-panel rounded-2xl p-4 border border-[#00F0FF]/40 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-white">{activePreview.item.title}</span>
                <div className="flex items-center gap-2">
                  <a
                    href={activePreview.url}
                    download={activePreview.item.fileName}
                    className="px-3 py-1.5 rounded-xl bg-white/10 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> Save Copy
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(activePreview.url);
                      setActivePreview(null);
                    }}
                    className="p-1.5 rounded-xl bg-rose-500/20 text-rose-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              {activePreview.item.kind === 'video' ? (
                <video src={activePreview.url} controls autoPlay className="w-full max-h-[60vh] rounded-xl bg-black" />
              ) : activePreview.item.kind === 'photo' ? (
                <img src={activePreview.url} alt={activePreview.item.title} className="w-full max-h-[60vh] object-contain rounded-xl bg-black" />
              ) : (
                <iframe src={activePreview.url} title={activePreview.item.title} className="w-full h-96 rounded-xl bg-white" />
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Upload Encrypted Photo / Video / Document */}
            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <h4 className="font-display font-bold text-white text-sm">Encrypt &amp; Store Private Media / PDF</h4>
              <input
                type="text"
                value={mediaTitle}
                onChange={(e) => setMediaTitle(e.target.value)}
                placeholder="Private Label / Title"
                className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
              <input
                type="text"
                value={mediaNotes}
                onChange={(e) => setMediaNotes(e.target.value)}
                placeholder="Optional note..."
                className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
              <input
                ref={fileRef}
                type="file"
                accept="image/*,video/*,application/pdf,.doc,.docx,.txt"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  handleUploadSecretFile(f);
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="w-full min-h-[42px] rounded-xl bg-rose-500/20 border border-rose-400/45 text-rose-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-4 h-4" /> {uploading ? 'Encrypting...' : 'Select Photo, Video, or Document to Lock'}
              </button>

              <div className="space-y-2 max-h-64 overflow-y-auto pt-2">
                {secret.mediaItems.map((m) => (
                  <div key={m.id} className="p-3 rounded-xl bg-black/45 border border-white/10 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {m.kind === 'video' ? (
                        <Film className="w-4 h-4 text-[#00F0FF] shrink-0" />
                      ) : m.kind === 'photo' ? (
                        <ImageIcon className="w-4 h-4 text-[#F5B041] shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{m.title}</div>
                        <div className="text-[10px] text-slate-400">{m.createdAt} · {Math.round(m.sizeBytes / 1024)} KB</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openDecryptedPreview(m)}
                        className="px-2.5 py-1 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" /> Open
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteEncryptedMediaBlob(m.mediaBlobId);
                          updateVault((prev) => {
                            const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
                            return {
                              ...prev,
                              featuresV10: {
                                ...prev10,
                                secretStore: {
                                  ...prev10.secretStore,
                                  mediaItems: prev10.secretStore.mediaItems.filter((x) => x.id !== m.id),
                                },
                              },
                            };
                          });
                        }}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Secret Notes */}
            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <h4 className="font-display font-bold text-white text-sm">Encrypted Secret Notes</h4>
              <form onSubmit={addSecretNote} className="space-y-2">
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note Title"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <textarea
                  rows={3}
                  required
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Write private thoughts, sensitive recovery memos, or personal secrets..."
                  className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <button
                  type="submit"
                  className="w-full min-h-[40px] rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Lock Secret Note
                </button>
              </form>
              <div className="space-y-2 max-h-56 overflow-y-auto pt-1">
                {secret.secretNotes.map((n) => (
                  <div key={n.id} className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-1">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-[#F5B041]">{n.title}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-slate-500">{n.createdAt}</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateVault((prev) => {
                              const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
                              return {
                                ...prev,
                                featuresV10: {
                                  ...prev10,
                                  secretStore: {
                                    ...prev10.secretStore,
                                    secretNotes: prev10.secretStore.secretNotes.filter((x) => x.id !== n.id),
                                  },
                                },
                              };
                            })
                          }
                          className="text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-slate-200 whitespace-pre-wrap">{n.content}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
