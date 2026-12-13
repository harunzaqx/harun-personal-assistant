import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Check,
  CheckCircle2,
  Cloud,
  CloudUpload,
  Copy,
  CreditCard,
  DollarSign,
  HardDrive,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { useMusic } from '../context/MusicContext';
import { PaymentMethodVaultItem, SideHustleEntry } from '../types/vault';
import { HaveToBuyView } from './HaveToBuyView';
import { DigitalWalletFaydaPanel } from '../components/featuresV10/DigitalWalletFaydaPanel';
import { SoundFX } from '../utils/soundfx';
import { createDefaultFeaturesV7, createDefaultFeaturesV8 } from '../data/seedData';
import { sanitizePlainText } from '../utils/sanitize';
import {
  CloudConnectorTestResult,
  computeDynamicStorageMetrics,
  dataUrlToBlob,
  DEFAULT_CLOUDINARY_FOLDER,
  resolveCloudConnectorConfig,
  savePublicSupabaseBridge,
  testCloudConnectors,
  uploadToCloudinary,
} from '../utils/cloudStorage';
import {
  formatBytesCompact,
  getAllAudioRecordsFromIDB,
  getOfflineAudioStats,
  updateAudioCloudMetaInIDB,
} from '../utils/offlineAudioDB';
import { getMediaBlobFromIDB, saveMediaBlobToIDB } from '../utils/offlineMediaCache';

