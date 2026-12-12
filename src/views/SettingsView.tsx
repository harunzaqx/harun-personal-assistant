import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileText,
  Globe,
  HardDrive,
  Image as ImageIcon,
  MonitorSmartphone,
  Palette,
  RefreshCw,
  Shield,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import { SettingsTabId, useVault } from '../context/VaultContext';
import { useMusic } from '../context/MusicContext';
import { BrandLogo } from '../components/Logo';
import { DevicesManager } from '../components/DevicesManager';
import { SoundFX } from '../utils/soundfx';
import { SettingsState, VaultData } from '../types/vault';
import { migrateVaultSchema } from '../data/seedData';
import { SecurityAuthEngine } from '../utils/SecurityAuthEngine';
import { formatBytesCompact, getOfflineAudioStats, OfflineAudioStats } from '../utils/offlineAudioDB';
import { escapeHTML } from '../utils/sanitize';
import { resolveEffectiveWallpaperId, WALLPAPER_CATALOG } from '../utils/wallpapers';

export const SettingsView: React.FC = () => {
  const {
    user,
    token,
    vault,
    settingsTab,
    setSettingsTab,
    updateVault,
    exportLifeOsBackup,
    runIntegrityCheck,
    saveStatus,
    lockSession,
    registerBackHandler,
    unregisterBackHandler,
  } = useVault();
  const { removeOfflineTrack } = useMusic();
  const tab = settingsTab;
  const setTab = useCallback((next: SettingsTabId) => setSettingsTab(next), [setSettingsTab]);
  const [healResult, setHealResult] = useState<{ ok: boolean; issues: string[] } | null>(null);
  const [mergeMsg, setMergeMsg] = useState('');

  const [offlineStats, setOfflineStats] = useState<OfflineAudioStats>({
    count: 0,
    totalBytes: 0,
    totalMb: 0,
    tracks: [],
  });
  const [statsLoading, setStatsLoading] = useState(false);

  const [factoryResetOpen, setFactoryResetOpen] = useState(false);
  const [factoryPassword, setFactoryPassword] = useState('');
  const [factoryPin, setFactoryPin] = useState('');
  const [factoryConfirmText, setFactoryConfirmText] = useState('');
  const [showFactoryPass, setShowFactoryPass] = useState(false);
  const [factoryError, setFactoryError] = useState('');
  const [factoryBusy, setFactoryBusy] = useState(false);

  const logoUploadRef = useRef<HTMLInputElement | null>(null);
  const wallUploadRef = useRef<HTMLInputElement | null>(null);
  const importLifeOsRef = useRef<HTMLInputElement | null>(null);

  const loadOfflineMediaStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const stats = await getOfflineAudioStats();
      setOfflineStats(stats);
    } finally {
      setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'status') {
      loadOfflineMediaStats();
    }
  }, [loadOfflineMediaStats, tab]);

  useEffect(() => {
    if (tab !== 'seo') {
      registerBackHandler('settings_subtab', () => setTab('seo'));
    } else {
      unregisterBackHandler('settings_subtab');
    }
    return () => unregisterBackHandler('settings_subtab');
  }, [registerBackHandler, setTab, tab, unregisterBackHandler]);

  if (!vault) return null;

  const updateSetting = <K extends keyof SettingsState>(key: K, val: SettingsState[K]) => {
    updateVault((prev) => ({
      ...prev,
      settings: { ...prev.settings, [key]: val },
    }));
  };

  const handleImageFile = (file: File, onDataUrl: (url: string) => void) => {
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      setMergeMsg('Unsupported image format. Please choose PNG, JPEG, WEBP, or GIF.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setMergeMsg('Image exceeds 4 MB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') onDataUrl(reader.result);
    };
    reader.onerror = () => {
      setMergeMsg('Could not read selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleSmartMergeImport = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { format?: string; encryptedVault?: unknown } & Partial<VaultData>;
      if (parsed.subjects || parsed.mirror) {
        const merged = migrateVaultSchema(parsed);
        updateVault((prev) => ({
          ...prev,
          subjects: merged.subjects.length ? merged.subjects : prev.subjects,
          cornellNotes: [...prev.cornellNotes, ...merged.cornellNotes.filter((n) => !prev.cornellNotes.some((x) => x.id === n.id))],
          flashcards: [...prev.flashcards, ...merged.flashcards.filter((f) => !prev.flashcards.some((x) => x.id === f.id))],
        }));
        setMergeMsg('Smart-Merge completed! Notes & flashcards merged cleanly.');
        SoundFX.chime();
      } else {
        setMergeMsg('Encrypted .lifeos package recognized. Use "Restore Owner Vault" on the Login Gate to decrypt full backup.');
      }
    } catch {
      setMergeMsg('Could not parse .lifeos file.');
    }
  };

  const handleFactoryResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setFactoryError('');

    if (!factoryPassword) {
      setFactoryError('Enter your Master Password to confirm Full Factory Reset.');
      return;
    }
    if (!/^\d{6}$/.test(factoryPin.trim())) {
      setFactoryError('Enter your 6-Digit Emergency PIN to confirm Full Factory Reset.');
      return;
    }
    if (factoryConfirmText.trim() !== 'DELETE MY VAULT') {
      setFactoryError('Type DELETE MY VAULT exactly to confirm Full Factory Reset.');
      return;
    }

    setFactoryBusy(true);
    try {
      await SecurityAuthEngine.factoryReset(
        user,
        token,
        factoryPassword,
        factoryPin.trim(),
        factoryConfirmText.trim()
      );
      setFactoryPassword('');
      setFactoryPin('');
      setFactoryConfirmText('');
      setFactoryResetOpen(false);
      lockSession();
      window.location.reload();
    } catch (err) {
      setFactoryError(err instanceof Error ? err.message : 'Unable to verify factory reset credentials.');
    } finally {
      setFactoryBusy(false);
    }
  };

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Website Customizer & Control Studio</h1>
          <p className="text-sm text-slate-400">
            Changes since last backup: <span className="font-mono text-[#F5B041]">{vault.changesSinceBackup}</span> · Last backup: {vault.lastBackupAt.slice(0, 10)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportLifeOsBackup}
            className="min-h-[42px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" /> Export .lifeos Backup
          </button>
          <button
            type="button"
            onClick={() => importLifeOsRef.current?.click()}
            className="min-h-[42px] px-4 rounded-xl bg-white/10 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-4 h-4 text-[#F5B041]" /> Smart-Merge .lifeos
          </button>
          <input
            ref={importLifeOsRef}
            type="file"
            accept=".lifeos,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleSmartMergeImport(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {mergeMsg && <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-xs text-emerald-300">{mergeMsg}</div>}

      {/* 6 Plain-English Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'seo', label: '1. Website Name, SEO & Info', icon: Globe },
          { id: 'logo', label: '2. Logo & Icon Studio', icon: Palette },
          { id: 'security', label: '3. Login & Security Controls', icon: Shield },
          { id: 'devices', label: '4. Devices Manager', icon: MonitorSmartphone },
          { id: 'status', label: '5. Status & System Checks', icon: Activity },
          { id: 'performance', label: '6. Performance, Sound & Wallpapers', icon: Sliders },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => { SoundFX.click(); setTab(t.id as SettingsTabId); }}
              className={`min-h-[42px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                tab === t.id ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: WEBSITE NAME, SEO & INFO */}
      {tab === 'seo' && (
        <div className="glass-panel rounded-2xl p-6 space-y-4 max-w-2xl">
          <div>
            <label className="block text-xs text-slate-300 mb-1">Website / App Title</label>
            <input
              type="text"
              value={vault.settings.siteTitle}
              onChange={(e) => updateSetting('siteTitle', e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-black/50 border border-white/15 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Tagline & Meta Description</label>
            <input
              type="text"
              value={vault.settings.siteTagline}
              onChange={(e) => updateSetting('siteTagline', e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-black/50 border border-white/15 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Google Search Console Verification Code (meta content)</label>
            <input
              type="text"
              value={vault.settings.googleSiteVerification}
              onChange={(e) => updateSetting('googleSiteVerification', e.target.value)}
              placeholder="Paste your Google Search Console verification token..."
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-[#00F0FF]"
            />
          </div>
        </div>
      )}

      {/* TAB 2: LOGO & ICON STUDIO */}
      {tab === 'logo' && (
        <div className="glass-panel rounded-2xl p-6 space-y-5 max-w-2xl">
          <div className="flex items-center gap-4 p-4 rounded-2xl bg-black/40 border border-white/10">
            <BrandLogo settings={vault.settings} size={54} showWordmark />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(['prism', 'hex', 'star', 'monogram'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => updateSetting('logoPreset', preset)}
                className={`min-h-[42px] rounded-xl text-xs font-semibold capitalize cursor-pointer ${
                  vault.settings.logoPreset === preset ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300'
                }`}
              >
                {preset} Crest
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Monogram Letters</label>
              <input
                type="text"
                maxLength={2}
                value={vault.settings.logoMonogram}
                onChange={(e) => updateSetting('logoMonogram', e.target.value.toUpperCase())}
                className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-display font-bold text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Primary Accent</label>
              <input
                type="color"
                value={vault.settings.logoPrimaryColor}
                onChange={(e) => updateSetting('logoPrimaryColor', e.target.value)}
                className="w-full h-[42px] rounded-xl bg-black/50 border border-white/15 cursor-pointer"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Secondary Accent</label>
              <input
                type="color"
                value={vault.settings.logoSecondaryColor}
                onChange={(e) => updateSetting('logoSecondaryColor', e.target.value)}
                className="w-full h-[42px] rounded-xl bg-black/50 border border-white/15 cursor-pointer"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => logoUploadRef.current?.click()}
              className="min-h-[42px] px-4 rounded-xl bg-white/10 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
            >
              <ImageIcon className="w-4 h-4 text-[#00F0FF]" /> Upload Custom Icon
            </button>
            {vault.settings.customLogoDataUrl && (
              <button
                type="button"
                onClick={() => updateSetting('customLogoDataUrl', '')}
                className="min-h-[42px] px-4 rounded-xl bg-rose-500/20 text-rose-300 text-xs font-semibold cursor-pointer"
              >
                Reset to Obsidian Crest SVG
              </button>
            )}
            <input
              ref={logoUploadRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) handleImageFile(f, (url) => updateSetting('customLogoDataUrl', url));
              }}
            />
          </div>
        </div>
      )}

      {/* TAB 3: LOGIN & SECURITY CONTROLS */}
      {tab === 'security' && (
        <div className="glass-panel rounded-2xl p-6 space-y-4 max-w-2xl">
          <div>
            <div className="flex justify-between text-xs text-slate-300 mb-1">
              <span>Inactivity Auto-Logout Timer (10–15 min)</span>
              <span className="font-mono text-[#00F0FF]">{vault.settings.inactivityMinutes} min</span>
            </div>
            <input
              type="range"
              min={10}
              max={15}
              step={1}
              value={vault.settings.inactivityMinutes}
              onChange={(e) => updateSetting('inactivityMinutes', Number(e.target.value))}
              className="w-full accent-[#00F0FF]"
            />
          </div>
          <label className="flex items-center justify-between p-3.5 rounded-xl bg-black/40 border border-white/10 cursor-pointer">
            <span className="text-xs font-semibold text-white">Tab-Switch Privacy Blur</span>
            <input
              type="checkbox"
              checked={vault.settings.tabBlurEnabled}
              onChange={(e) => updateSetting('tabBlurEnabled', e.target.checked)}
              className="w-4 h-4 accent-[#00F0FF]"
            />
          </label>
          <div className="p-3.5 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-300">
            <strong>Panic Lock:</strong> Press <kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[#F5B041]">ESC</kbd> anytime to wipe decrypted memory and lock the vault in 0ms.
          </div>

          <div className="pt-3 border-t border-white/10 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-rose-400 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Danger Zone — Local Identity &amp; Vault Erasure
            </div>

            {!factoryResetOpen ? (
              <button
                type="button"
                onClick={() => {
                  SoundFX.click();
                  setFactoryError('');
                  setFactoryPassword('');
                  setFactoryPin('');
                  setFactoryConfirmText('');
                  setFactoryResetOpen(true);
                }}
                className="min-h-[44px] w-full sm:w-auto px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-200 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                Full Factory Reset (Wipe All Local Credentials &amp; Vault)
              </button>
            ) : (
              <form
                onSubmit={handleFactoryResetSubmit}
                autoComplete="off"
                className="p-4 rounded-2xl bg-rose-950/30 border border-rose-500/35 space-y-3"
              >
                <p className="text-xs text-rose-200 leading-relaxed">
                  Double-Confirmation Required: This permanently erases your stored email, username, password verifier, recovery hashes, and encrypted vault, then restarts into Step 1 of Owner Initialization.
                </p>

                {factoryError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">
                    {factoryError}
                  </div>
                )}

                <div>
                  <label htmlFor="factory-reset-password" className="block text-xs font-medium text-slate-200 mb-1.5">
                    1. Confirm Master Password
                  </label>
                  <div className="flex items-center rounded-xl bg-black/55 border border-white/15 focus-within:border-rose-400 min-h-[44px]">
                    <input
                      id="factory-reset-password"
                      type={showFactoryPass ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={factoryPassword}
                      onChange={(e) => setFactoryPassword(e.target.value)}
                      placeholder="Enter your Master Password"
                      className="flex-1 min-w-0 bg-transparent px-3.5 py-2.5 text-sm text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowFactoryPass((s) => !s)}
                      aria-label={showFactoryPass ? 'Hide password' : 'Show password'}
                      className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showFactoryPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="factory-reset-pin" className="block text-xs font-medium text-slate-200 mb-1.5">
                    2. Confirm 6-Digit Emergency PIN
                  </label>
                  <input
                    id="factory-reset-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    autoComplete="off"
                    value={factoryPin}
                    onChange={(e) => setFactoryPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit PIN"
                    className="w-full min-h-[44px] rounded-xl bg-black/55 border border-white/15 focus:border-rose-400 px-3.5 py-2.5 text-sm font-mono tracking-[0.2em] text-white outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="factory-reset-confirm" className="block text-xs font-medium text-slate-200 mb-1.5">
                    3. Type <span className="font-mono text-rose-300">DELETE MY VAULT</span> to confirm
                  </label>
                  <input
                    id="factory-reset-confirm"
                    type="text"
                    required
                    autoComplete="off"
                    value={factoryConfirmText}
                    onChange={(e) => setFactoryConfirmText(e.target.value)}
                    placeholder="Type DELETE MY VAULT to confirm"
                    className="w-full min-h-[44px] rounded-xl bg-black/55 border border-white/15 focus:border-rose-400 px-3.5 py-2.5 text-sm font-mono text-white outline-none"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={
                      factoryBusy ||
                      !factoryPassword ||
                      !/^\d{6}$/.test(factoryPin.trim()) ||
                      factoryConfirmText.trim() !== 'DELETE MY VAULT'
                    }
                    className="min-h-[44px] px-4 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    {factoryBusy ? 'Verifying & Wiping...' : 'Confirm Full Factory Reset'}
                  </button>
                  <button
                    type="button"
                    disabled={factoryBusy}
                    onClick={() => {
                      SoundFX.click();
                      setFactoryResetOpen(false);
                      setFactoryPassword('');
                      setFactoryPin('');
                      setFactoryConfirmText('');
                      setFactoryError('');
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 font-semibold text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: DEVICES MANAGER */}
      {tab === 'devices' && <DevicesManager />}

      {/* TAB 5: STATUS, SYSTEM CHECKS & OFFLINE MEDIA REPORT */}
      {tab === 'status' && (() => {
        const mergedLyricsMap = {
          ...(vault.entertainment?.offlineLyricsMap || {}),
          ...(vault.entertainment?.savedLyricsVault || {}),
        };
        const cachedLyricsCount = Object.keys(mergedLyricsMap).length;
        const vaultJsonBytes = new Blob([JSON.stringify(vault)]).size;
        const vaultKb = Math.round((vaultJsonBytes / 1024) * 10) / 10;
        const bookmarksCount = (vault.featuresV6?.mediaBookmarks || []).length;

        const handleExportStatusReport = () => {
          SoundFX.chime();
          try {
            const report = {
              generatedAt: new Date().toISOString(),
              owner: escapeHTML(user?.fullName || 'Harun'),
              siteTitle: escapeHTML(vault.settings.siteTitle),
              vaultSizeKb: vaultKb,
              changesSinceLastBackup: vault.changesSinceBackup,
              lastBackupAt: vault.lastBackupAt,
              offlineMedia: {
                indexedDbTrackCount: offlineStats.count,
                indexedDbTotalMb: offlineStats.totalMb,
                indexedDbTotalBytes: offlineStats.totalBytes,
                cachedOfflineLyricsCount: cachedLyricsCount,
                mediaBookmarksCount: bookmarksCount,
                tracks: offlineStats.tracks.map((t) => ({
                  id: t.id,
                  title: escapeHTML(t.title),
                  artist: escapeHTML(t.artist),
                  folder: escapeHTML(t.folderName),
                  sizeMb: Math.round((t.sizeBytes / (1024 * 1024)) * 100) / 100,
                  dateAdded: t.dateAdded,
                })),
              },
              academics: {
                subjectsCount: vault.subjects.length,
                pastYearsCount: vault.pastYears.length,
              },
            };
            const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `harun-offline-media-status-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
            setMergeMsg('Exported Full Offline Media & Vault Status Report.');
          } catch {
            setMergeMsg('Unable to generate status report export.');
          }
        };

        return (
          <div className="space-y-5 max-w-2xl">
            <div className="glass-panel rounded-2xl p-6 space-y-4">
              <label className="flex items-center justify-between p-3.5 rounded-xl bg-black/40 border border-white/10 cursor-pointer">
                <span className="text-xs font-semibold text-white">Show Subtle Save & Offline Indicators</span>
                <input
                  type="checkbox"
                  checked={vault.settings.showStatusIndicators}
                  onChange={(e) => updateSetting('showStatusIndicators', e.target.checked)}
                  className="w-4 h-4 accent-[#00F0FF]"
                />
              </label>
              <div className="p-3.5 rounded-xl bg-black/40 border border-white/10 text-xs flex justify-between">
                <span className="text-slate-300">Vault Sync Status</span>
                <span className="font-mono text-[#00F0FF]">{saveStatus}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  SoundFX.chime();
                  setHealResult(runIntegrityCheck());
                }}
                className="min-h-[44px] px-5 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" /> Run Self-Heal & Integrity Check
              </button>
              {healResult && (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-xs text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {healResult.ok
                    ? 'All vault schemas, subject bounds, and numeric ledgers verified 100% healthy.'
                    : `Healed ${healResult.issues.length} issue(s): ${healResult.issues.join(' ')}`}
                </div>
              )}
            </div>

            {/* 1-Click Offline Media & Vault Status Report */}
            <div className="glass-panel rounded-2xl p-6 border border-[#00F0FF]/25 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-[#00F0FF]" />
                    Offline Media &amp; Vault Status Report
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Live IndexedDB (HarunOfflineAudioDB) audio usage, cached offline lyrics, and encrypted vault footprint.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportStatusReport}
                  className="min-h-[42px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-4 h-4" /> Export Full Offline Media &amp; Vault Report
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                <div className="p-3 rounded-xl bg-black/45 border border-white/10">
                  <div className="text-[11px] text-slate-400">Offline Audio</div>
                  <div className="font-mono text-lg font-bold text-[#00F0FF] mt-0.5">{offlineStats.count}</div>
                  <div className="text-[10px] font-mono text-slate-400">{offlineStats.totalMb.toFixed(2)} MB</div>
                </div>
                <div className="p-3 rounded-xl bg-black/45 border border-white/10">
                  <div className="text-[11px] text-slate-400">Cached Lyrics</div>
                  <div className="font-mono text-lg font-bold text-[#F5B041] mt-0.5">{cachedLyricsCount}</div>
                  <div className="text-[10px] text-slate-400">Offline Vault</div>
                </div>
                <div className="p-3 rounded-xl bg-black/45 border border-white/10">
                  <div className="text-[11px] text-slate-400">Vault Size</div>
                  <div className="font-mono text-lg font-bold text-emerald-300 mt-0.5">{vaultKb} KB</div>
                  <div className="text-[10px] text-slate-400">AES-256-GCM</div>
                </div>
                <div className="p-3 rounded-xl bg-black/45 border border-white/10">
                  <div className="text-[11px] text-slate-400">Bookmarks</div>
                  <div className="font-mono text-lg font-bold text-white mt-0.5">{bookmarksCount}</div>
                  <div className="text-[10px] text-slate-400">Audio &amp; Video</div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span className="font-semibold">Stored IndexedDB Audio Files ({offlineStats.tracks.length})</span>
                  <button
                    type="button"
                    onClick={loadOfflineMediaStats}
                    className="text-[#00F0FF] hover:underline cursor-pointer text-[11px]"
                  >
                    {statsLoading ? 'Refreshing...' : 'Refresh Stats'}
                  </button>
                </div>
                {offlineStats.tracks.length === 0 ? (
                  <div className="p-3 rounded-xl bg-black/35 border border-white/10 text-xs text-slate-400">
                    No local songs currently stored in HarunOfflineAudioDB.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {offlineStats.tracks.map((tr) => (
                      <div
                        key={tr.id}
                        className="p-2.5 rounded-xl bg-black/40 border border-white/10 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{tr.title}</div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {tr.artist} · {tr.folderName} · {formatBytesCompact(tr.sizeBytes)}
                          </div>
                        </div>
                        <button
                          type="button"
                          title="Remove from Offline Storage"
                          onClick={async () => {
                            await removeOfflineTrack(tr.id);
                            await loadOfflineMediaStats();
                          }}
                          className="min-w-[36px] min-h-[36px] px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* TAB 5: PERFORMANCE, SOUND & LIVE WALLPAPERS */}
      {tab === 'performance' && (
        <div className="glass-panel rounded-2xl p-6 space-y-5 max-w-2xl">
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-300">Performance & Data Mode</div>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: '60fps', label: '60fps Ultra' },
                { id: 'balanced', label: 'Balanced' },
                { id: 'low-data', label: 'Low-Data Field Mode' },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => updateSetting('performanceMode', m.id)}
                  className={`min-h-[42px] rounded-xl text-xs font-semibold cursor-pointer ${
                    vault.settings.performanceMode === m.id ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between p-3.5 rounded-xl bg-black/40 border border-white/10 cursor-pointer">
            <span className="text-xs font-semibold text-white">Web Audio UI SoundFX (Clicks, Swooshes & Chimes)</span>
            <input
              type="checkbox"
              checked={vault.settings.soundFxEnabled}
              onChange={(e) => updateSetting('soundFxEnabled', e.target.checked)}
              className="w-4 h-4 accent-[#00F0FF]"
            />
          </label>

          <div className="space-y-4 pt-2 border-t border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-display font-bold text-white">
                  Live Wallpaper Studio (18 Animated Scenes)
                </div>
                <div className="text-xs text-slate-400">
                  {vault.settings.wallpaperAutoTimeSync
                    ? `Auto-synced by Shashemene time → currently "${WALLPAPER_CATALOG.find((w) => w.id === resolveEffectiveWallpaperId(vault.settings))?.name || vault.settings.wallpaperId}"`
                    : `Active theme: ${vault.settings.wallpaperId === 'custom' ? 'Custom Image' : WALLPAPER_CATALOG.find((w) => w.id === vault.settings.wallpaperId)?.name || vault.settings.wallpaperId}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => wallUploadRef.current?.click()}
                className="min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-[#00F0FF]" /> Upload Custom Image
              </button>
              <input
                ref={wallUploadRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) {
                    handleImageFile(f, (url) => {
                      updateSetting('customWallpaperUrl', url);
                      updateSetting('wallpaperId', 'custom');
                    });
                  }
                }}
              />
            </div>

            <label className="flex items-center justify-between p-3.5 rounded-xl bg-black/40 border border-[#F5B041]/30 cursor-pointer gap-3">
              <div>
                <div className="text-xs font-semibold text-white">
                  Smart Sync Wallpaper with Time of Day &amp; Shashemene Salah
                </div>
                <div className="text-[11px] text-slate-400">
                  Automatically shifts between Celestial Crescent (Fajr), Rift Valley Horizon (Morning), Aurora, Shashemene Starfield (Maghrib), and Midnight Fireflies.
                </div>
              </div>
              <input
                id="v7_wallpaper_autosync"
                type="checkbox"
                checked={Boolean(vault.settings.wallpaperAutoTimeSync)}
                onChange={(e) => updateSetting('wallpaperAutoTimeSync', e.target.checked)}
                className="w-4 h-4 accent-[#F5B041] shrink-0"
              />
            </label>

            {/* 18 Animated Wallpaper Thumbnail Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {WALLPAPER_CATALOG.map((w) => {
                const selected = vault.settings.wallpaperId === w.id;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => {
                      SoundFX.click();
                      updateSetting('wallpaperId', w.id);
                    }}
                    className={`group rounded-2xl p-2 text-left border transition cursor-pointer ${
                      selected
                        ? 'border-[#00F0FF] bg-[#00F0FF]/12 shadow-lg shadow-[#00F0FF]/10'
                        : 'border-white/10 bg-black/40 hover:border-white/25'
                    }`}
                  >
                    <div
                      className="h-14 w-full rounded-xl relative overflow-hidden border border-white/10 mb-2"
                      style={{ background: w.bgGradient }}
                    >
                      <span
                        className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full shadow"
                        style={{ backgroundColor: w.accentHex }}
                      />
                      <span
                        className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/55 text-[9px] font-semibold uppercase tracking-wider text-slate-200"
                      >
                        {w.category}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-white truncate px-0.5">{w.name}</div>
                  </button>
                );
              })}
            </div>

            {/* Wallpaper Engine Fine Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-black/40 border border-white/10">
              <div>
                <div className="flex justify-between text-xs text-slate-300 mb-1">
                  <span>Animation Speed</span>
                  <span className="font-mono text-[#00F0FF]">{(vault.settings.wallpaperSpeed ?? 1).toFixed(2)}x</span>
                </div>
                <input
                  id="v7_wall_speed"
                  type="range"
                  min={0.25}
                  max={2}
                  step={0.05}
                  value={vault.settings.wallpaperSpeed ?? 1}
                  onChange={(e) => updateSetting('wallpaperSpeed', Number(e.target.value))}
                  className="w-full accent-[#00F0FF]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-slate-300 mb-1">
                  <span>Particle / Glow Intensity</span>
                  <span className="font-mono text-[#F5B041]">{vault.settings.wallpaperIntensity ?? 70}%</span>
                </div>
                <input
                  id="v7_wall_intensity"
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={vault.settings.wallpaperIntensity ?? 70}
                  onChange={(e) => updateSetting('wallpaperIntensity', Number(e.target.value))}
                  className="w-full accent-[#F5B041]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-slate-300 mb-1">
                  <span>Glass Dimming Overlay</span>
                  <span className="font-mono text-emerald-300">{vault.settings.wallpaperDim ?? 25}%</span>
                </div>
                <input
                  id="v7_wall_dim"
                  type="range"
                  min={0}
                  max={85}
                  step={5}
                  value={vault.settings.wallpaperDim ?? 25}
                  onChange={(e) => updateSetting('wallpaperDim', Number(e.target.value))}
                  className="w-full accent-[#10B981]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-slate-300 mb-1">
                  <span>Backdrop Soft Blur</span>
                  <span className="font-mono text-white">{vault.settings.wallpaperBlurPx ?? 0} px</span>
                </div>
                <input
                  id="v7_wall_blur"
                  type="range"
                  min={0}
                  max={16}
                  step={1}
                  value={vault.settings.wallpaperBlurPx ?? 0}
                  onChange={(e) => updateSetting('wallpaperBlurPx', Number(e.target.value))}
                  className="w-full accent-[#00F0FF]"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
