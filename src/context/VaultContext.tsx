import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { UserProfile, VaultData, ViewId } from '../types/vault';
import {
  EncryptedBinaryBlob,
  EncryptedBlob,
  decryptBinaryWithKey,
  decryptVaultJson,
  encryptBinaryWithKey,
  encryptVaultJson,
  sha256Hex,
} from '../utils/crypto';
import { createInitialVault, migrateVaultSchema } from '../data/seedData';
import { SoundFX } from '../utils/soundfx';
import { getShashemenePrayerTimes } from '../utils/ethiopianDate';
import { fetchWithTimeout, isJsonResponse, safeStorageGet, safeStorageSet } from '../utils/safeWeb';
import { safeJsonParse } from '../utils/sanitize';
import { SecurityAuthEngine } from '../utils/SecurityAuthEngine';

export interface ExecutiveMetrics {
  semesterEarned: number;
  semesterPossibleSoFar: number;
  semesterAvgPct: number;
  maxPossibleTotal: number;
  requiredDailyStudyHours: number;
  monthlySpentEtb: number;
  remainingBudgetEtb: number;
  daysLeftInMonth: number;
  dailySafeToSpendEtb: number;
  savingsRatePct: number;
  projectedMonthEndEtb: number;
  daysUntilBroke: number;
  netWorthEtb: number;
  salahConsistencyPct: number;
  selfTrustPct: number;
  lifeScorePct: number;
  lifeLevel: number;
  salahConflicts: Array<{
    taskId: string;
    taskTitle: string;
    taskTime: string;
    prayerName: string;
    prayerTime: string;
    suggestedSlotTime: string;
  }>;
}

export type SettingsTabId = 'seo' | 'logo' | 'security' | 'devices' | 'status' | 'performance';

interface VaultContextValue {
  user: UserProfile | null;
  token: string | null;
  vault: VaultData | null;
  activeView: ViewId;
  setActiveView: (v: ViewId) => void;
  navHistoryStack: ViewId[];
  canGoBack: boolean;
  goBack: () => void;
  registerBackHandler: (id: string, handler: () => void) => void;
  unregisterBackHandler: (id: string) => void;
  settingsTab: SettingsTabId;
  setSettingsTab: (t: SettingsTabId) => void;
  openDevicesManager: () => void;
  unlockSession: (user: UserProfile, token: string, key: CryptoKey, loadedVault?: VaultData) => Promise<void>;
  lockSession: (reason?: string) => void;
  updateVault: (updater: (prev: VaultData) => VaultData) => void;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  activeUploadsCount: number;
  incrementUpload: () => void;
  decrementUpload: () => void;
  isPrivacyBlurred: boolean;
  lockNotice: string;
  clearLockNotice: () => void;
  pendingApprovalCount: number;
  refreshPendingCount: () => Promise<void>;
  activeDevicesCount: number;
  refreshDevicesCount: () => Promise<void>;
  metrics: ExecutiveMetrics;
  exportLifeOsBackup: () => Promise<void>;
  markBackupCompleted: () => void;
  runIntegrityCheck: () => { ok: boolean; issues: string[]; duplicatesCleaned?: number };
  encryptMediaBytes: (bytes: ArrayBuffer | Uint8Array, mimeType?: string) => Promise<EncryptedBinaryBlob>;
  decryptMediaBytes: (payload: EncryptedBinaryBlob) => Promise<Blob>;
}

const VaultContext = createContext<VaultContextValue | null>(null);

