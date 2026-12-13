import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileBadge2,
  KeyRound,
  Lock,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { useVault } from '../../context/VaultContext';
import { createDefaultFeaturesV10 } from '../../data/seedData';
import { CardProviderV10, SavedCredentialItemV10, WalletCardItemV10 } from '../../types/vault';
import { constantTimeEqual, evaluatePasswordStrength, sha256Hex } from '../../utils/crypto';
import {
  deleteEncryptedMediaBlob,
  loadEncryptedMediaBlob,
  saveEncryptedMediaFile,
} from '../../utils/encryptedMediaDB';
import { uploadToCloudinary, resolveCloudConnectorConfig, DEFAULT_CLOUDINARY_FOLDER } from '../../utils/cloudStorage';
import { SoundFX } from '../../utils/soundfx';
import { sanitizePlainText } from '../../utils/sanitize';

const CARD_PROVIDERS: CardProviderV10[] = [
  'CBE',
  'Telebirr',
  'Bank of Abyssinia',
  'Awash',
  'Dashen',
  'Visa',
  'Mastercard',
  'Other',
];

function maskSensitive(val: string, keepEnd = 4): string {
  const clean = (val || '').trim();
  if (!clean) return '••••';
  if (clean.length <= keepEnd) return '•'.repeat(clean.length);
  return `${'•'.repeat(Math.min(12, clean.length - keepEnd))} ${clean.slice(-keepEnd)}`;
}