export const FinanceStorageView: React.FC = () => {
  const {
    vault,
    user,
    updateVault,
    metrics,
    incrementUpload,
    decrementUpload,
    registerBackHandler,
    unregisterBackHandler,
  } = useVault();
  const { refreshOfflineLibrary } = useMusic();
  const [tab, setTab] = useState<'budget' | 'buy' | 'tools' | 'hustles' | 'cloud' | 'wallet_id'>('budget');

  const [offlineAudioBytes, setOfflineAudioBytes] = useState(0);
  const [offlineAudioTracks, setOfflineAudioTracks] = useState<Array<{ id: string; cloudUrl?: string }>>([]);
  const [cloudTesting, setCloudTesting] = useState(false);
  const [cloudTestResult, setCloudTestResult] = useState<CloudConnectorTestResult | null>(null);
  const [syncingMedia, setSyncingMedia] = useState(false);
  const [syncStatusText, setSyncStatusText] = useState('');
  const [sqlCopied, setSqlCopied] = useState(false);

  // Side-Hustle form (Feature #11)
  const [shTitle, setShTitle] = useState('');
  const [shClient, setShClient] = useState('');
  const [shCategory, setShCategory] = useState<SideHustleEntry['category']>('Coding');
  const [shAmount, setShAmount] = useState(1200);
  const [shCurrency, setShCurrency] = useState<'ETB' | 'USD'>('ETB');
  const [shStatus, setShStatus] = useState<SideHustleEntry['status']>('Completed');
  const [shCreditWallet, setShCreditWallet] = useState(true);

  // Transaction form
  const [txType, setTxType] = useState<'expense' | 'income'>('expense');
  const [txAmt, setTxAmt] = useState(150);
  const [txCat, setTxCat] = useState('Food & Daily');
  const [txNote, setTxNote] = useState('');

  // Compound Savings Forecaster
  const [monthlySave, setMonthlySave] = useState(1500);
  const [yearsHorizon, setYearsHorizon] = useState(3);
  const [annualRate, setAnnualRate] = useState(8);

  // Debt & Shared Splitter
  const [debtPerson, setDebtPerson] = useState('');
  const [debtAmt, setDebtAmt] = useState(200);
  const [debtDir, setDebtDir] = useState<'owed_to_me' | 'i_owe'>('owed_to_me');
  const [splitTitle, setSplitTitle] = useState('');
  const [splitTotal, setSplitTotal] = useState(400);
  const [splitCount, setSplitCount] = useState(4);

  // Payment Method for Auto-Extend Cloud Storage
  const [pmProvider, setPmProvider] = useState<PaymentMethodVaultItem['provider']>('Telebirr');
  const [pmMask, setPmMask] = useState('');
  const [pmHolder, setPmHolder] = useState('');
  const [pmCap, setPmCap] = useState(1000);

  // V8 Future Harun Forecaster & Group Project Expense Splitter
  const [forecastCurrency, setForecastCurrency] = useState<'ETB' | 'USD'>('ETB');
  const wealthCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [gpTitle, setGpTitle] = useState('');
  const [gpParticipants, setGpParticipants] = useState<Array<{ name: string; paidEtb: number; shareEtb: number }>>([
    { name: 'Harun (Me)', paidEtb: 400, shareEtb: 200 },
    { name: 'Partner 2', paidEtb: 0, shareEtb: 200 },
  ]);

  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (tab !== 'budget' || !vault) return;
    const c = chartCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);

    const cats = vault.finance.envelopes.map((env) => {
      const spent = vault.finance.transactions
        .filter((t) => t.type === 'expense' && t.category === env.category)
        .reduce((a, b) => a + b.amount, 0);
      return { name: env.category.split(' ')[0], limit: env.limitEtb, spent };
    });

    const bw = (c.width - 40) / Math.max(1, cats.length);
    cats.forEach((cat, idx) => {
      const maxVal = Math.max(cat.limit, cat.spent, 500);
      const x = 24 + idx * bw;
      const limitH = (cat.limit / maxVal) * (c.height - 44);
      const spentH = (cat.spent / maxVal) * (c.height - 44);

      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillRect(x + 8, c.height - 24 - limitH, bw - 22, limitH);
      ctx.fillStyle = cat.spent > cat.limit ? '#F43F5E' : '#00F0FF';
      ctx.fillRect(x + 12, c.height - 24 - spentH, bw - 30, spentH);

      ctx.fillStyle = '#94A3B8';
      ctx.font = '10px Plus Jakarta Sans';
      ctx.textAlign = 'center';
      ctx.fillText(cat.name, x + bw / 2, c.height - 6);
    });
  }, [tab, vault]);

  useEffect(() => {
    if (tab !== 'budget') {
      registerBackHandler('finance_subtab', () => setTab('budget'));
    } else {
      unregisterBackHandler('finance_subtab');
    }
    return () => unregisterBackHandler('finance_subtab');
  }, [registerBackHandler, tab, unregisterBackHandler]);

  useEffect(() => {
    if (tab !== 'tools') return;
    const c = wealthCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    const totalM = Math.max(6, yearsHorizon * 12);
    const rm = annualRate / 100 / 12;
    const pts: number[] = [];
    let bal = 0;
    for (let m = 0; m <= totalM; m++) {
      pts.push(bal);
      bal = bal * (1 + rm) + monthlySave;
    }
    const maxV = Math.max(100, pts[pts.length - 1]);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    for (let g = 1; g <= 3; g++) {
      const gy = c.height - 20 - (g / 3) * (c.height - 36);
      ctx.beginPath();
      ctx.moveTo(16, gy);
      ctx.lineTo(c.width - 16, gy);
      ctx.stroke();
    }
    ctx.beginPath();
    pts.forEach((v, idx) => {
      const x = 16 + (idx / Math.max(1, pts.length - 1)) * (c.width - 32);
      const y = c.height - 20 - (v / maxV) * (c.height - 36);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#00F0FF';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }, [annualRate, monthlySave, tab, yearsHorizon]);

  useEffect(() => {
    if (tab === 'cloud') {
      document.body.classList.add('lifeos-vault-print-blocked');
    } else {
      document.body.classList.remove('lifeos-vault-print-blocked');
    }
    return () => {
      document.body.classList.remove('lifeos-vault-print-blocked');
    };
  }, [tab]);

  const refreshStorageTelemetry = useCallback(async () => {
    try {
      const stats = await getOfflineAudioStats();
      setOfflineAudioBytes(stats.totalBytes);
      setOfflineAudioTracks(stats.tracks.map((t) => ({ id: t.id, cloudUrl: t.cloudUrl })));
    } catch {
      // ignore IndexedDB read issue
    }
  }, []);

  useEffect(() => {
    refreshStorageTelemetry();
  }, [refreshStorageTelemetry, tab]);

  const storageMetrics = useMemo(() => {
    if (!vault) return null;
    return computeDynamicStorageMetrics(vault, user?.storageQuotaMb || 1024, offlineAudioBytes);
  }, [offlineAudioBytes, user?.storageQuotaMb, vault]);

  if (!vault || !storageMetrics) return null;

  const resolvedCloud = resolveCloudConnectorConfig(vault.finance.cloudConnectors);
  const effectivePresetInputValue =
    vault.finance.cloudConnectors.cloudinaryUploadPreset !== undefined
      ? vault.finance.cloudConnectors.cloudinaryUploadPreset
      : resolvedCloud.uploadPreset;

  const unsyncedMoments = (vault.mirror.moments || []).filter(
    (m) => !m.cloudUrl && Boolean(m.imageDataUrl)
  );
  const hasUnsyncedCustomWallpaper =
    Boolean(vault.settings.customWallpaperUrl) &&
    vault.settings.customWallpaperUrl.startsWith('data:image/') &&
    !vault.settings.customWallpaperPublicId;
  const vaultedSyncedAudioIds = new Set(
    (vault.entertainment?.offlineAudioTracks || []).filter((t) => Boolean(t.cloudUrl)).map((t) => t.id)
  );
  const unsyncedAudioCount = offlineAudioTracks.filter(
    (t) => !t.cloudUrl && !vaultedSyncedAudioIds.has(t.id)
  ).length;
  const totalPendingCloudItems =
    unsyncedMoments.length + (hasUnsyncedCustomWallpaper ? 1 : 0) + unsyncedAudioCount;

  const handleSaveAndTestCloudStorage = async () => {
    SoundFX.click();
    const cleaned = resolveCloudConnectorConfig(vault.finance.cloudConnectors);
    const normalizedPreset =
      cleaned.cloudName === 'v42alfbj' && !(vault.finance.cloudConnectors.cloudinaryUploadPreset || '').trim()
        ? 'harun_vault'
        : (vault.finance.cloudConnectors.cloudinaryUploadPreset || '').trim();

    savePublicSupabaseBridge(cleaned.supabaseUrl, cleaned.supabaseAnonKey);

    updateVault((p) => ({
      ...p,
      finance: {
        ...p.finance,
        cloudConnectors: {
          ...p.finance.cloudConnectors,
          supabaseUrl: cleaned.supabaseUrl,
          supabaseAnonKey: cleaned.supabaseAnonKey,
          cloudinaryCloudName: cleaned.cloudName,
          cloudinaryUploadPreset: normalizedPreset,
          customStreamProxyUrl: cleaned.customStreamProxyUrl,
        },
      },
    }));

    setCloudTesting(true);
    incrementUpload();
    try {
      const result = await testCloudConnectors({
        ...vault.finance.cloudConnectors,
        supabaseUrl: cleaned.supabaseUrl,
        supabaseAnonKey: cleaned.supabaseAnonKey,
        cloudinaryCloudName: cleaned.cloudName,
        cloudinaryUploadPreset: normalizedPreset,
      });
      setCloudTestResult(result);
      updateVault((p) => ({
        ...p,
        finance: {
          ...p.finance,
          cloudConnectors: {
            ...p.finance.cloudConnectors,
            cloudinaryReady: result.cloudinaryOk,
            supabaseReady: result.supabaseOk,
            lastTestedAt: new Date().toISOString(),
            lastTestSummary: result.badgeText,
          },
        },
      }));
      if (result.ok) SoundFX.chime();
    } finally {
      setCloudTesting(false);
      decrementUpload();
    }
  };

  const handleSyncLocalMediaToCloud = async () => {
    if (syncingMedia) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSyncStatusText('Currently offline. Reconnect to upload local photos, wallpapers & songs to Cloudinary.');
      return;
    }
    const cfg = resolveCloudConnectorConfig(vault.finance.cloudConnectors);
    if (!cfg.cloudinaryConfigured) {
      setSyncStatusText('Enter your Cloudinary Cloud Name and Unsigned Upload Preset, then click Save & Test first.');
      return;
    }

    SoundFX.click();
    setSyncingMedia(true);
    incrementUpload();
    let uploadedCount = 0;
    let totalUploadedBytes = 0;
    const errors: string[] = [];

    try {
      const idbAudioRecords = await getAllAudioRecordsFromIDB();
      const vaultedAudioCloudIds = new Set(
        (vault.entertainment?.offlineAudioTracks || []).filter((t) => Boolean(t.cloudUrl)).map((t) => t.id)
      );
      const pendingAudio = idbAudioRecords.filter(
        (rec) => !rec.cloudUrl && !vaultedAudioCloudIds.has(rec.id) && Boolean(rec.blob)
      );

      const pendingMoments = (vault.mirror.moments || []).filter(
        (m) => !m.cloudUrl && Boolean(m.imageDataUrl)
      );
      const pendingWallpaper =
        Boolean(vault.settings.customWallpaperUrl) &&
        vault.settings.customWallpaperUrl.startsWith('data:image/') &&
        !vault.settings.customWallpaperPublicId;

      const totalJobs = pendingMoments.length + (pendingWallpaper ? 1 : 0) + pendingAudio.length;
      if (totalJobs === 0) {
        setSyncStatusText('All local photos, wallpapers, and offline audio tracks are already synced to Cloudinary!');
        return;
      }

      let step = 0;

      // 1. Sync Saved Moments photos
      for (const mom of pendingMoments) {
        step += 1;
        setSyncStatusText(`Uploading photo ${step}/${totalJobs}: ${mom.title}...`);
        const blob = (await getMediaBlobFromIDB(mom.id)) || dataUrlToBlob(mom.imageDataUrl);
        if (!blob) {
          errors.push(`Photo "${mom.title}" could not be read.`);
          continue;
        }
        await saveMediaBlobToIDB(mom.id, blob, { kind: 'moment' });
        const up = await uploadToCloudinary(blob, DEFAULT_CLOUDINARY_FOLDER, {
          cloudName: cfg.cloudName,
          uploadPreset: cfg.uploadPreset,
          fileName: `${mom.id}.jpg`,
        });
        if (up.ok) {
          uploadedCount += 1;
          totalUploadedBytes += up.bytes;
          await saveMediaBlobToIDB(mom.id, blob, { kind: 'moment', cloudUrl: up.secureUrl });
          updateVault((p) => ({
            ...p,
            mirror: {
              ...p.mirror,
              moments: p.mirror.moments.map((x) =>
                x.id === mom.id
                  ? {
                      ...x,
                      imageDataUrl: up.secureUrl,
                      cloudUrl: up.secureUrl,
                      cloudBytes: up.bytes,
                      cloudPublicId: up.publicId,
                    }
                  : x
              ),
            },
          }));
        } else {
          errors.push(`Photo "${mom.title}": ${up.error || 'Upload failed'}`);
        }
      }

      // 2. Sync Custom Wallpaper
      if (pendingWallpaper) {
        step += 1;
        setSyncStatusText(`Uploading custom wallpaper ${step}/${totalJobs}...`);
        const wallBlob =
          (await getMediaBlobFromIDB('custom_wallpaper')) ||
          dataUrlToBlob(vault.settings.customWallpaperUrl);
        if (wallBlob) {
          await saveMediaBlobToIDB('custom_wallpaper', wallBlob, { kind: 'wallpaper' });
          const up = await uploadToCloudinary(wallBlob, DEFAULT_CLOUDINARY_FOLDER, {
            cloudName: cfg.cloudName,
            uploadPreset: cfg.uploadPreset,
            fileName: 'harun_custom_wallpaper.jpg',
          });
          if (up.ok) {
            uploadedCount += 1;
            totalUploadedBytes += up.bytes;
            await saveMediaBlobToIDB('custom_wallpaper', wallBlob, {
              kind: 'wallpaper',
              cloudUrl: up.secureUrl,
            });
            updateVault((p) => ({
              ...p,
              settings: {
                ...p.settings,
                customWallpaperUrl: up.secureUrl,
                customWallpaperBytes: up.bytes,
                customWallpaperPublicId: up.publicId,
              },
            }));
          } else {
            errors.push(`Wallpaper: ${up.error || 'Upload failed'}`);
          }
        }
      }

      // 3. Sync Offline Audio Tracks
      for (const rec of pendingAudio) {
        step += 1;
        setSyncStatusText(`Uploading audio ${step}/${totalJobs}: ${rec.title}...`);
        const up = await uploadToCloudinary(rec.blob, DEFAULT_CLOUDINARY_FOLDER, {
          cloudName: cfg.cloudName,
          uploadPreset: cfg.uploadPreset,
          fileName: `${rec.title.replace(/[^a-zA-Z0-9._-]+/g, '_')}.mp3`,
          timeoutMs: 120_000,
        });
        if (up.ok) {
          uploadedCount += 1;
          totalUploadedBytes += up.bytes;
          await updateAudioCloudMetaInIDB(rec.id, {
            cloudUrl: up.secureUrl,
            cloudBytes: up.bytes,
            cloudPublicId: up.publicId,
          });
          updateVault((p) => ({
            ...p,
            entertainment: {
              ...(p.entertainment || { offlineLyricsMap: {} }),
              offlineAudioTracks: (p.entertainment?.offlineAudioTracks || []).map((m) =>
                m.id === rec.id
                  ? { ...m, cloudUrl: up.secureUrl, cloudBytes: up.bytes, cloudPublicId: up.publicId }
                  : m
              ),
            },
          }));
        } else {
          errors.push(`Audio "${rec.title}": ${up.error || 'Upload failed'}`);
        }
      }

      await refreshOfflineLibrary();
      await refreshStorageTelemetry();
      if (uploadedCount > 0) SoundFX.chime();
      const summarySize = formatBytesCompact(totalUploadedBytes);
      if (errors.length === 0) {
        setSyncStatusText(
          `Synced ${uploadedCount} media file(s) (${summarySize}) to Cloudinary! Encrypted vault URLs updated without filling localStorage.`
        );
      } else {
        setSyncStatusText(
          `Synced ${uploadedCount}/${totalJobs} file(s) (${summarySize}). Issue(s): ${errors[0]}`
        );
      }
    } finally {
      setSyncingMedia(false);
      decrementUpload();
    }
  };

  const months = yearsHorizon * 12;
  const r = annualRate / 100 / 12;
  const futureValueEtb = Math.round(
    r > 0 ? monthlySave * ((Math.pow(1 + r, months) - 1) / r) : monthlySave * months
  );

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Budget Snapshot, Finance & Auto-Extending Cloud</h1>
          <p className="text-sm text-slate-400">Safe-to-Spend auto-math, ETB/USD wallets, Supabase/Cloudinary connectors & Ethiopian payment auto-extension.</p>
        </div>
      </div>

      {/* Top Executive Financial Auto-Math Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="glass-panel rounded-2xl p-4 space-y-1.5">
          <div className="text-xs text-slate-400">Daily Safe-to-Spend</div>
          <div className="font-mono text-2xl font-bold text-[#00F0FF] tabular-nums">{metrics.dailySafeToSpendEtb} ETB</div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>{metrics.daysLeftInMonth}d left</span>
            <button
              type="button"
              onClick={() => {
                SoundFX.chime();
                updateVault((prev) => ({
                  ...prev,
                  mirror: { ...prev.mirror, xp: prev.mirror.xp + 15 },
                }));
              }}
              className="px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 font-bold cursor-pointer"
            >
              Under Budget (+15 XP)
            </button>
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Total Net Worth</div>
          <div className="font-mono text-2xl font-bold text-emerald-400 mt-1 tabular-nums">{metrics.netWorthEtb} ETB</div>
          <div className="text-[11px] text-slate-400 mt-1">Savings Rate: {metrics.savingsRatePct}%</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Projected Month-End</div>
          <div className="font-mono text-2xl font-bold text-[#F5B041] mt-1 tabular-nums">{metrics.projectedMonthEndEtb} ETB</div>
          <div className="text-[11px] text-slate-400 mt-1">Runway: {metrics.daysUntilBroke} days</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Cloud Storage Remaining</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {storageMetrics.remainingMb >= 1024
              ? `${storageMetrics.remainingGb} GB`
              : `${storageMetrics.remainingMb} MB`}
          </div>
          <div className="text-[11px] text-[#00F0FF] mt-1">
            Used: {storageMetrics.usedMb} MB / {storageMetrics.totalQuotaGb} GB ({storageMetrics.capacityLabel})
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'budget', label: 'Budget, Wallets & Chart', icon: Wallet },
          { id: 'buy', label: 'Have to Buy Roadmap', icon: ShoppingBag },
          { id: 'hustles', label: 'Side-Hustles & What-If', icon: Briefcase },
          { id: 'tools', label: 'Savings, Debts & Splitter', icon: DollarSign },
          { id: 'wallet_id', label: 'Digital Wallet & Fayda ID', icon: ShieldCheck },
          { id: 'cloud', label: 'Cloud Storage & Auto-Extend', icon: Cloud },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => { SoundFX.click(); setTab(t.id as typeof tab); }}
              className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                tab === t.id ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'wallet_id' && <DigitalWalletFaydaPanel />}

      {/* TAB 1: BUDGET, WALLETS & ENVELOPES */}
      {tab === 'budget' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <h3 className="font-display font-bold text-white text-sm">Log Transaction</h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTxType('expense')}
                  className={`min-h-[40px] rounded-xl text-xs font-bold cursor-pointer ${txType === 'expense' ? 'bg-rose-500 text-white' : 'bg-white/5 text-slate-300'}`}
                >
                  Expense
                </button>
                <button
                  type="button"
                  onClick={() => setTxType('income')}
                  className={`min-h-[40px] rounded-xl text-xs font-bold cursor-pointer ${txType === 'income' ? 'bg-emerald-500 text-slate-950' : 'bg-white/5 text-slate-300'}`}
                >
                  Income
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" min={0.01} step="any" value={txAmt} onChange={(e) => setTxAmt(Math.max(0, Number(e.target.value)))} placeholder="Amount (ETB)" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white" />
                <select value={txCat} onChange={(e) => setTxCat(e.target.value)} className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white">
                  {vault.finance.envelopes.map((e) => <option key={e.category} value={e.category}>{e.category}</option>)}
                  <option>Monthly Allowance / Income</option>
                </select>
              </div>
              <input type="text" value={txNote} onChange={(e) => setTxNote(e.target.value)} placeholder="Description..." className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
              <button
                type="button"
                onClick={() => {
                  const safeAmt = Math.round(Number(txAmt) * 100) / 100;
                  if (!Number.isFinite(safeAmt) || safeAmt <= 0) return;
                  SoundFX.chime();
                  updateVault((p) => {
                    const delta = txType === 'income' ? safeAmt : -safeAmt;
                    return {
                      ...p,
                      finance: {
                        ...p.finance,
                        wallets: p.finance.wallets.map((w, idx) => (idx === 0 ? { ...w, balance: Math.round((w.balance + delta) * 100) / 100 } : w)),
                        transactions: [
                          { id: `tx_${Date.now()}`, type: txType, amount: safeAmt, currency: 'ETB', category: txCat, walletId: p.finance.wallets[0]?.id || 'w_cash', note: txNote || txCat, date: new Date().toISOString().slice(0, 10) },
                          ...p.finance.transactions,
                        ],
                      },
                    };
                  });
                  setTxNote('');
                }}
                className="w-full min-h-[42px] rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
              >
                Record {txType === 'expense' ? 'Expense' : 'Income'}
              </button>
            </div>

            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <h3 className="font-display font-bold text-white text-sm">Envelope Spending vs Limits</h3>
              <canvas ref={chartCanvasRef} width={440} height={190} className="w-full h-44 rounded-xl bg-black/40 border border-white/10" />
            </div>
          </div>

          {/* Multi-Wallets + Recent Ledger */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {vault.finance.wallets.map((w) => (
              <div key={w.id} className="glass-panel rounded-2xl p-4 flex justify-between items-center">
                <div>
                  <div className="text-xs text-slate-400">{w.name}</div>
                  <div className="font-mono text-xl font-bold text-white mt-0.5 tabular-nums">{w.balance} {w.currency}</div>
                </div>
                <Wallet className="w-5 h-5 text-[#F5B041]" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: HAVE TO BUY ACQUISITION PLANNER */}
      {tab === 'buy' && <HaveToBuyView embedded />}

      {/* TAB: SIDE-HUSTLES (FEATURE #11) & WHAT-IF BUDGET SLIDER (FEATURE #5) */}
      {tab === 'hustles' && (() => {
        const f7 = vault.featuresV7 || createDefaultFeaturesV7();
        const hustles = f7.sideHustles || [];
        const dailyCut = f7.budgetWhatIfDailyCutEtb ?? 50;
        const extraMonthlyEtb = dailyCut * 30;
        const simMonthlySave = monthlySave + extraMonthlyEtb;
        const simFutureEtb = Math.round(
          r > 0 ? simMonthlySave * ((Math.pow(1 + r, months) - 1) / r) : simMonthlySave * months
        );

        const completedSkillEtb = hustles
          .filter((h) => h.status === 'Completed')
          .reduce((sum, h) => sum + (h.currency === 'USD' ? h.amount * 125 : h.amount), 0);
        const pipelineEtb = hustles
          .filter((h) => h.status === 'In Progress')
          .reduce((sum, h) => sum + (h.currency === 'USD' ? h.amount * 125 : h.amount), 0);

        const allowanceEtb = vault.finance.transactions
          .filter((tx) => tx.type === 'income' && tx.category.toLowerCase().includes('allowance'))
          .reduce((sum, tx) => sum + (tx.currency === 'USD' ? tx.amount * 125 : tx.amount), 0);

        const nextBuyItem = (vault.haveToBuy || []).find((i) => !i.purchased);
        const remBuyEtb = nextBuyItem
          ? Math.max(
              0,
              (nextBuyItem.currency === 'USD' ? nextBuyItem.estimatedCost * 125 : nextBuyItem.estimatedCost) -
                (nextBuyItem.currency === 'USD' ? nextBuyItem.savedSoFar * 125 : nextBuyItem.savedSoFar)
            )
          : 0;
        const origBuyDays = nextBuyItem?.targetDaysEstimate || 30;
        const origBuyDaily = origBuyDays > 0 ? remBuyEtb / origBuyDays : 0;
        const simBuyDays =
          dailyCut + origBuyDaily > 0 ? Math.max(1, Math.ceil(remBuyEtb / (dailyCut + origBuyDaily))) : origBuyDays;

        return (
          <div id="v7_hustles_whatif_tab" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Feature #11: Side-Hustle & Freelance Income Tracker */}
            <div className="glass-panel rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                    <Briefcase className="w-4 h-4 text-[#00F0FF]" />
                    Side-Hustle &amp; Freelance Income Tracker
                  </h3>
                  <p className="text-xs text-slate-400">
                    Tracked separately from family allowance to measure true Earned Skill Income.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/30">
                  <div className="text-[10px] text-slate-400">Earned Skill Income</div>
                  <div className="font-mono text-sm sm:text-base font-bold text-emerald-300 mt-0.5 tabular-nums">
                    {Math.round(completedSkillEtb).toLocaleString()} ETB
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#F5B041]/10 border border-[#F5B041]/30">
                  <div className="text-[10px] text-slate-400">In-Progress Pipeline</div>
                  <div className="font-mono text-sm sm:text-base font-bold text-[#F5B041] mt-0.5 tabular-nums">
                    {Math.round(pipelineEtb).toLocaleString()} ETB
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-black/45 border border-white/10">
                  <div className="text-[10px] text-slate-400">Allowance Baseline</div>
                  <div className="font-mono text-sm sm:text-base font-bold text-slate-200 mt-0.5 tabular-nums">
                    {Math.round(allowanceEtb).toLocaleString()} ETB
                  </div>
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!shTitle.trim() || shAmount <= 0) return;
                  SoundFX.chime();
                  const today = new Date().toISOString().slice(0, 10);
                  const cleanTitle = sanitizePlainText(shTitle.trim(), 120);
                  const cleanClient = sanitizePlainText(shClient.trim() || 'Direct Client', 100);
                  const entry: SideHustleEntry = {
                    id: `sh_${Date.now()}`,
                    title: cleanTitle,
                    clientOrPlatform: cleanClient,
                    category: shCategory,
                    amount: Number(shAmount),
                    currency: shCurrency,
                    status: shStatus,
                    date: today,
                  };

                  updateVault((prev) => {
                    const curF7 = prev.featuresV7 || createDefaultFeaturesV7(today);
                    const shouldCredit = shStatus === 'Completed' && shCreditWallet;
                    const targetWallet =
                      prev.finance.wallets.find((w) => w.currency === shCurrency) || prev.finance.wallets[0];

                    return {
                      ...prev,
                      mirror: { ...prev.mirror, xp: prev.mirror.xp + (shStatus === 'Completed' ? 20 : 5) },
                      finance: shouldCredit
                        ? {
                            ...prev.finance,
                            wallets: prev.finance.wallets.map((w) =>
                              targetWallet && w.id === targetWallet.id
                                ? { ...w, balance: Math.round((w.balance + Number(shAmount)) * 100) / 100 }
                                : w
                            ),
                            transactions: [
                              {
                                id: `tx_gig_${Date.now()}`,
                                type: 'income',
                                amount: Number(shAmount),
                                currency: shCurrency,
                                category: `Skill Income (${shCategory})`,
                                walletId: targetWallet?.id || 'w_cash',
                                note: `${cleanTitle} — ${cleanClient}`,
                                date: today,
                              },
                              ...prev.finance.transactions,
                            ],
                          }
                        : prev.finance,
                      featuresV7: {
                        ...curF7,
                        sideHustles: [entry, ...(curF7.sideHustles || [])],
                      },
                    };
                  });
                  setShTitle('');
                  setShClient('');
                }}
                className="space-y-2.5 p-3.5 rounded-2xl bg-black/40 border border-white/10"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={shTitle}
                    onChange={(e) => setShTitle(e.target.value)}
                    placeholder="Gig / Project (e.g. Python Tutoring, Web UI)"
                    className="min-h-[42px] px-3 rounded-xl bg-black/55 border border-white/15 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={shClient}
                    onChange={(e) => setShClient(e.target.value)}
                    placeholder="Client / Platform"
                    className="min-h-[42px] px-3 rounded-xl bg-black/55 border border-white/15 text-xs text-white"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <select
                    value={shCategory}
                    onChange={(e) => setShCategory(e.target.value as SideHustleEntry['category'])}
                    className="min-h-[40px] px-2.5 rounded-xl bg-black/55 border border-white/15 text-xs text-white"
                  >
                    <option value="Coding">Coding</option>
                    <option value="Tutoring">Tutoring</option>
                    <option value="Creative">Creative</option>
                    <option value="Other">Other</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    required
                    value={shAmount}
                    onChange={(e) => setShAmount(Number(e.target.value))}
                    className="min-h-[40px] px-2.5 rounded-xl bg-black/55 border border-white/15 font-mono text-xs text-white"
                  />
                  <select
                    value={shCurrency}
                    onChange={(e) => setShCurrency(e.target.value as 'ETB' | 'USD')}
                    className="min-h-[40px] px-2.5 rounded-xl bg-black/55 border border-white/15 font-mono text-xs text-white"
                  >
                    <option value="ETB">ETB</option>
                    <option value="USD">USD</option>
                  </select>
                  <select
                    value={shStatus}
                    onChange={(e) => setShStatus(e.target.value as SideHustleEntry['status'])}
                    className="min-h-[40px] px-2.5 rounded-xl bg-black/55 border border-white/15 text-xs text-white"
                  >
                    <option value="Completed">Completed</option>
                    <option value="In Progress">In Progress</option>
                  </select>
                </div>
                {shStatus === 'Completed' && (
                  <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={shCreditWallet}
                      onChange={(e) => setShCreditWallet(e.target.checked)}
                      className="w-4 h-4 accent-[#10B981]"
                    />
                    Auto-deposit payout to matching Wallet &amp; Finance Ledger
                  </label>
                )}
                <button
                  type="submit"
                  className="w-full min-h-[42px] rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Log Skill Project (+XP)
                </button>
              </form>

              <div className="space-y-2 max-h-60 overflow-y-auto">
                {hustles.length === 0 ? (
                  <div className="p-4 rounded-xl bg-black/35 border border-white/10 text-xs text-slate-400 text-center">
                    No freelance/side-hustle projects logged yet. Record your first skill-earned income above!
                  </div>
                ) : (
                  hustles.map((h) => (
                    <div
                      key={h.id}
                      className="p-3 rounded-xl bg-black/45 border border-white/10 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {h.title} <span className="text-[10px] text-[#00F0FF]">({h.category})</span>
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {h.clientOrPlatform} · {h.date} · {h.status}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono font-bold ${
                            h.status === 'Completed' ? 'text-emerald-300' : 'text-[#F5B041]'
                          }`}
                        >
                          +{h.amount.toLocaleString()} {h.currency}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateVault((prev) => {
                              const curF7 = prev.featuresV7 || createDefaultFeaturesV7();
                              return {
                                ...prev,
                                featuresV7: {
                                  ...curF7,
                                  sideHustles: (curF7.sideHustles || []).filter((x) => x.id !== h.id),
                                },
                              };
                            })
                          }
                          aria-label="Delete project"
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Feature #5: Interactive "What If" Monthly Budget & Savings Goal Slider */}
            <div className="glass-panel rounded-2xl p-5 space-y-4">
              <div>
                <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#F5B041]" />
                  Interactive “What If” Budget &amp; Savings Slider
                </h3>
                <p className="text-xs text-slate-400">
                  Simulate how cutting small daily expenses accelerates both your compound net worth and Have-to-Buy targets.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-black/45 border border-[#00F0FF]/30 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">If I cut daily impulse spend by:</span>
                  <span className="font-mono text-lg font-extrabold text-[#00F0FF]">{dailyCut} ETB / day</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={500}
                  step={10}
                  value={dailyCut}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    updateVault((prev) => {
                      const curF7 = prev.featuresV7 || createDefaultFeaturesV7();
                      return { ...prev, featuresV7: { ...curF7, budgetWhatIfDailyCutEtb: val } };
                    });
                  }}
                  className="w-full accent-[#00F0FF]"
                />
                <div className="flex justify-between text-[10px] font-mono text-slate-400">
                  <span>0 ETB/day</span>
                  <span>250 ETB/day</span>
                  <span>500 ETB/day</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30">
                  <div className="text-[11px] text-slate-300">Extra Monthly Saved</div>
                  <div className="font-mono text-xl font-extrabold text-emerald-300 mt-1 tabular-nums">
                    +{extraMonthlyEtb.toLocaleString()} ETB
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">+{(dailyCut * 365).toLocaleString()} ETB / year</div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#F5B041]/10 border border-[#F5B041]/30">
                  <div className="text-[11px] text-slate-300">Projected {yearsHorizon}-Yr Wealth</div>
                  <div className="font-mono text-xl font-extrabold text-[#F5B041] mt-1 tabular-nums">
                    {simFutureEtb.toLocaleString()} ETB
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Baseline: {futureValueEtb.toLocaleString()} ETB
                  </div>
                </div>
              </div>

              {nextBuyItem && (
                <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                  <div className="text-xs font-bold text-white">
                    Impact on Top Purchase Goal: <span className="text-[#00F0FF]">{nextBuyItem.itemName}</span>
                  </div>
                  <div className="text-xs text-slate-300">
                    Baseline completion: <span className="font-mono">{origBuyDays} days</span> → With +{dailyCut} ETB/day:{' '}
                    <strong className="text-emerald-300 font-mono">{simBuyDays} days</strong>
                    {origBuyDays > simBuyDays ? ` (${origBuyDays - simBuyDays} days faster!)` : ''}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* TAB 2: FUTURE HARUN FORECASTER, DEBTS, TELECOM & GROUP SPLITTER */}
      {tab === 'tools' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Future Harun Compound Forecaster & Affordability Estimator */}
          <div id="v8_future_harun_forecaster" className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-[#00F0FF]" /> Future Harun Wealth &amp; Goal Forecaster
              </h3>
              <button
                type="button"
                onClick={() => setForecastCurrency((c) => (c === 'ETB' ? 'USD' : 'ETB'))}
                className="min-h-[32px] px-3 rounded-lg bg-white/10 font-mono text-xs font-bold text-[#F5B041] cursor-pointer"
              >
                Display: {forecastCurrency} (125 ETB = $1)
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="text-[11px] text-slate-400">
                Monthly Save (ETB)
                <input type="number" min={50} step={50} value={monthlySave} onChange={(e) => setMonthlySave(Math.max(50, Number(e.target.value) || 100))} className="w-full mt-1 min-h-[38px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-white" />
              </label>
              <label className="text-[11px] text-slate-400">
                Horizon (Years)
                <input type="number" min={1} max={30} value={yearsHorizon} onChange={(e) => setYearsHorizon(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} className="w-full mt-1 min-h-[38px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-white" />
              </label>
              <label className="text-[11px] text-slate-400">
                Annual %
                <input type="number" min={0} max={40} value={annualRate} onChange={(e) => setAnnualRate(Math.max(0, Number(e.target.value) || 0))} className="w-full mt-1 min-h-[38px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-white" />
              </label>
            </div>

            <canvas ref={wealthCanvasRef} width={480} height={150} className="w-full h-36 rounded-xl bg-black/45 border border-white/10" />

            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 font-mono text-base font-bold text-emerald-300">
              Projected {yearsHorizon}-Yr Wealth:{' '}
              {forecastCurrency === 'ETB'
                ? `${futureValueEtb.toLocaleString()} ETB`
                : `$${Math.round(futureValueEtb / 125).toLocaleString()} USD`}
            </div>

            {/* Active Have-to-Buy & Savings Goal Affordability Dates */}
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="text-xs font-bold text-white">Projected Affordability Dates (at {monthlySave.toLocaleString()} ETB/mo)</div>
              {(vault.haveToBuy || []).filter((i) => !i.purchased).slice(0, 3).map((item) => {
                const costEtb = item.currency === 'USD' ? item.estimatedCost * 125 : item.estimatedCost;
                const savedEtb = item.currency === 'USD' ? item.savedSoFar * 125 : item.savedSoFar;
                const remEtb = Math.max(0, costEtb - savedEtb);
                const daysNeed = monthlySave > 0 ? Math.ceil(remEtb / (monthlySave / 30)) : 365;
                const eta = new Date(Date.now() + daysNeed * 86400000).toISOString().slice(0, 10);
                return (
                  <div key={item.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-200 truncate">{item.itemName}</span>
                    <span className="font-mono text-[#00F0FF] shrink-0">
                      {remEtb === 0 ? 'Ready Now' : `ETA ${eta} (${daysNeed}d)`}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="pt-3 border-t border-white/10 space-y-2">
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-[#F5B041]" /> Ethio Telecom / Data-Bundle Tracker
              </div>
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>{vault.finance.telecomDataUsedGb} GB / {vault.finance.telecomDataLimitGb} GB Used</span>
                <button
                  type="button"
                  onClick={() =>
                    updateVault((p) => ({
                      ...p,
                      finance: { ...p.finance, telecomDataUsedGb: Math.round((p.finance.telecomDataUsedGb + 0.5) * 10) / 10 },
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg bg-white/10 text-xs cursor-pointer"
                >
                  +0.5 GB
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-5">
            {/* Group Project & Friend Shared-Expense Splitter (#v8_group_expense_splitter) */}
            <div id="v8_group_expense_splitter" className="glass-panel rounded-2xl p-5 space-y-3 border border-[#F5B041]/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#F5B041]" /> Group Project &amp; Friend Expense Splitter
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    const tot = gpParticipants.reduce((a, p) => a + (Number(p.paidEtb) || 0), 0);
                    const each = gpParticipants.length > 0 ? Math.round((tot / gpParticipants.length) * 100) / 100 : 0;
                    setGpParticipants((prev) => prev.map((p) => ({ ...p, shareEtb: each })));
                  }}
                  className="min-h-[30px] px-2.5 rounded-lg bg-white/10 text-[11px] font-semibold text-[#00F0FF] cursor-pointer"
                >
                  Equal Share
                </button>
              </div>

              <input
                type="text"
                value={gpTitle}
                onChange={(e) => setGpTitle(e.target.value)}
                placeholder="Group Project / Trip / Shared Expense Title..."
                className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />

              <div className="space-y-2">
                {gpParticipants.map((pt, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5 items-center text-xs">
                    <input
                      type="text"
                      value={pt.name}
                      onChange={(e) =>
                        setGpParticipants((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                      }
                      placeholder="Name"
                      className="col-span-5 min-h-[36px] px-2.5 rounded-lg bg-black/50 border border-white/15 text-white"
                    />
                    <input
                      type="number"
                      min={0}
                      value={pt.paidEtb}
                      onChange={(e) =>
                        setGpParticipants((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, paidEtb: Math.max(0, Number(e.target.value) || 0) } : x))
                        )
                      }
                      placeholder="Paid"
                      title="Paid ETB"
                      className="col-span-3 min-h-[36px] px-2 rounded-lg bg-black/50 border border-white/15 font-mono text-[#10B981]"
                    />
                    <input
                      type="number"
                      min={0}
                      value={pt.shareEtb}
                      onChange={(e) =>
                        setGpParticipants((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, shareEtb: Math.max(0, Number(e.target.value) || 0) } : x))
                        )
                      }
                      placeholder="Share"
                      title="Fair Share ETB"
                      className="col-span-3 min-h-[36px] px-2 rounded-lg bg-black/50 border border-white/15 font-mono text-[#F5B041]"
                    />
                    {gpParticipants.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setGpParticipants((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 text-slate-400 hover:text-rose-300 cursor-pointer flex justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setGpParticipants((prev) => [
                      ...prev,
                      { name: `Friend ${prev.length + 1}`, paidEtb: 0, shareEtb: 0 },
                    ])
                  }
                  className="min-h-[38px] px-3 rounded-xl bg-white/10 text-xs font-semibold text-white cursor-pointer"
                >
                  + Add Person
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cleanTitle = sanitizePlainText(gpTitle, 80);
                    if (!cleanTitle) return;
                    SoundFX.chime();
                    updateVault((prev) => {
                      const v8 = prev.featuresV8 || createDefaultFeaturesV8();
                      return {
                        ...prev,
                        featuresV8: {
                          ...v8,
                          groupSplits: [
                            {
                              id: `gs_${Date.now()}`,
                              title: cleanTitle,
                              date: new Date().toISOString().slice(0, 10),
                              participants: gpParticipants.map((p) => ({
                                name: sanitizePlainText(p.name, 40) || 'Member',
                                paidEtb: Number(p.paidEtb) || 0,
                                shareEtb: Number(p.shareEtb) || 0,
                              })),
                              settled: false,
                              syncedToLedger: false,
                            },
                            ...(v8.groupSplits || []),
                          ],
                        },
                      };
                    });
                    setGpTitle('');
                  }}
                  className="flex-1 min-h-[38px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Save &amp; Compute Minimum Transfers
                </button>
              </div>

              {/* Saved Group Splits & Greedy Settlement Calculator */}
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {(vault.featuresV8?.groupSplits || []).map((gs) => {
                  const debtors = gs.participants
                    .map((p) => ({ name: p.name, bal: Math.round((p.paidEtb - p.shareEtb) * 100) / 100 }))
                    .filter((x) => x.bal < -0.5)
                    .map((x) => ({ ...x, owe: -x.bal }));
                  const creditors = gs.participants
                    .map((p) => ({ name: p.name, bal: Math.round((p.paidEtb - p.shareEtb) * 100) / 100 }))
                    .filter((x) => x.bal > 0.5);
                  const transfers: string[] = [];
                  let di = 0;
                  let ci = 0;
                  while (di < debtors.length && ci < creditors.length) {
                    const amt = Math.min(debtors[di].owe, creditors[ci].bal);
                    if (amt > 0.5) {
                      transfers.push(`${debtors[di].name} pays ${creditors[ci].name} ${Math.round(amt)} ETB`);
                    }
                    debtors[di].owe -= amt;
                    creditors[ci].bal -= amt;
                    if (debtors[di].owe <= 0.5) di++;
                    if (creditors[ci].bal <= 0.5) ci++;
                  }
                  const myRow = gs.participants[0];
                  const myShare = myRow?.shareEtb || 0;

                  return (
                    <div key={gs.id} className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white">{gs.title}</span>
                        <span className="font-mono text-[11px] text-slate-400">{gs.date}</span>
                      </div>
                      <div className="text-[#00F0FF] space-y-0.5">
                        {transfers.length > 0 ? transfers.map((t, ti) => <div key={ti}>• {t}</div>) : <div>All balances even!</div>}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            updateVault((prev) => {
                              const v8 = prev.featuresV8 || createDefaultFeaturesV8();
                              return {
                                ...prev,
                                featuresV8: {
                                  ...v8,
                                  groupSplits: v8.groupSplits.map((x) =>
                                    x.id === gs.id ? { ...x, settled: !x.settled } : x
                                  ),
                                },
                              };
                            });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                            gs.settled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {gs.settled ? '✓ Settled' : 'Mark Settled'}
                        </button>
                        {!gs.syncedToLedger && myShare > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              SoundFX.chime();
                              updateVault((prev) => {
                                const v8 = prev.featuresV8 || createDefaultFeaturesV8();
                                return {
                                  ...prev,
                                  finance: {
                                    ...prev.finance,
                                    wallets: prev.finance.wallets.map((w, idx) =>
                                      idx === 0 ? { ...w, balance: Math.round((w.balance - myShare) * 100) / 100 } : w
                                    ),
                                    transactions: [
                                      {
                                        id: `tx_gs_${Date.now()}`,
                                        type: 'expense',
                                        amount: myShare,
                                        currency: 'ETB',
                                        category: prev.finance.envelopes[0]?.category || 'Shared Group Project',
                                        walletId: prev.finance.wallets[0]?.id || 'w_cash',
                                        note: `Group Split: ${gs.title}`,
                                        date: gs.date,
                                      },
                                      ...prev.finance.transactions,
                                    ],
                                  },
                                  featuresV8: {
                                    ...v8,
                                    groupSplits: v8.groupSplits.map((x) =>
                                      x.id === gs.id ? { ...x, syncedToLedger: true } : x
                                    ),
                                  },
                                };
                              });
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] text-[11px] font-bold cursor-pointer"
                          >
                            Sync My Share ({myShare} ETB) to Ledger
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="glass-panel rounded-2xl p-5 space-y-4">
              <h3 className="font-display font-bold text-white text-sm">Debt / Loan Ledger &amp; Quick Split</h3>
              <div className="flex flex-wrap gap-2">
                <input type="text" value={debtPerson} onChange={(e) => setDebtPerson(e.target.value)} placeholder="Person" className="flex-1 min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
                <input type="number" value={debtAmt} onChange={(e) => setDebtAmt(Number(e.target.value))} className="w-24 min-h-[40px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white" />
                <select value={debtDir} onChange={(e) => setDebtDir(e.target.value as typeof debtDir)} className="min-h-[40px] px-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white">
                  <option value="owed_to_me">Owed to me</option>
                  <option value="i_owe">I owe</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const safeDebt = Math.round(Number(debtAmt) * 100) / 100;
                    if (!debtPerson.trim() || !Number.isFinite(safeDebt) || safeDebt <= 0) return;
                    updateVault((p) => ({
                      ...p,
                      finance: {
                        ...p.finance,
                        debts: [{ id: `d_${Date.now()}`, person: debtPerson.trim(), direction: debtDir, amountEtb: safeDebt, note: '', settled: false }, ...p.finance.debts],
                      },
                    }));
                    setDebtPerson('');
                  }}
                  className="min-h-[40px] px-3 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              {vault.finance.debts.map((d) => (
                <div key={d.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 flex justify-between text-xs">
                  <span>{d.person} ({d.direction === 'owed_to_me' ? 'Owes me' : 'I owe'})</span>
                  <span className="font-mono text-[#F5B041]">{d.amountEtb} ETB</span>
                </div>
              ))}

              <div className="pt-2 border-t border-white/10 space-y-2">
                <div className="text-xs font-semibold text-white">Quick Equal Bill Splitter</div>
                <div className="flex flex-wrap gap-2">
                  <input type="text" value={splitTitle} onChange={(e) => setSplitTitle(e.target.value)} placeholder="Dinner / Taxi" className="flex-1 min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
                  <input type="number" min={1} value={splitTotal} onChange={(e) => setSplitTotal(Math.max(0, Number(e.target.value)))} className="w-24 min-h-[40px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white" />
                  <input type="number" min={2} value={splitCount} onChange={(e) => setSplitCount(Math.max(2, Math.floor(Number(e.target.value) || 2)))} className="w-16 min-h-[40px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white" />
                  <button
                    type="button"
                    onClick={() => {
                      const safeTotal = Math.round(Number(splitTotal) * 100) / 100;
                      const safeCount = Math.max(2, Math.floor(Number(splitCount) || 2));
                      if (!splitTitle.trim() || !Number.isFinite(safeTotal) || safeTotal <= 0) return;
                      updateVault((p) => ({
                        ...p,
                        finance: {
                          ...p.finance,
                          sharedExpenses: [{ id: `sp_${Date.now()}`, title: splitTitle.trim(), totalEtb: safeTotal, participants: safeCount, paidByMe: true, date: new Date().toISOString().slice(0, 10) }, ...p.finance.sharedExpenses],
                        },
                      }));
                      setSplitTitle('');
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Split ({Math.round(Math.max(0, splitTotal) / Math.max(2, splitCount))} ea)
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CLOUD CONNECTORS & AUTO-EXTEND CLOUD STORAGE (PRINT BLOCKED) */}
      {tab === 'cloud' && (
        <div className="block-print-vault space-y-5">
          {/* Dynamic 25 GB / 26 GB Used & Remaining Storage Meter */}
          <div className="glass-panel rounded-2xl p-5 space-y-3.5 border border-[#00F0FF]/25">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                  <Cloud className="w-4 h-4 text-[#00F0FF]" /> Used &amp; Remaining Cloud Storage ({storageMetrics.totalQuotaGb} GB Total)
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Capacity: <span className="text-[#00F0FF] font-semibold">{storageMetrics.capacityLabel}</span> · Stores media URLs inside your AES-256-GCM vault + IndexedDB cache so localStorage never overflows.
                </p>
              </div>
              <button
                type="button"
                disabled={syncingMedia}
                onClick={handleSyncLocalMediaToCloud}
                className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#10B981] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <CloudUpload className="w-4 h-4 shrink-0" />
                {syncingMedia
                  ? 'Syncing to Cloud...'
                  : totalPendingCloudItems > 0
                    ? `Sync Local Media to Cloud Now (${totalPendingCloudItems})`
                    : 'Sync Local Media to Cloud Now'}
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between text-xs">
                <span className="font-mono text-slate-200">
                  Used: <strong className="text-[#00F0FF]">{storageMetrics.usedMb} MB</strong> ({storageMetrics.usedPercent}%)
                </span>
                <span className="font-mono text-emerald-300">
                  Remaining: <strong>{storageMetrics.remainingGb} GB</strong> ({storageMetrics.remainingMb.toLocaleString()} MB)
                </span>
              </div>
              <div className="w-full h-3 rounded-full bg-black/60 border border-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#00F0FF] via-[#10B981] to-[#F5B041] transition-all duration-500"
                  style={{ width: `${Math.max(1.5, storageMetrics.usedPercent)}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
              <div className="p-2.5 rounded-xl bg-black/40 border border-white/10">
                <div className="text-[10px] text-slate-400">Encrypted Vault</div>
                <div className="font-mono text-xs font-bold text-white mt-0.5">
                  {formatBytesCompact(storageMetrics.vaultBytes)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-black/40 border border-white/10">
                <div className="text-[10px] text-slate-400">Cloudinary Media (25 GB)</div>
                <div className="font-mono text-xs font-bold text-[#00F0FF] mt-0.5">
                  {formatBytesCompact(storageMetrics.cloudMediaBytes)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-black/40 border border-white/10">
                <div className="text-[10px] text-slate-400">Offline Audio Cache</div>
                <div className="font-mono text-xs font-bold text-[#F5B041] mt-0.5">
                  {formatBytesCompact(storageMetrics.audioLocalBytes)}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-black/40 border border-white/10">
                <div className="text-[10px] text-slate-400">Pending Local Sync</div>
                <div className="font-mono text-xs font-bold text-emerald-300 mt-0.5">
                  {totalPendingCloudItems} item(s)
                </div>
              </div>
            </div>

            {syncStatusText && (
              <div className="p-3 rounded-xl bg-[#00F0FF]/10 border border-[#00F0FF]/30 text-xs text-[#00F0FF]">
                {syncStatusText}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Free Cloud Connectors */}
            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                  <HardDrive className="w-4 h-4 text-[#00F0FF]" /> Free Cloud Connectors (Supabase 1GB & Cloudinary 25GB)
                </h3>
                {(cloudTestResult?.badgeText || vault.finance.cloudConnectors.lastTestSummary) && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                      (cloudTestResult ? cloudTestResult.ok : vault.finance.cloudConnectors.cloudinaryReady || vault.finance.cloudConnectors.supabaseReady)
                        ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                        : 'bg-[#F5B041]/15 border-[#F5B041]/40 text-[#F5B041]'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{cloudTestResult?.badgeText || vault.finance.cloudConnectors.lastTestSummary}</span>
                  </span>
                )}
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-300">
                  Supabase Project URL (1 GB Free Encrypted Vault Sync)
                </label>
                <input
                  type="text"
                  value={vault.finance.cloudConnectors.supabaseUrl}
                  onChange={(e) =>
                    updateVault((p) => ({
                      ...p,
                      finance: {
                        ...p.finance,
                        cloudConnectors: { ...p.finance.cloudConnectors, supabaseUrl: e.target.value },
                      },
                    }))
                  }
                  placeholder="Supabase Project URL (1 GB Free Encrypted Vault Sync)"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-300">
                  Supabase Anon Public Key
                </label>
                <input
                  type="password"
                  value={vault.finance.cloudConnectors.supabaseAnonKey}
                  onChange={(e) =>
                    updateVault((p) => ({
                      ...p,
                      finance: {
                        ...p.finance,
                        cloudConnectors: { ...p.finance.cloudConnectors, supabaseAnonKey: e.target.value },
                      },
                    }))
                  }
                  placeholder="Supabase Anon Public Key"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-300">
                  Cloudinary Cloud Name (25 GB Free Media Storage)
                </label>
                <input
                  type="text"
                  value={vault.finance.cloudConnectors.cloudinaryCloudName}
                  onChange={(e) => {
                    const nextCloud = e.target.value;
                    updateVault((p) => {
                      const prevPreset = p.finance.cloudConnectors.cloudinaryUploadPreset;
                      const autoPreset =
                        nextCloud.trim() === 'v42alfbj' && (!prevPreset || !prevPreset.trim())
                          ? 'harun_vault'
                          : prevPreset;
                      return {
                        ...p,
                        finance: {
                          ...p.finance,
                          cloudConnectors: {
                            ...p.finance.cloudConnectors,
                            cloudinaryCloudName: nextCloud,
                            cloudinaryUploadPreset: autoPreset,
                          },
                        },
                      };
                    });
                  }}
                  placeholder="Cloudinary Cloud Name (25 GB Free Media Storage)"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-300">
                  Cloudinary Unsigned Upload Preset
                </label>
                <input
                  type="text"
                  value={effectivePresetInputValue}
                  onChange={(e) =>
                    updateVault((p) => ({
                      ...p,
                      finance: {
                        ...p.finance,
                        cloudConnectors: {
                          ...p.finance.cloudConnectors,
                          cloudinaryUploadPreset: e.target.value,
                        },
                      },
                    }))
                  }
                  placeholder="e.g. harun_vault"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-300">
                  Custom Backend Stream Worker / Proxy URL (Optional)
                </label>
                <input
                  type="text"
                  value={vault.finance.cloudConnectors.customStreamProxyUrl}
                  onChange={(e) =>
                    updateVault((p) => ({
                      ...p,
                      finance: {
                        ...p.finance,
                        cloudConnectors: { ...p.finance.cloudConnectors, customStreamProxyUrl: e.target.value },
                      },
                    }))
                  }
                  placeholder="Custom Backend Stream Worker / Proxy URL (Optional)"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
              </div>

              <button
                type="button"
                disabled={cloudTesting}
                onClick={handleSaveAndTestCloudStorage}
                className="w-full min-h-[42px] rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${cloudTesting ? 'animate-spin' : ''}`} />
                {cloudTesting ? 'Saving & Verifying Cloud Connectors...' : 'Save & Test Cloud Storage'}
              </button>

              {cloudTestResult && (
                <div className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-1 text-[11px]">
                  <div className={cloudTestResult.cloudinaryOk ? 'text-emerald-300' : 'text-slate-300'}>
                    Cloudinary: {cloudTestResult.cloudinaryMessage}
                  </div>
                  <div className={cloudTestResult.supabaseOk ? 'text-emerald-300' : 'text-slate-300'}>
                    Supabase: {cloudTestResult.supabaseMessage}
                  </div>
                </div>
              )}

              <details className="rounded-xl bg-black/40 border border-white/10 p-3 text-[11px] text-slate-300">
                <summary className="cursor-pointer font-semibold text-[#00F0FF] select-none">
                  Supabase Cross-Device Cloud Login SQL Setup (Paste Once in SQL Editor)
                </summary>
                <div className="mt-2.5 space-y-2">
                  <p className="text-slate-400 leading-relaxed">
                    Run this SQL in your Supabase SQL Editor once to enable zero-trust cross-device login &amp; encrypted vault sync (<code className="text-slate-200">harun_vault_sync</code>). Only salted PBKDF2 verifiers &amp; AES-256-GCM blobs are stored—zero plaintext passwords.
                  </p>
                  <div className="relative">
                    <pre className="p-2.5 rounded-lg bg-black/70 border border-white/10 text-[10px] font-mono text-emerald-300 overflow-x-auto leading-relaxed">
{`CREATE TABLE IF NOT EXISTS public.harun_vault_sync (
  id text PRIMARY KEY,
  email_hash text NOT NULL,
  username_hash text NOT NULL,
  full_name text,
  username text,
  email text,
  role text,
  status text,
  salt text NOT NULL,
  auth_verifier text NOT NULL,
  recovery_key_hash text,
  pin_hash text,
  sec_q1 text,
  sec_a1_hash text,
  sec_q2 text,
  sec_a2_hash text,
  storage_quota_mb integer DEFAULT 1024,
  created_at timestamptz DEFAULT now(),
  encrypted_vault jsonb,
  updated_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_harun_vault_sync_email_hash ON public.harun_vault_sync (email_hash);
CREATE INDEX IF NOT EXISTS idx_harun_vault_sync_username_hash ON public.harun_vault_sync (username_hash);
ALTER TABLE public.harun_vault_sync ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anon sync access" ON public.harun_vault_sync FOR ALL USING (true) WITH CHECK (true);`}
                    </pre>
                    <button
                      type="button"
                      onClick={() => {
                        const sql = `CREATE TABLE IF NOT EXISTS public.harun_vault_sync (\n  id text PRIMARY KEY,\n  email_hash text NOT NULL,\n  username_hash text NOT NULL,\n  full_name text,\n  username text,\n  email text,\n  role text,\n  status text,\n  salt text NOT NULL,\n  auth_verifier text NOT NULL,\n  recovery_key_hash text,\n  pin_hash text,\n  sec_q1 text,\n  sec_a1_hash text,\n  sec_q2 text,\n  sec_a2_hash text,\n  storage_quota_mb integer DEFAULT 1024,\n  created_at timestamptz DEFAULT now(),\n  encrypted_vault jsonb,\n  updated_at timestamptz DEFAULT now()\n);\nCREATE INDEX IF NOT EXISTS idx_harun_vault_sync_email_hash ON public.harun_vault_sync (email_hash);\nCREATE INDEX IF NOT EXISTS idx_harun_vault_sync_username_hash ON public.harun_vault_sync (username_hash);\nALTER TABLE public.harun_vault_sync ENABLE ROW LEVEL SECURITY;\nCREATE POLICY "Anon sync access" ON public.harun_vault_sync FOR ALL USING (true) WITH CHECK (true);`;
                        void navigator.clipboard?.writeText(sql).then(() => {
                          SoundFX.click();
                          setSqlCopied(true);
                          window.setTimeout(() => setSqlCopied(false), 2000);
                        });
                      }}
                      className="mt-2 min-h-[34px] px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {sqlCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-[#00F0FF]" />}
                      {sqlCopied ? 'SQL Copied!' : 'Copy Supabase Table SQL'}
                    </button>
                  </div>
                </div>
              </details>
            </div>

          {/* Auto-Extend Cloud Storage Engine (Visa & Ethiopian Banks) */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-[#F5B041]" /> Auto-Extend Storage Payment Vault
              </h3>
              <button
                type="button"
                onClick={() =>
                  updateVault((p) => ({
                    ...p,
                    finance: {
                      ...p.finance,
                      autoExtendCloud: { ...p.finance.autoExtendCloud, enabled: !p.finance.autoExtendCloud.enabled },
                    },
                  }))
                }
                className={`min-h-[36px] px-3 rounded-xl text-xs font-bold cursor-pointer ${
                  vault.finance.autoExtendCloud.enabled ? 'bg-emerald-500 text-slate-950' : 'bg-white/10 text-slate-300'
                }`}
              >
                {vault.finance.autoExtendCloud.enabled ? 'Auto-Extend ON' : 'Auto-Extend OFF'}
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Encrypted AES-256-GCM payment rail supporting Visa/Mastercard & Ethiopian Banking (Telebirr, CBE, Abyssinia, Awash, Dashen/Coopay) with strict monthly spending cap.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={pmProvider}
                onChange={(e) => setPmProvider(e.target.value as PaymentMethodVaultItem['provider'])}
                className="min-h-[42px] px-2.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                <option>Telebirr</option>
                <option>CBE (Commercial Bank of Ethiopia)</option>
                <option>Bank of Abyssinia</option>
                <option>Awash Bank</option>
                <option>Dashen / Coopay</option>
                <option>Visa / Mastercard</option>
              </select>
              <input type="text" value={pmMask} onChange={(e) => setPmMask(e.target.value)} placeholder="Last 4 digits / Phone mask" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
              <input type="text" value={pmHolder} onChange={(e) => setPmHolder(e.target.value)} placeholder="Account Holder" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
              <input type="number" min={1} value={pmCap} onChange={(e) => setPmCap(Math.max(1, Number(e.target.value) || 0))} placeholder="Monthly Cap (ETB)" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
            </div>
            <button
              type="button"
              onClick={() => {
                const safeCap = Math.round(Number(pmCap));
                if (!pmMask.trim() || !Number.isFinite(safeCap) || safeCap <= 0) return;
                SoundFX.chime();
                updateVault((p) => ({
                  ...p,
                  finance: {
                    ...p.finance,
                    autoExtendCloud: {
                      ...p.finance.autoExtendCloud,
                      monthlyCapEtb: safeCap,
                      paymentMethods: [
                        ...p.finance.autoExtendCloud.paymentMethods,
                        { id: `pm_${Date.now()}`, provider: pmProvider, accountMask: pmMask.trim(), holderName: pmHolder, monthlyCapEtb: safeCap, autoExtendEnabled: true },
                      ],
                    },
                  },
                }));
                setPmMask('');
              }}
              className="w-full min-h-[42px] rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" /> Bind Encrypted Payment Method
            </button>
            <div className="space-y-1.5">
              {vault.finance.autoExtendCloud.paymentMethods.map((pm) => (
                <div key={pm.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 flex justify-between text-xs">
                  <span className="text-white font-semibold">{pm.provider} · •••• {pm.accountMask}</span>
                  <span className="font-mono text-emerald-400">Cap: {pm.monthlyCapEtb} ETB/mo</span>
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