export const VaultProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Strictly closure-scoped decrypted state & CryptoKey (never exposed on window)
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [vault, setVault] = useState<VaultData | null>(null);
  const vaultKeyRef = useRef<CryptoKey | null>(null);

  const [activeView, setActiveViewState] = useState<ViewId>('dashboard');
  const [navHistoryStack, setNavHistoryStack] = useState<ViewId[]>([]);
  const [backHandlersCount, setBackHandlersCount] = useState(0);
  const backHandlersRef = useRef<Array<{ id: string; handler: () => void }>>([]);
  const activeViewRef = useRef<ViewId>('dashboard');
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>('seo');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [activeUploadsCount, setActiveUploadsCount] = useState(0);
  const [isPrivacyBlurred, setIsPrivacyBlurred] = useState(false);
  const [lockNotice, setLockNotice] = useState('');
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);
  const [activeDevicesCount, setActiveDevicesCount] = useState(1);

  const lastActivityRef = useRef<number>(Date.now());
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCloudSyncAtRef = useRef<number>(0);

  useEffect(() => {
    activeViewRef.current = activeView;
  }, [activeView]);

  const refreshPendingCount = useCallback(async () => {
    const localPending = SecurityAuthEngine.getLocalUsers().filter((u) => u.status === 'pending').length;
    try {
      const res = await fetchWithTimeout('/api/auth/bootstrap', { timeoutMs: 8000 });
      if (res.ok && isJsonResponse(res)) {
        const data = (await res.json()) as { pendingCount?: number };
        setPendingApprovalCount(Math.max(data.pendingCount || 0, localPending));
        return;
      }
    } catch {
      // ignore offline or static host
    }
    setPendingApprovalCount(localPending);
  }, []);

  const refreshDevicesCount = useCallback(async () => {
    try {
      const count = await SecurityAuthEngine.getActiveDevicesCount(token);
      setActiveDevicesCount(count);
    } catch {
      // ignore
    }
  }, [token]);

  useEffect(() => {
    refreshPendingCount();
  }, [refreshPendingCount]);

  const pushBrowserHistory = useCallback((stateTag: string) => {
    try {
      window.history.pushState({ lifeosNav: stateTag, ts: Date.now() }, '', window.location.href);
    } catch {
      // ignore sandboxed iframe history restrictions
    }
  }, []);

  const registerBackHandler = useCallback(
    (id: string, handler: () => void) => {
      const exists = backHandlersRef.current.some((item) => item.id === id);
      backHandlersRef.current = [
        ...backHandlersRef.current.filter((item) => item.id !== id),
        { id, handler },
      ];
      setBackHandlersCount(backHandlersRef.current.length);
      if (!exists) {
        pushBrowserHistory(`sub_${id}`);
      }
    },
    [pushBrowserHistory]
  );

  const unregisterBackHandler = useCallback((id: string) => {
    const next = backHandlersRef.current.filter((item) => item.id !== id);
    if (next.length !== backHandlersRef.current.length) {
      backHandlersRef.current = next;
      setBackHandlersCount(next.length);
    }
  }, []);

  const setActiveView = useCallback(
    (v: ViewId) => {
      SoundFX.swoosh();
      const prevView = activeViewRef.current;
      if (v !== prevView) {
        setNavHistoryStack((prev) => [...prev.slice(-24), prevView]);
        pushBrowserHistory(`view_${v}`);
      }
      setActiveViewState(v);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [pushBrowserHistory]
  );

  const goBack = useCallback(() => {
    SoundFX.click();
    // 1. Step back through open modals / sub-views / expanded decks first
    const topHandler = backHandlersRef.current[backHandlersRef.current.length - 1];
    if (topHandler) {
      backHandlersRef.current = backHandlersRef.current.slice(0, -1);
      setBackHandlersCount(backHandlersRef.current.length);
      try {
        topHandler.handler();
      } catch {
        // ignore handler error
      }
      return;
    }

    // 2. Step back through view navigation history stack
    setNavHistoryStack((prev) => {
      if (prev.length > 0) {
        const target = prev[prev.length - 1];
        setActiveViewState(target);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return prev.slice(0, -1);
      }
      if (activeViewRef.current !== 'dashboard') {
        setActiveViewState('dashboard');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return prev;
    });
  }, []);

  // Android Hardware / Browser Back Button Support
  useEffect(() => {
    if (!vault) return;
    const onPopState = () => {
      const hasSub = backHandlersRef.current.length > 0;
      const canStep = hasSub || navHistoryStack.length > 0 || activeViewRef.current !== 'dashboard';
      if (canStep) {
        goBack();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [goBack, navHistoryStack.length, vault]);

  const canGoBack = backHandlersCount > 0 || navHistoryStack.length > 0 || activeView !== 'dashboard';

  const openDevicesManager = useCallback(() => {
    SoundFX.swoosh();
    setSettingsTab('devices');
    if (activeViewRef.current !== 'settings') {
      setNavHistoryStack((prev) => [...prev.slice(-24), activeViewRef.current]);
      pushBrowserHistory('view_settings_devices');
    }
    setActiveViewState('settings');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [pushBrowserHistory]);

  const persistEncryptedVault = useCallback(
    async (dataToSave: VaultData, currentUser: UserProfile, currentToken: string, key: CryptoKey) => {
      setSaveStatus('saving');
      try {
        const blob = await encryptVaultJson(dataToSave, key, dataToSave.schemaVersion);
        // Mirror encrypted ciphertext locally for offline & static-domain availability (evict media caches if quota hit)
        safeStorageSet(`vault_${currentUser.id}`, JSON.stringify(blob), { evictCachesOnQuota: true });

        if (!currentToken.startsWith('local_')) {
          try {
            const res = await fetchWithTimeout(`/api/vault/${encodeURIComponent(currentUser.id)}`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${currentToken}`,
              },
              body: JSON.stringify(blob),
              timeoutMs: 9000,
            });
            if (isJsonResponse(res) && !res.ok) {
              throw new Error('Server save failed');
            }
          } catch {
            // Encrypted vault is already safely stored in localStorage
          }
        }

        // Throttled zero-trust cloud sync to Supabase harun_vault_sync (~every 15s when online)
        const nowTs = Date.now();
        if (
          nowTs - lastCloudSyncAtRef.current >= 15000 &&
          (typeof navigator === 'undefined' || navigator.onLine !== false)
        ) {
          lastCloudSyncAtRef.current = nowTs;
          SecurityAuthEngine.syncVaultBlobByUserId(currentUser.id, blob).catch(() => {});
        }

        setSaveStatus('saved');
      } catch {
        setSaveStatus('error');
      }
    },
    []
  );

  const unlockSession = useCallback(
    async (loggedInUser: UserProfile, sessionToken: string, key: CryptoKey, preloadedVault?: VaultData) => {
      let loaded: VaultData | null = preloadedVault || null;

      if (!loaded) {
        // Try server encrypted vault first (when backend session), fallback to localStorage
        let encryptedBlob: EncryptedBlob | null = null;
        if (!sessionToken.startsWith('local_')) {
          try {
            const res = await fetchWithTimeout(`/api/vault/${encodeURIComponent(loggedInUser.id)}`, {
              headers: { Authorization: `Bearer ${sessionToken}` },
              timeoutMs: 9000,
            });
            if (res.ok && isJsonResponse(res)) {
              const json = (await res.json()) as { exists: boolean; payload?: EncryptedBlob };
              if (json.exists && json.payload) {
                encryptedBlob = json.payload;
              }
            }
          } catch {
            // offline or static fallback
          }
        }

        if (!encryptedBlob) {
          const localRaw = safeStorageGet(`vault_${loggedInUser.id}`);
          if (localRaw) {
            try {
              encryptedBlob = safeJsonParse<EncryptedBlob>(localRaw);
            } catch {
              encryptedBlob = null;
            }
          }
        }

        if (encryptedBlob) {
          const rawDecrypted = await decryptVaultJson<Partial<VaultData>>(encryptedBlob, key);
          loaded = migrateVaultSchema(rawDecrypted);
        } else {
          loaded = createInitialVault(loggedInUser.fullName);
        }
      }

      const binding = loaded.security?.vaultRoleBinding;
      if (binding) {
        if (binding.role !== loggedInUser.role || binding.accountId !== loggedInUser.id) {
          vaultKeyRef.current = null;
          setVault(null);
          setUser(null);
          setToken(null);
          const msg = 'Security Alert: Account privilege mismatch detected inside encrypted vault.';
          setLockNotice(msg);
          throw new Error(msg);
        }
      } else {
        loaded = {
          ...loaded,
          security: {
            bannedDevices: loaded.security?.bannedDevices || [],
            vaultRoleBinding: {
              accountId: loggedInUser.id,
              role: loggedInUser.role,
              emailHash: await sha256Hex(loggedInUser.email.trim().toLowerCase()),
              boundAt: new Date().toISOString(),
            },
          },
        };
        await persistEncryptedVault(loaded, loggedInUser, sessionToken, key);
      }

      if (preloadedVault && binding) {
        await persistEncryptedVault(loaded, loggedInUser, sessionToken, key);
      }

      vaultKeyRef.current = key;
      setUser(loggedInUser);
      setToken(sessionToken);
      setLockNotice('');
      lastActivityRef.current = Date.now();

      SecurityAuthEngine.syncBannedDevicesFromVault(loaded.security?.bannedDevices);
      SecurityAuthEngine.ensureCurrentDeviceRegistered(loggedInUser);
      SoundFX.muted = !loaded.settings.soundFxEnabled;
      setVault(loaded);
      setNavHistoryStack([]);
      backHandlersRef.current = [];
      setBackHandlersCount(0);
      setActiveViewState('dashboard');
      pushBrowserHistory('root_dashboard');
      const activeCnt = await SecurityAuthEngine.getActiveDevicesCount(sessionToken);
      setActiveDevicesCount(Math.max(1, activeCnt));
      if (loggedInUser.role === 'owner') {
        refreshPendingCount();
      }
    },
    [persistEncryptedVault, refreshPendingCount]
  );

  const lockSession = useCallback(
    (reason = '') => {
      SoundFX.lock();
      const activeTok = token;
      vaultKeyRef.current = null;
      setVault(null);
      setUser(null);
      setToken(null);
      setIsPrivacyBlurred(false);
      if (reason) setLockNotice(reason);
      SecurityAuthEngine.lockCurrentDevice(activeTok).catch(() => {});
    },
    [token]
  );

  const updateVault = useCallback(
    (updater: (prev: VaultData) => VaultData) => {
      setVault((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        const withCounter: VaultData = {
          ...next,
          changesSinceBackup: (next.changesSinceBackup ?? prev.changesSinceBackup) + 1,
        };
        SoundFX.muted = !withCounter.settings.soundFxEnabled;

        if (user && token && vaultKeyRef.current) {
          const u = user;
          const t = token;
          const k = vaultKeyRef.current;
          if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
          saveTimeoutRef.current = setTimeout(() => {
            persistEncryptedVault(withCounter, u, t, k);
          }, 400);
        }
        return withCounter;
      });
    },
    [persistEncryptedVault, token, user]
  );

  const incrementUpload = useCallback(() => setActiveUploadsCount((c) => c + 1), []);
  const decrementUpload = useCallback(() => setActiveUploadsCount((c) => Math.max(0, c - 1)), []);

  // ESC Panic Lock (0ms), Tab-Switch Privacy Blur & Inactivity Auto-Logout (with Upload Keep-Alive Guard)
  useEffect(() => {
    if (!vault) return;

    const bumpActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat) {
        const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
        // Double-safety or instant panic lock when not inside a video/fullscreen exit
        if (!document.fullscreenElement && activeTag !== 'VIDEO') {
          lockSession('Panic Lock triggered via ESC.');
        }
      } else {
        bumpActivity();
      }
    };

    const onVisibilityChange = () => {
      if (vault.settings.tabBlurEnabled) {
        setIsPrivacyBlurred(document.hidden);
      } else {
        setIsPrivacyBlurred(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', bumpActivity);
    window.addEventListener('mousemove', bumpActivity, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    const checkSessionValidity = async () => {
      const check = await SecurityAuthEngine.validateCurrentSession(token);
      if (!check.valid) {
        lockSession(check.reason || 'Session ended by Administrator.');
      }
    };

    const onStorageSync = (ev: StorageEvent) => {
      if (ev.key === 'harun_device_registry' || ev.key === 'harun_banned_devices') {
        checkSessionValidity();
        refreshDevicesCount();
      }
    };
    window.addEventListener('storage', onStorageSync);

    const interval = setInterval(() => {
      if (activeUploadsCount > 0) {
        lastActivityRef.current = Date.now(); // Keep-alive while uploading/syncing
        return;
      }
      const mins = Math.min(15, Math.max(10, vault.settings.inactivityMinutes || 12));
      if (Date.now() - lastActivityRef.current > mins * 60 * 1000) {
        lockSession(`Session automatically locked after ${mins} minutes of inactivity.`);
      }
    }, 5000);

    const heartbeatInterval = setInterval(() => {
      checkSessionValidity();
      refreshDevicesCount();
    }, 15000);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', bumpActivity);
      window.removeEventListener('mousemove', bumpActivity);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('storage', onStorageSync);
      clearInterval(interval);
      clearInterval(heartbeatInterval);
    };
  }, [activeUploadsCount, lockSession, refreshDevicesCount, token, vault]);

  const exportLifeOsBackup = useCallback(async () => {
    if (!vault || !user || !vaultKeyRef.current) return;
    const encrypted = await encryptVaultJson(vault, vaultKeyRef.current, vault.schemaVersion);

    let credentials = SecurityAuthEngine.getLocalUsers().find(
      (u) => u.id === user.id || u.email.toLowerCase() === user.email.toLowerCase()
    );

    if (token && !token.startsWith('local_')) {
      try {
        const res = await fetchWithTimeout('/api/auth/export-credentials', {
          headers: { Authorization: `Bearer ${token}` },
          timeoutMs: 6000,
        });
        if (res.ok && isJsonResponse(res)) {
          const data = (await res.json()) as { credentials?: typeof credentials };
          if (data.credentials) {
            credentials = data.credentials;
            SecurityAuthEngine.upsertLocalUser(data.credentials);
          }
        }
      } catch {
        // fall back to local credential store
      }
    }

    const pkg = {
      format: 'harun-lifeos-v1',
      exportedAt: new Date().toISOString(),
      ownerProfile: {
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        email: user.email,
      },
      ...(credentials ? { credentials } : {}),
      encryptedVault: encrypted,
    };
    const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `harun-vault-${new Date().toISOString().slice(0, 10)}.lifeos`;
    a.click();
    URL.revokeObjectURL(url);
    updateVault((prev) => ({
      ...prev,
      lastBackupAt: new Date().toISOString(),
      changesSinceBackup: 0,
    }));
  }, [token, updateVault, user, vault]);

  const markBackupCompleted = useCallback(() => {
    updateVault((prev) => ({
      ...prev,
      lastBackupAt: new Date().toISOString(),
      changesSinceBackup: 0,
    }));
  }, [updateVault]);

  const runIntegrityCheck = useCallback((): { ok: boolean; issues: string[]; duplicatesCleaned?: number } => {
    if (!vault) return { ok: false, issues: ['Vault is locked.'], duplicatesCleaned: 0 };
    const issues: string[] = [];
    if (vault.subjects.length === 0) issues.push('No subjects found.');
    vault.subjects.forEach((s) => {
      if (s.earnedPoints > s.possiblePointsSoFar) {
        issues.push(`${s.name}: earnedPoints (${s.earnedPoints}) exceeds possiblePointsSoFar (${s.possiblePointsSoFar}).`);
      }
    });
    if (vault.finance.wallets.some((w) => Number.isNaN(w.balance))) {
      issues.push('One or more wallets have invalid balance values.');
    }

    const dedupeBy = <T,>(items: T[], keyFn: (x: T) => string): { list: T[]; removed: number } => {
      const seen = new Set<string>();
      const out: T[] = [];
      let removed = 0;
      for (const item of items) {
        const k = keyFn(item).trim().toLowerCase();
        if (!k || !seen.has(k)) {
          if (k) seen.add(k);
          out.push(item);
        } else {
          removed += 1;
        }
      }
      return { list: out, removed };
    };

    const subD = dedupeBy(vault.subjects, (s) => s.name);
    const cornellD = dedupeBy(vault.cornellNotes, (c) => `${c.subject}::${c.title}`);
    const flashD = dedupeBy(vault.flashcards, (f) => `${f.subject}::${f.front}`);
    const buyD = dedupeBy(vault.haveToBuy || [], (b) => `${b.itemName}::${b.horizon}`);
    const quoteD = dedupeBy(vault.customQuotes, (q) => q.text);
    const wtsD = dedupeBy(vault.whatTheySay || [], (w) => `${w.personName}::${w.content}`);
    const wrD = dedupeBy(vault.featuresV7?.wisdomRules || [], (r) => r.rule);
    const lowD = dedupeBy(vault.featuresV8?.lawsOfWisdom || [], (r) => r.rule);
    const pinD = dedupeBy(vault.featuresV9?.pinnedWidgets || [], (p) => `${p.engineId}::${p.skinId}::${p.size}`);

    const duplicatesCleaned =
      subD.removed +
      cornellD.removed +
      flashD.removed +
      buyD.removed +
      quoteD.removed +
      wtsD.removed +
      wrD.removed +
      lowD.removed +
      pinD.removed;

    if (duplicatesCleaned > 0) {
      issues.push(`Removed ${duplicatesCleaned} duplicate item(s) across study, quotes, wisdom, and widgets.`);
    }

    if (issues.length === 0) {
      return { ok: true, issues: [], duplicatesCleaned: 0 };
    }

    updateVault((prev) => ({
      ...prev,
      subjects: subD.list.map((s) => ({
        ...s,
        possiblePointsSoFar: Math.max(s.earnedPoints, s.possiblePointsSoFar),
      })),
      cornellNotes: cornellD.list,
      flashcards: flashD.list,
      haveToBuy: buyD.list,
      customQuotes: quoteD.list,
      whatTheySay: wtsD.list,
      finance: {
        ...prev.finance,
        wallets: prev.finance.wallets.map((w) => ({
          ...w,
          balance: Number.isFinite(w.balance) ? w.balance : 0,
        })),
      },
      featuresV7: prev.featuresV7
        ? { ...prev.featuresV7, wisdomRules: wrD.list }
        : prev.featuresV7,
      featuresV8: prev.featuresV8
        ? { ...prev.featuresV8, lawsOfWisdom: lowD.list }
        : prev.featuresV8,
      featuresV9: prev.featuresV9
        ? { ...prev.featuresV9, pinnedWidgets: pinD.list }
        : prev.featuresV9,
    }));
    return { ok: false, issues, duplicatesCleaned };
  }, [updateVault, vault]);

  // Real-time Executive Manager Auto-Calculations
  const metrics = useMemo<ExecutiveMetrics>(() => {
    if (!vault) {
      return {
        semesterEarned: 0,
        semesterPossibleSoFar: 0,
        semesterAvgPct: 0,
        maxPossibleTotal: 800,
        requiredDailyStudyHours: 2,
        monthlySpentEtb: 0,
        remainingBudgetEtb: 0,
        daysLeftInMonth: 15,
        dailySafeToSpendEtb: 0,
        savingsRatePct: 0,
        projectedMonthEndEtb: 0,
        daysUntilBroke: 30,
        netWorthEtb: 0,
        salahConsistencyPct: 0,
        selfTrustPct: 100,
        lifeScorePct: 0,
        lifeLevel: 1,
        salahConflicts: [],
      };
    }

    // 1. Academic Auto-Math
    const semesterEarned = vault.subjects.reduce((acc, s) => acc + s.earnedPoints, 0);
    const semesterPossibleSoFar = vault.subjects.reduce((acc, s) => acc + s.possiblePointsSoFar, 0);
    const semesterAvgPct = semesterPossibleSoFar > 0 ? Math.round((semesterEarned / semesterPossibleSoFar) * 1000) / 10 : 0;
    const maxPossibleTotal = vault.subjects.reduce(
      (acc, s) => acc + s.earnedPoints + Math.max(0, 100 - s.possiblePointsSoFar),
      0
    );
    const totalChaptersLeft = vault.subjects.reduce(
      (acc, s) => acc + Math.max(0, s.totalChapters - s.chaptersCompleted),
      0
    );
    const requiredDailyStudyHours = Math.round(Math.max(1.5, Math.min(6, totalChaptersLeft * 0.12)) * 10) / 10;

    // 2. Financial Auto-Math
    const now = new Date();
    const curMonthPrefix = now.toISOString().slice(0, 7);
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const daysLeftInMonth = Math.max(1, daysInMonth - now.getDate() + 1);
    const daysElapsed = Math.max(1, now.getDate());

    const monthlyTxs = vault.finance.transactions.filter((tx) => tx.date.startsWith(curMonthPrefix));
    const monthlySpentEtb = monthlyTxs
      .filter((tx) => tx.type === 'expense')
      .reduce((acc, tx) => acc + (tx.currency === 'USD' ? tx.amount * 125 : tx.amount), 0);
    const monthlyIncomeEtb = monthlyTxs
      .filter((tx) => tx.type === 'income')
      .reduce((acc, tx) => acc + (tx.currency === 'USD' ? tx.amount * 125 : tx.amount), 0);

    const remainingBudgetEtb = vault.finance.monthlyBudgetEtb - monthlySpentEtb;
    const dailySafeToSpendEtb = Math.max(0, Math.round(remainingBudgetEtb / daysLeftInMonth));
    const dailyBurn = monthlySpentEtb / daysElapsed;
    const projectedMonthEndEtb = Math.round(vault.finance.monthlyBudgetEtb - dailyBurn * daysInMonth);
    const netWorthEtb = Math.round(
      vault.finance.wallets.reduce((acc, w) => acc + (w.currency === 'USD' ? w.balance * 125 : w.balance), 0)
    );
    const daysUntilBroke = dailyBurn > 0 ? Math.min(999, Math.round(netWorthEtb / dailyBurn)) : 999;
    const savingsRatePct =
      monthlyIncomeEtb > 0 ? Math.max(0, Math.round(((monthlyIncomeEtb - monthlySpentEtb) / monthlyIncomeEtb) * 100)) : 0;

    // 3. Ibada, Self-Trust & Life Score
    const todayStr = now.toISOString().slice(0, 10);
    const todaySalah = vault.ibada.logs[todayStr];
    const fardCount = todaySalah
      ? [todaySalah.fajr.fard, todaySalah.dhuhr.fard, todaySalah.asr.fard, todaySalah.maghrib.fard, todaySalah.isha.fard].filter(Boolean).length
      : 0;
    const salahLogsList = Object.values(vault.ibada.logs).slice(-7);
    const totalFardsLogged = salahLogsList.reduce(
      (acc, l) =>
        acc + [l.fajr.fard, l.dhuhr.fard, l.asr.fard, l.maghrib.fard, l.isha.fard].filter(Boolean).length,
      0
    );
    const salahConsistencyPct = salahLogsList.length > 0 ? Math.round((totalFardsLogged / (salahLogsList.length * 5)) * 100) : Math.round((fardCount / 5) * 100);

    const keptTotal = vault.mirror.promises.reduce((a, p) => a + p.keptCount, 0);
    const totalPromises = vault.mirror.promises.reduce((a, p) => a + p.keptCount + p.brokenCount, 0);
    const selfTrustPct = totalPromises > 0 ? Math.round((keptTotal / totalPromises) * 100) : 100;

    const completedTasks = vault.tasks.filter((t) => t.completed).length;
    const taskPct = vault.tasks.length > 0 ? (completedTasks / vault.tasks.length) * 100 : 80;
    const lifeScorePct = Math.round(semesterAvgPct * 0.35 + salahConsistencyPct * 0.3 + selfTrustPct * 0.2 + taskPct * 0.15);
    const lifeLevel = Math.floor(vault.mirror.xp / 250) + 1;

    // 4. Salah & Schedule Conflict Detector (incl. Friday Jumu'ah 12:15–13:30 EAT)
    const prayerTimes = getShashemenePrayerTimes(now);
    const isFriday = now.getDay() === 5;
    const blockedWindows: Array<{ name: string; time24: string; startMin: number; endMin: number }> = prayerTimes.map((p) => ({
      name: p.name,
      time24: p.time24,
      startMin: p.minutesFromMidnight - 20,
      endMin: p.minutesFromMidnight + 25,
    }));
    if (isFriday) {
      blockedWindows.push({
        name: "Jumu'ah Khutbah & Prayer",
        time24: '12:15',
        startMin: 12 * 60 + 15,
        endMin: 13 * 60 + 30,
      });
    }

    const occupiedTaskMins = vault.tasks
      .filter((t) => !t.completed && t.dueDate === todayStr && t.dueTime)
      .map((t) => {
        const [th, tm] = (t.dueTime || '').split(':').map(Number);
        return Number.isNaN(th) || Number.isNaN(tm) ? -1 : th * 60 + tm;
      })
      .filter((m) => m >= 0);

    const findFreeSlotAfter = (afterMin: number): string => {
      const scanRanges = [
        [Math.max(330, afterMin + 30), 21 * 60 + 30],
        [330, 21 * 60 + 30],
      ];
      for (const [start, end] of scanRanges) {
        for (let m = Math.ceil(start / 15) * 15; m <= end; m += 15) {
          const hitsPrayer = blockedWindows.some((w) => m >= w.startMin - 15 && m <= w.endMin + 15);
          const hitsTask = occupiedTaskMins.some((tm) => Math.abs(m - tm) < 35);
          if (!hitsPrayer && !hitsTask) {
            const hh = String(Math.floor(m / 60)).padStart(2, '0');
            const mm = String(m % 60).padStart(2, '0');
            return `${hh}:${mm}`;
          }
        }
      }
      return '16:30';
    };

    const salahConflicts: ExecutiveMetrics['salahConflicts'] = [];
    for (const task of vault.tasks) {
      if (task.completed || !task.dueTime || task.dueDate !== todayStr) continue;
      const [th, tm] = task.dueTime.split(':').map(Number);
      if (Number.isNaN(th) || Number.isNaN(tm)) continue;
      const taskMin = th * 60 + tm;
      for (const w of blockedWindows) {
        if (taskMin >= w.startMin && taskMin <= w.endMin) {
          salahConflicts.push({
            taskId: task.id,
            taskTitle: task.title,
            taskTime: task.dueTime,
            prayerName: w.name,
            prayerTime: w.time24,
            suggestedSlotTime: findFreeSlotAfter(Math.max(taskMin, w.endMin)),
          });
          break;
        }
      }
    }

    return {
      semesterEarned,
      semesterPossibleSoFar,
      semesterAvgPct,
      maxPossibleTotal,
      requiredDailyStudyHours,
      monthlySpentEtb,
      remainingBudgetEtb,
      daysLeftInMonth,
      dailySafeToSpendEtb,
      savingsRatePct,
      projectedMonthEndEtb,
      daysUntilBroke,
      netWorthEtb,
      salahConsistencyPct,
      selfTrustPct,
      lifeScorePct,
      lifeLevel,
      salahConflicts,
    };
  }, [vault]);

  const clearLockNotice = useCallback(() => setLockNotice(''), []);

  const encryptMediaBytes = useCallback(async (bytes: ArrayBuffer | Uint8Array, mimeType = 'application/octet-stream') => {
    if (!vaultKeyRef.current) {
      throw new Error('Vault session is locked.');
    }
    return encryptBinaryWithKey(bytes, vaultKeyRef.current, mimeType);
  }, []);

  const decryptMediaBytes = useCallback(async (payload: EncryptedBinaryBlob) => {
    if (!vaultKeyRef.current) {
      throw new Error('Vault session is locked.');
    }
    return decryptBinaryWithKey(payload, vaultKeyRef.current);
  }, []);

  return (
    <VaultContext.Provider
      value={{
        user,
        token,
        vault,
        activeView,
        setActiveView,
        navHistoryStack,
        canGoBack,
        goBack,
        registerBackHandler,
        unregisterBackHandler,
        settingsTab,
        setSettingsTab,
        openDevicesManager,
        unlockSession,
        lockSession,
        updateVault,
        saveStatus,
        activeUploadsCount,
        incrementUpload,
        decrementUpload,
        isPrivacyBlurred,
        lockNotice,
        clearLockNotice,
        pendingApprovalCount,
        refreshPendingCount,
        activeDevicesCount,
        refreshDevicesCount,
        metrics,
        exportLifeOsBackup,
        markBackupCompleted,
        runIntegrityCheck,
        encryptMediaBytes,
        decryptMediaBytes,
      }}
    >
      {children}
    </VaultContext.Provider>
  );
};

export function useVault(): VaultContextValue {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error('useVault must be used within VaultProvider');
  return ctx;
}
