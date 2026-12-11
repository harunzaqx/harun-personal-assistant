import React, { useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Palette,
  RefreshCw,
  Shield,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { BrandLogo } from '../components/Logo';
import { SoundFX } from '../utils/soundfx';
import { SettingsState, VaultData } from '../types/vault';
import { migrateVaultSchema } from '../data/seedData';
import { deriveAuthAndVaultKeys } from '../utils/crypto';
import { findLocalUser, getLocalUsers, isJsonResponse, wipeAllLocalAuthAndVaultStorage } from '../utils/localAuth';
import { fetchWithTimeout } from '../utils/safeWeb';

export const SettingsView: React.FC = () => {
  const { user, token, vault, updateVault, exportLifeOsBackup, runIntegrityCheck, saveStatus, lockSession } = useVault();
  const [tab, setTab] = useState<'seo' | 'logo' | 'security' | 'status' | 'performance'>('seo');
  const [healResult, setHealResult] = useState<{ ok: boolean; issues: string[] } | null>(null);
  const [mergeMsg, setMergeMsg] = useState('');

  const [factoryResetOpen, setFactoryResetOpen] = useState(false);
  const [factoryPassword, setFactoryPassword] = useState('');
  const [showFactoryPass, setShowFactoryPass] = useState(false);
  const [factoryError, setFactoryError] = useState('');
  const [factoryBusy, setFactoryBusy] = useState(false);

  const logoUploadRef = useRef<HTMLInputElement | null>(null);
  const wallUploadRef = useRef<HTMLInputElement | null>(null);
  const importLifeOsRef = useRef<HTMLInputElement | null>(null);

  if (!vault) return null;

  const updateSetting = <K extends keyof SettingsState>(key: K, val: SettingsState[K]) => {
    updateVault((prev) => ({
      ...prev,
      settings: { ...prev.settings, [key]: val },
    }));
  };

  const handleImageFile = (file: File, onDataUrl: (url: string) => void) => {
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

    setFactoryBusy(true);
    try {
      const localMatch =
        (user && findLocalUser(user.email)) ||
        (user && findLocalUser(user.username)) ||
        getLocalUsers().find((u) => u.id === user?.id);

      let activeSalt = localMatch?.salt || '';
      let expectedVerifier = localMatch?.authVerifier || '';

      if ((!activeSalt || !expectedVerifier) && token && !token.startsWith('local_')) {
        const credRes = await fetchWithTimeout('/api/auth/export-credentials', {
          headers: { Authorization: `Bearer ${token}` },
          timeoutMs: 6000,
        });
        if (credRes.ok && isJsonResponse(credRes)) {
          const data = (await credRes.json()) as {
            credentials?: { salt?: string; authVerifier?: string };
          };
          activeSalt = data.credentials?.salt || '';
          expectedVerifier = data.credentials?.authVerifier || '';
        }
      }

      if (!activeSalt || !expectedVerifier) {
        setFactoryError('Could not locate credential verifier for this session.');
        setFactoryBusy(false);
        return;
      }

      const { authVerifier } = await deriveAuthAndVaultKeys(factoryPassword, activeSalt);
      if (authVerifier !== expectedVerifier) {
        setFactoryError('Incorrect master password. Factory reset aborted.');
        setFactoryBusy(false);
        return;
      }

      if (token && !token.startsWith('local_') && user?.role === 'owner') {
        try {
          const res = await fetchWithTimeout('/api/auth/factory-reset', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ authVerifier }),
            timeoutMs: 7000,
          });
          if (isJsonResponse(res) && !res.ok) {
            const errData = (await res.json()) as { error?: string };
            setFactoryError(errData.error || 'Server verification failed for factory reset.');
            setFactoryBusy(false);
            return;
          }
        } catch {
          // Proceed with local wipe if network/static host
        }
      }

      wipeAllLocalAuthAndVaultStorage();
      setFactoryPassword('');
      setFactoryResetOpen(false);
      lockSession();
      window.location.reload();
    } catch (err) {
      setFactoryError(err instanceof Error ? err.message : 'Unable to verify master password.');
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

      {/* 5 Plain-English Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'seo', label: '1. Website Name, SEO & Info', icon: Globe },
          { id: 'logo', label: '2. Logo & Icon Studio', icon: Palette },
          { id: 'security', label: '3. Login & Security Controls', icon: Shield },
          { id: 'status', label: '4. Status & System Checks', icon: Activity },
          { id: 'performance', label: '5. Performance, Sound & Wallpapers', icon: Sliders },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => { SoundFX.click(); setTab(t.id as typeof tab); }}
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
                  This permanently erases your stored email, username, password verifier, recovery hashes, and encrypted local vault, then restarts into Step 1 of Owner Initialization.
                </p>

                {factoryError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">
                    {factoryError}
                  </div>
                )}

                <div>
                  <label htmlFor="factory-reset-password" className="block text-xs font-medium text-slate-200 mb-1.5">
                    Confirm Master Password
                  </label>
                  <div className="flex items-center rounded-xl bg-black/55 border border-white/15 focus-within:border-rose-400 min-h-[44px]">
                    <input
                      id="factory-reset-password"
                      type={showFactoryPass ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={factoryPassword}
                      onChange={(e) => setFactoryPassword(e.target.value)}
                      placeholder="Enter your Master Password to confirm"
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

                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={factoryBusy}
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

      {/* TAB 4: STATUS & SYSTEM INDICATORS + SELF-HEAL */}
      {tab === 'status' && (
        <div className="glass-panel rounded-2xl p-6 space-y-4 max-w-2xl">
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
      )}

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

          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-300">Animated Live Wallpapers</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {([
                { id: 'obsidian-aurora', label: 'Obsidian Aurora' },
                { id: 'cyber-grid', label: 'Cyber Cyan Grid' },
                { id: 'gold-nebula', label: 'Royal Gold Nebula' },
                { id: 'shashemene-night', label: 'Shashemene Night' },
                { id: 'emerald-matrix', label: 'Emerald Matrix' },
                { id: 'minimal-void', label: 'Minimal Obsidian' },
              ] as const).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => updateSetting('wallpaperId', w.id)}
                  className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold cursor-pointer ${
                    vault.settings.wallpaperId === w.id ? 'bg-[#F5B041] text-slate-950' : 'bg-white/5 text-slate-300'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => wallUploadRef.current?.click()}
              className="min-h-[40px] px-4 rounded-xl bg-white/10 text-xs text-white cursor-pointer"
            >
              Upload Custom Wallpaper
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
        </div>
      )}
    </div>
  );
};