export const DigitalWalletFaydaPanel: React.FC = () => {
  const {
    vault,
    updateVault,
    encryptMediaBytes,
    decryptMediaBytes,
    incrementUpload,
    decrementUpload,
  } = useVault();

  const f10 = vault?.featuresV10 || createDefaultFeaturesV10();
  const wallet = f10.digitalWallet;
  const hasLockPin = Boolean(wallet.lockPinHash);

  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [lockError, setLockError] = useState('');
  const [subSection, setSubSection] = useState<'cards' | 'passwords' | 'fayda'>('cards');

  // Reveal & 15-second clipboard wipe countdown
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [clipSecondsLeft, setClipSecondsLeft] = useState(0);
  const [clipNotice, setClipNotice] = useState('');
  const clipTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Add Card Form
  const [cardLabel, setCardLabel] = useState('');
  const [cardProvider, setCardProvider] = useState<CardProviderV10>('CBE');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [cardHolder, setCardHolder] = useState('Harun');
  const [cardNotes, setCardNotes] = useState('');

  // Add Credential Form
  const [credService, setCredService] = useState('');
  const [credUser, setCredUser] = useState('');
  const [credPass, setCredPass] = useState('');
  const [credUrl, setCredUrl] = useState('');
  const [credNotes, setCredNotes] = useState('');

  // Fayda National ID State
  const [fanInput, setFanInput] = useState(wallet.faydaId.fan16 || '');
  const [finInput, setFinInput] = useState(wallet.faydaId.fin12 || '');
  const [faydaName, setFaydaName] = useState(wallet.faydaId.fullName || 'Harun');
  const [faydaDob, setFaydaDob] = useState(wallet.faydaId.dateOfBirth || '');
  const [faydaPhone, setFaydaPhone] = useState(wallet.faydaId.phone || '');
  const [faydaIssue, setFaydaIssue] = useState(wallet.faydaId.issueDate || '');
  const [faydaExpiry, setFaydaExpiry] = useState(wallet.faydaId.expiryDate || '');
  const [faydaStatus, setFaydaStatus] = useState('');
  const [otpModalOpen, setOtpModalOpen] = useState(false);

  // Decrypted temporary preview URLs for Fayda Front/Back
  const [frontPreviewUrl, setFrontPreviewUrl] = useState<string | null>(null);
  const [backPreviewUrl, setBackPreviewUrl] = useState<string | null>(null);
  const frontInputRef = useRef<HTMLInputElement | null>(null);
  const backInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setFanInput(wallet.faydaId.fan16 || '');
    setFinInput(wallet.faydaId.fin12 || '');
    setFaydaName(wallet.faydaId.fullName || 'Harun');
    setFaydaDob(wallet.faydaId.dateOfBirth || '');
    setFaydaPhone(wallet.faydaId.phone || '');
    setFaydaIssue(wallet.faydaId.issueDate || '');
    setFaydaExpiry(wallet.faydaId.expiryDate || '');
  }, [wallet.faydaId]);

  const revokeFaydaPreviews = () => {
    setFrontPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setBackPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  useEffect(() => {
    return () => {
      if (clipTimerRef.current) clearInterval(clipTimerRef.current);
      revokeFaydaPreviews();
    };
  }, []);

  useEffect(() => {
    if (!unlocked) {
      revokeFaydaPreviews();
      setRevealedIds({});
    }
  }, [unlocked]);

  // Auto-lock Wallet on tab switch or ESC
  useEffect(() => {
    if (!unlocked) return;
    const onVis = () => {
      if (document.hidden) {
        setUnlocked(false);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [unlocked]);

  if (!vault) return null;

  const copyWith15sWipe = async (text: string, label: string) => {
    if (!text) return;
    SoundFX.click();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore permission denial
    }
    if (clipTimerRef.current) clearInterval(clipTimerRef.current);
    setClipSecondsLeft(15);
    setClipNotice(`Copied ${label} — Clipboard auto-wipes in 15s`);
    clipTimerRef.current = setInterval(() => {
      setClipSecondsLeft((prev) => {
        if (prev <= 1) {
          if (clipTimerRef.current) clearInterval(clipTimerRef.current);
          navigator.clipboard?.writeText(' ').catch(() => {});
          setClipNotice('Clipboard cleared cleanly for security.');
          setTimeout(() => setClipNotice(''), 2500);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const handleSetOrUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setLockError('');
    const clean = pinInput.trim();
    if (clean.length < 4) {
      setLockError('Enter at least 4 characters or digits for your Wallet Security PIN.');
      return;
    }

    if (!hasLockPin) {
      if (clean !== confirmPinInput.trim()) {
        setLockError('PIN confirmation does not match.');
        return;
      }
      const hash = await sha256Hex(`wallet_pin:${clean}`);
      updateVault((prev) => {
        const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
        return {
          ...prev,
          featuresV10: {
            ...prev10,
            digitalWallet: {
              ...prev10.digitalWallet,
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

    const candidate = await sha256Hex(`wallet_pin:${clean}`);
    if (constantTimeEqual(candidate, wallet.lockPinHash || '')) {
      setPinInput('');
      setUnlocked(true);
      SoundFX.chime();
    } else {
      setLockError('Incorrect Wallet Security PIN.');
    }
  };

  const addCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardLabel.trim() || !cardNumber.trim()) return;
    SoundFX.chime();
    const entry: WalletCardItemV10 = {
      id: `wcard_${Date.now()}`,
      label: sanitizePlainText(cardLabel, 80),
      provider: cardProvider,
      cardNumber: sanitizePlainText(cardNumber, 40),
      expiry: sanitizePlainText(cardExpiry, 12),
      cvv: sanitizePlainText(cardCvv, 8),
      holderName: sanitizePlainText(cardHolder, 80),
      notes: sanitizePlainText(cardNotes, 200),
      updatedAt: new Date().toISOString(),
    };
    updateVault((prev) => {
      const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
      return {
        ...prev,
        featuresV10: {
          ...prev10,
          digitalWallet: {
            ...prev10.digitalWallet,
            cards: [entry, ...prev10.digitalWallet.cards],
          },
        },
      };
    });
    setCardLabel('');
    setCardNumber('');
    setCardExpiry('');
    setCardCvv('');
    setCardNotes('');
  };

  const addCredential = (e: React.FormEvent) => {
    e.preventDefault();
    if (!credService.trim() || !credPass.trim()) return;
    SoundFX.chime();
    const entry: SavedCredentialItemV10 = {
      id: `cred_${Date.now()}`,
      service: sanitizePlainText(credService, 80),
      username: sanitizePlainText(credUser, 100),
      password: credPass,
      url: sanitizePlainText(credUrl, 160),
      notes: sanitizePlainText(credNotes, 200),
      updatedAt: new Date().toISOString(),
    };
    updateVault((prev) => {
      const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
      return {
        ...prev,
        featuresV10: {
          ...prev10,
          digitalWallet: {
            ...prev10.digitalWallet,
            passwords: [entry, ...prev10.digitalWallet.passwords],
          },
        },
      };
    });
    setCredService('');
    setCredUser('');
    setCredPass('');
    setCredUrl('');
    setCredNotes('');
  };

  const saveFaydaDetails = (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.chime();
    const cleanFan = fanInput.replace(/[^\d-]/g, '').slice(0, 24);
    const cleanFin = finInput.replace(/[^\d-]/g, '').slice(0, 20);
    updateVault((prev) => {
      const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
      return {
        ...prev,
        featuresV10: {
          ...prev10,
          digitalWallet: {
            ...prev10.digitalWallet,
            faydaId: {
              ...prev10.digitalWallet.faydaId,
              fan16: cleanFan,
              fin12: cleanFin,
              fullName: sanitizePlainText(faydaName, 100),
              dateOfBirth: sanitizePlainText(faydaDob, 20),
              phone: sanitizePlainText(faydaPhone, 30),
              issueDate: sanitizePlainText(faydaIssue, 20),
              expiryDate: sanitizePlainText(faydaExpiry, 20),
              updatedAt: new Date().toISOString(),
            },
          },
        },
      };
    });
    setFaydaStatus('Fayda Digital National ID details encrypted & saved inside vault.');
    setTimeout(() => setFaydaStatus(''), 3500);
  };

  const handleFaydaFileUpload = async (side: 'front' | 'back', file: File | undefined) => {
    if (!file) return;
    SoundFX.click();
    incrementUpload();
    setFaydaStatus(`Encrypting Fayda ${side} document with AES-256-GCM...`);
    try {
      const oldBlobId =
        side === 'front' ? wallet.faydaId.frontBlobId : wallet.faydaId.backBlobId;
      if (oldBlobId) {
        await deleteEncryptedMediaBlob(oldBlobId);
      }

      const saved = await saveEncryptedMediaFile({
        file,
        fileName: file.name,
        encryptMediaBytes,
        idPrefix: `fayda_${side}`,
      });

      let cloudUrl: string | undefined;
      const cfg = resolveCloudConnectorConfig(vault.finance.cloudConnectors);
      if (cfg.cloudinaryConfigured && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        const up = await uploadToCloudinary(file, `${DEFAULT_CLOUDINARY_FOLDER}/fayda_id`, {
          cloudName: cfg.cloudName,
          uploadPreset: cfg.uploadPreset,
          fileName: `fayda_${side}_${Date.now()}`,
        }).catch(() => null);
        if (up?.ok) cloudUrl = up.secureUrl;
      }

      updateVault((prev) => {
        const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
        const prevFayda = prev10.digitalWallet.faydaId;
        return {
          ...prev,
          featuresV10: {
            ...prev10,
            digitalWallet: {
              ...prev10.digitalWallet,
              faydaId: {
                ...prevFayda,
                ...(side === 'front'
                  ? { frontBlobId: saved.blobId, frontFileName: file.name, frontCloudUrl: cloudUrl || prevFayda.frontCloudUrl }
                  : { backBlobId: saved.blobId, backFileName: file.name, backCloudUrl: cloudUrl || prevFayda.backCloudUrl }),
                updatedAt: new Date().toISOString(),
              },
            },
          },
        };
      });

      const objUrl = URL.createObjectURL(file);
      if (side === 'front') {
        setFrontPreviewUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return objUrl;
        });
      } else {
        setBackPreviewUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return objUrl;
        });
      }
      SoundFX.chime();
      setFaydaStatus(`Fayda ${side} encrypted & stored locally in IndexedDB!`);
    } catch (err) {
      setFaydaStatus(err instanceof Error ? err.message : 'Failed to encrypt Fayda file.');
    } finally {
      decrementUpload();
    }
  };

  const decryptAndPreviewFayda = async (side: 'front' | 'back') => {
    const blobId = side === 'front' ? wallet.faydaId.frontBlobId : wallet.faydaId.backBlobId;
    if (!blobId) return;
    SoundFX.click();
    try {
      const dec = await loadEncryptedMediaBlob(blobId, decryptMediaBytes);
      if (!dec) {
        setFaydaStatus('Encrypted local file not found on this device.');
        return;
      }
      const objUrl = URL.createObjectURL(dec.blob);
      if (side === 'front') {
        setFrontPreviewUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return objUrl;
        });
      } else {
        setBackPreviewUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return objUrl;
        });
      }
    } catch {
      setFaydaStatus('Unable to decrypt Fayda file.');
    }
  };

  const credStrength = evaluatePasswordStrength(credPass);

  return (
    <div className="lifeos-vault-print-blocked space-y-5">
      {!unlocked ? (
        <div className="glass-panel rounded-3xl p-6 max-w-md mx-auto border border-[#F5B041]/40 space-y-4 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#F5B041]/15 border border-[#F5B041]/40 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6 text-[#F5B041]" />
          </div>
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              {hasLockPin
                ? 'Secondary Lock: Digital Wallet & Ethiopian Fayda ID'
                : 'Set Wallet & Fayda ID Lock PIN'}
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              {hasLockPin
                ? 'Cards, Telebirr/CBE numbers, passwords, and your Ethiopian National ID (FAN/FIN) require your Wallet PIN to reveal.'
                : 'Create a dedicated Wallet PIN (4+ digits) to double-lock your cards, passwords, and Fayda Digital ID.'}
            </p>
          </div>
          {lockError && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
              {lockError}
            </div>
          )}
          <form onSubmit={handleSetOrUnlock} className="space-y-3 text-left">
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder={hasLockPin ? 'Enter Wallet Lock PIN...' : 'Create Wallet PIN (4+ chars)'}
              className="w-full min-h-[44px] px-3 rounded-xl bg-black/60 border border-white/15 text-sm text-white text-center tracking-widest"
            />
            {!hasLockPin && (
              <input
                type="password"
                value={confirmPinInput}
                onChange={(e) => setConfirmPinInput(e.target.value)}
                placeholder="Confirm Wallet PIN"
                className="w-full min-h-[44px] px-3 rounded-xl bg-black/60 border border-white/15 text-sm text-white text-center tracking-widest"
              />
            )}
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#F5B041] to-[#D97706] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Unlock className="w-4 h-4" />
              {hasLockPin ? 'Unlock Digital Wallet & Fayda ID' : 'Set Lock PIN & Enter Wallet'}
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Header & Sub-tabs */}
          <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border border-[#00F0FF]/30">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'cards', label: `Cards & Ethiopian Banks (${wallet.cards.length})`, icon: CreditCard },
                { id: 'passwords', label: `Passwords Vault (${wallet.passwords.length})`, icon: KeyRound },
                { id: 'fayda', label: 'Ethiopian National ID (Fayda)', icon: FileBadge2 },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => { SoundFX.click(); setSubSection(t.id as typeof subSection); }}
                    className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                      subSection === t.id ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" /> {t.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => { SoundFX.lock(); setUnlocked(false); }}
              className="min-h-[38px] px-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs font-semibold text-rose-300 flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" /> Lock Wallet
            </button>
          </div>

          {clipNotice && (
            <div className="rounded-xl bg-[#00F0FF]/12 border border-[#00F0FF]/35 px-4 py-2.5 text-xs text-[#00F0FF] flex items-center justify-between">
              <span>{clipNotice}</span>
              {clipSecondsLeft > 0 && <span className="font-mono font-bold">{clipSecondsLeft}s</span>}
            </div>
          )}

          {/* SUBTAB 1: CARDS & ETHIOPIAN BANK ACCOUNTS */}
          {subSection === 'cards' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <form onSubmit={addCard} className="glass-panel rounded-2xl p-5 space-y-3">
                <h4 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-[#F5B041]" /> Add Card / Bank / Telebirr Account
                </h4>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={cardLabel}
                    onChange={(e) => setCardLabel(e.target.value)}
                    placeholder="Label (e.g. CBE Main, Telebirr)"
                    className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                  />
                  <select
                    value={cardProvider}
                    onChange={(e) => setCardProvider(e.target.value as CardProviderV10)}
                    className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                  >
                    {CARD_PROVIDERS.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
                <input
                  type="text"
                  required
                  value={cardNumber}
                  onChange={(e) => setCardNumber(e.target.value)}
                  placeholder="Card / Bank Account / Telebirr Phone Number"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={cardExpiry}
                    onChange={(e) => setCardExpiry(e.target.value)}
                    placeholder="MM/YY"
                    className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
                  />
                  <input
                    type="password"
                    value={cardCvv}
                    onChange={(e) => setCardCvv(e.target.value)}
                    placeholder="CVV / PIN"
                    className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
                  />
                  <input
                    type="text"
                    value={cardHolder}
                    onChange={(e) => setCardHolder(e.target.value)}
                    placeholder="Holder Name"
                    className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                  />
                </div>
                <input
                  type="text"
                  value={cardNotes}
                  onChange={(e) => setCardNotes(e.target.value)}
                  placeholder="Branch / IBAN / Optional Note"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <button
                  type="submit"
                  className="w-full min-h-[42px] rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Encrypt &amp; Save Account
                </button>
              </form>

              <div className="space-y-3">
                {wallet.cards.length === 0 ? (
                  <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">
                    No encrypted cards or bank accounts saved yet. Add CBE, Telebirr, Bank of Abyssinia, Visa, or Mastercard securely on the left.
                  </div>
                ) : (
                  wallet.cards.map((c) => {
                    const isRev = Boolean(revealedIds[c.id]);
                    return (
                      <div key={c.id} className="glass-panel rounded-2xl p-4 border border-[#F5B041]/30 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="px-2 py-0.5 rounded-md bg-[#F5B041]/15 text-[#F5B041] text-[10px] font-bold mr-2">
                              {c.provider}
                            </span>
                            <span className="font-display font-bold text-white text-sm">{c.label}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setRevealedIds((p) => ({ ...p, [c.id]: !p[c.id] }))}
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer"
                              title={isRev ? 'Mask details' : 'Reveal details'}
                            >
                              {isRev ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => copyWith15sWipe(c.cardNumber, c.label)}
                              className="px-2.5 py-1 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" /> Copy
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateVault((prev) => {
                                  const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
                                  return {
                                    ...prev,
                                    featuresV10: {
                                      ...prev10,
                                      digitalWallet: {
                                        ...prev10.digitalWallet,
                                        cards: prev10.digitalWallet.cards.filter((x) => x.id !== c.id),
                                      },
                                    },
                                  };
                                })
                              }
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="font-mono text-sm text-[#00F0FF] tracking-wider">
                          {isRev ? c.cardNumber : maskSensitive(c.cardNumber)}
                        </div>
                        <div className="flex flex-wrap gap-4 text-[11px] text-slate-400">
                          <span>Holder: {c.holderName || 'Harun'}</span>
                          {c.expiry && <span>Exp: {c.expiry}</span>}
                          {c.cvv && <span>CVV/PIN: {isRev ? c.cvv : '•••'}</span>}
                        </div>
                        {c.notes && <div className="text-[11px] text-slate-300">{c.notes}</div>}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* SUBTAB 2: PASSWORDS & WALLET CREDENTIALS */}
          {subSection === 'passwords' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <form onSubmit={addCredential} className="glass-panel rounded-2xl p-5 space-y-3">
                <h4 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-[#00F0FF]" /> Save Encrypted Login Credential
                </h4>
                <input
                  type="text"
                  required
                  value={credService}
                  onChange={(e) => setCredService(e.target.value)}
                  placeholder="Service / App Name (e.g. GitHub, University Portal, Gmail)"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <input
                  type="text"
                  value={credUser}
                  onChange={(e) => setCredUser(e.target.value)}
                  placeholder="Email / Username / Phone"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">Password</span>
                    {credPass && (
                      <span className={credStrength.valid ? 'text-emerald-400' : 'text-[#F5B041]'}>
                        {credStrength.label}
                      </span>
                    )}
                  </div>
                  <input
                    type="password"
                    required
                    value={credPass}
                    onChange={(e) => setCredPass(e.target.value)}
                    placeholder="Password / Recovery PIN"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
                  />
                </div>
                <input
                  type="text"
                  value={credUrl}
                  onChange={(e) => setCredUrl(e.target.value)}
                  placeholder="URL (optional)"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <button
                  type="submit"
                  className="w-full min-h-[42px] rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Save Password to Vault
                </button>
              </form>

              <div className="space-y-2.5">
                {wallet.passwords.length === 0 ? (
                  <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">
                    No saved passwords here yet. Every password stays encrypted inside AES-256-GCM.
                  </div>
                ) : (
                  wallet.passwords.map((p) => {
                    const isRev = Boolean(revealedIds[p.id]);
                    const audit = evaluatePasswordStrength(p.password);
                    return (
                      <div key={p.id} className="glass-panel rounded-2xl p-4 space-y-2 border border-white/10">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-display font-bold text-white text-sm">{p.service}</div>
                            <div className="text-xs text-slate-400">{p.username}</div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${audit.valid ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
                              {audit.label}
                            </span>
                            <button
                              type="button"
                              onClick={() => setRevealedIds((r) => ({ ...r, [p.id]: !r[p.id] }))}
                              className="p-1.5 rounded-lg bg-white/5 text-slate-300 cursor-pointer"
                            >
                              {isRev ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => copyWith15sWipe(p.password, `${p.service} password`)}
                              className="px-2.5 py-1 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" /> Copy
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateVault((prev) => {
                                  const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
                                  return {
                                    ...prev,
                                    featuresV10: {
                                      ...prev10,
                                      digitalWallet: {
                                        ...prev10.digitalWallet,
                                        passwords: prev10.digitalWallet.passwords.filter((x) => x.id !== p.id),
                                      },
                                    },
                                  };
                                })
                              }
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="font-mono text-xs text-emerald-300">
                          {isRev ? p.password : '••••••••••••'}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* SUBTAB 3: ETHIOPIAN NATIONAL ID (FAYDA FAN/FIN + OTP PORTAL BRIDGE) */}
          {subSection === 'fayda' && (
            <div className="space-y-5">
              <div className="glass-panel rounded-2xl p-5 border border-[#00F0FF]/35 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="font-display font-bold text-white text-base flex items-center gap-2">
                      <FileBadge2 className="w-5 h-5 text-[#00F0FF]" /> Ethiopian Digital National ID (Fayda FAN / FIN)
                    </h4>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Zero-trust AES-256-GCM vault for your 16-digit FAN, 12-digit FIN, and encrypted Front/Back PDF or Photo copies.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { SoundFX.click(); setOtpModalOpen(true); }}
                    className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#10B981] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" /> Fetch Official Fayda Digital ID (OTP Portal Bridge)
                  </button>
                </div>

                {faydaStatus && (
                  <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-200 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{faydaStatus}</span>
                  </div>
                )}

                <form onSubmit={saveFaydaDetails} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">16-Digit Fayda Alias Number (FAN)</label>
                    <input
                      type="text"
                      value={fanInput}
                      onChange={(e) => setFanInput(e.target.value)}
                      placeholder="1234-5678-9012-3456"
                      className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">12-Digit Fayda Identification Number (FIN)</label>
                    <input
                      type="text"
                      value={finInput}
                      onChange={(e) => setFinInput(e.target.value)}
                      placeholder="1234-5678-9012"
                      className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Full Legal Name</label>
                    <input
                      type="text"
                      value={faydaName}
                      onChange={(e) => setFaydaName(e.target.value)}
                      placeholder="Full Name on Fayda Card"
                      className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Date of Birth</label>
                    <input
                      type="date"
                      value={faydaDob}
                      onChange={(e) => setFaydaDob(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Registered Phone</label>
                    <input
                      type="text"
                      value={faydaPhone}
                      onChange={(e) => setFaydaPhone(e.target.value)}
                      placeholder="+251 9..."
                      className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Issue Date</label>
                      <input
                        type="date"
                        value={faydaIssue}
                        onChange={(e) => setFaydaIssue(e.target.value)}
                        className="w-full min-h-[42px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-[11px] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Expiry Date</label>
                      <input
                        type="date"
                        value={faydaExpiry}
                        onChange={(e) => setFaydaExpiry(e.target.value)}
                        className="w-full min-h-[42px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-[11px] text-white"
                      />
                    </div>
                  </div>
                  <div className="md:col-span-2 lg:col-span-3 flex flex-wrap gap-2">
                    <button
                      type="submit"
                      className="min-h-[42px] px-5 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      Save Fayda Metadata
                    </button>
                    {fanInput && (
                      <button
                        type="button"
                        onClick={() => copyWith15sWipe(fanInput, 'Fayda FAN')}
                        className="min-h-[42px] px-4 rounded-xl bg-white/10 text-xs font-semibold text-[#00F0FF] flex items-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy FAN (15s Wipe)
                      </button>
                    )}
                    {finInput && (
                      <button
                        type="button"
                        onClick={() => copyWith15sWipe(finInput, 'Fayda FIN')}
                        className="min-h-[42px] px-4 rounded-xl bg-white/10 text-xs font-semibold text-emerald-300 flex items-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy FIN (15s Wipe)
                      </button>
                    )}
                  </div>
                </form>

                {/* Front & Back Encrypted Fayda Copy Uploaders */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-white/10">
                  {(['front', 'back'] as const).map((side) => {
                    const blobId = side === 'front' ? wallet.faydaId.frontBlobId : wallet.faydaId.backBlobId;
                    const fileName = side === 'front' ? wallet.faydaId.frontFileName : wallet.faydaId.backFileName;
                    const previewUrl = side === 'front' ? frontPreviewUrl : backPreviewUrl;
                    const inputRef = side === 'front' ? frontInputRef : backInputRef;
                    return (
                      <div key={side} className="p-4 rounded-2xl bg-black/45 border border-white/10 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-bold text-white capitalize">
                            Fayda ID {side} Copy (Image or PDF)
                          </div>
                          <span className="text-[10px] font-mono text-emerald-400">
                            {blobId ? 'AES-256-GCM Encrypted' : 'Not Uploaded'}
                          </span>
                        </div>
                        <input
                          ref={inputRef}
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            handleFaydaFileUpload(side, f);
                          }}
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => inputRef.current?.click()}
                            className="min-h-[38px] px-3 rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" /> {blobId ? 'Replace Encrypted Copy' : `Upload ${side}`}
                          </button>
                          {blobId && (
                            <button
                              type="button"
                              onClick={() => decryptAndPreviewFayda(side)}
                              className="min-h-[38px] px-3 rounded-xl bg-white/10 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" /> Decrypt &amp; View
                            </button>
                          )}
                        </div>
                        {fileName && <div className="text-[11px] text-slate-400 truncate">File: {fileName}</div>}
                        {previewUrl && (
                          <div className="space-y-2">
                            {fileName?.toLowerCase().endsWith('.pdf') ? (
                              <iframe src={previewUrl} title={`Fayda ${side}`} className="w-full h-48 rounded-xl border border-white/15 bg-white" />
                            ) : (
                              <img src={previewUrl} alt={`Fayda ${side}`} className="w-full max-h-48 object-contain rounded-xl border border-white/15 bg-black" />
                            )}
                            <a
                              href={previewUrl}
                              download={fileName || `harun-fayda-${side}`}
                              className="inline-flex items-center gap-1.5 text-xs text-emerald-300 hover:underline"
                            >
                              <Download className="w-3.5 h-3.5" /> Download Decrypted Copy
                            </a>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Official Fayda OTP Portal Bridge Modal */}
          {otpModalOpen && (
            <div className="fixed inset-0 z-modal bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="glass-panel rounded-3xl max-w-lg w-full p-6 border border-[#00F0FF]/45 space-y-4">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-6 h-6 text-[#00F0FF] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-display text-lg font-bold text-white">
                      Official Ethiopian Fayda OTP Portal Bridge
                    </h3>
                    <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                      For zero-risk security, official Fayda OTPs are verified strictly on the National ID Program of Ethiopia portal—never captured inside third-party forms.
                    </p>
                  </div>
                </div>
                <ol className="space-y-2 text-xs text-slate-200 list-decimal list-inside bg-black/45 p-4 rounded-2xl border border-white/10">
                  <li>Click the official portal link below (`resident.fayda.et`) and enter your FAN or FIN.</li>
                  <li>Verify the SMS OTP sent directly to your registered Ethiopian Ethio Telecom / Safaricom number.</li>
                  <li>Download your official Digital Fayda e-Card PDF/image from the portal.</li>
                  <li>Drop the downloaded file right back into your AES-256-GCM Front/Back uploader above!</li>
                </ol>
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/30 text-[11px] text-amber-200 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Zero raw OTP tokens or third-party credentials are ever stored or relayed.</span>
                </div>
                <div className="flex flex-wrap gap-2 justify-end">
                  <a
                    href="https://resident.fayda.et"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#10B981] text-slate-950 font-bold text-xs inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-4 h-4" /> Open resident.fayda.et
                  </a>
                  <button
                    type="button"
                    onClick={() => setOtpModalOpen(false)}
                    className="min-h-[42px] px-4 rounded-xl bg-white/10 text-xs font-semibold text-white cursor-pointer"
                  >
                    Close &amp; Import Here
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
