import {
  EncryptedBlob,
  constantTimeEqual,
  decryptVaultJson,
  deriveAuthAndVaultKeys,
  encryptVaultJson,
  generate12WordRecoveryKey,
  generate6DigitPin,
  generateSaltHex,
  sha256Hex,
} from './crypto';
import { createInitialVault, migrateVaultSchema } from '../data/seedData';
import { BannedDeviceEntry, DeviceRecord, UserProfile, VaultData } from '../types/vault';
import { fetchWithTimeout, isJsonResponse, safeStorageGet, safeStorageRemove, safeStorageSet } from './safeWeb';
import { safeJsonParse } from './sanitize';
import { getPublicSupabaseBridge, isValidSupabaseUrl } from './cloudStorage';

export const OWNER_INIT_STORAGE_KEY = 'harun_owner_initialized';
export const OWNER_PROFILE_STORAGE_KEY = 'harun_owner_profile';
export const TRUSTED_DEVICE_STORAGE_KEY = 'harun_trusted_device';
export const LOCAL_USERS_STORAGE_KEY = 'harun_local_users';
export const DEVICE_ID_STORAGE_KEY = 'harun_device_id';
export const DEVICE_REGISTRY_STORAGE_KEY = 'harun_device_registry';
export const BANNED_DEVICES_STORAGE_KEY = 'harun_banned_devices';
export const ACTIVE_SESSION_ID_STORAGE_KEY = 'harun_active_session_id';

export const BANNED_DEVICE_ERROR = 'Access Blocked: This device has been banned by the Administrator';

const LOCKOUT_SCHEDULE_SECONDS = [0, 0, 0, 30, 60, 300, 900];
const SAFE_USER_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

export interface LocalUserCredentialRecord {
  id: string;
  fullName: string;
  username: string;
  email: string;
  role: 'owner' | 'member';
  status: 'approved' | 'pending' | 'rejected' | 'suspended';
  salt: string;
  authVerifier: string;
  recoveryKeyHash: string;
  pinHash: string;
  secQ1: string;
  secA1Hash: string;
  secQ2: string;
  secA2Hash: string;
  storageQuotaMb: number;
  noteToHarun?: string;
  createdAt: string;
  failedAttempts?: number;
  lockedUntil?: number;
  needsFirstLocalBind?: boolean;
}

export interface LifeOsBackupPackage {
  format?: string;
  exportedAt?: string;
  ownerProfile?: {
    id?: string;
    fullName?: string;
    username?: string;
    email?: string;
  };
  credentials?: Partial<LocalUserCredentialRecord> & {
    pbkdf2Hash?: string;
  };
  encryptedVault?: EncryptedBlob;
  user?: Partial<LocalUserCredentialRecord> & {
    pbkdf2Hash?: string;
  };
  vault?: EncryptedBlob;
}

export interface DeviceProfileMeta {
  deviceId: string;
  deviceName: string;
  osBrowser: string;
  platformType: 'mobile' | 'tablet' | 'desktop';
}

export interface OwnerInitParams {
  fullName: string;
  username: string;
  email: string;
  password: string;
  secQ1: string;
  secA1: string;
  secQ2: string;
  secA2: string;
  claimToken?: string;
  claimCode?: string;
}

export interface OwnerInitResult {
  user: UserProfile;
  token: string;
  vaultKey: CryptoKey;
  initialVault: VaultData;
  words: string;
  pin: string;
  secQ1: string;
  secQ2: string;
}

export interface PublicRegisterParams {
  fullName: string;
  username: string;
  email: string;
  password: string;
  secQ1: string;
  secA1: string;
  secQ2: string;
  secA2: string;
  noteToHarun: string;
}

export interface BootstrapResult {
  hasOwner: boolean;
  pendingCount: number;
  isBanned: boolean;
  banReason: string;
  currentDeviceId: string;
  activeDevicesCount: number;
}

function createUniqueId(prefix = 'usr'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${generateSaltHex(8)}`;
}

// ==================== DEVICE FINGERPRINTING & REGISTRY STORAGE ====================

export function getCurrentDeviceId(): string {
  const existing = safeStorageGet(DEVICE_ID_STORAGE_KEY);
  if (existing && existing.trim()) return existing.trim();
  const created = createUniqueId('dev');
  safeStorageSet(DEVICE_ID_STORAGE_KEY, created);
  return created;
}

export function detectDeviceProfile(): DeviceProfileMeta {
  const deviceId = getCurrentDeviceId();
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const platform = typeof navigator !== 'undefined' ? navigator.platform || '' : '';
  const touchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;

  let os = 'Unknown OS';
  let platformType: 'mobile' | 'tablet' | 'desktop' = 'desktop';

  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) {
    os = 'iPadOS';
    platformType = 'tablet';
  } else if (/iPhone|iPod/i.test(ua)) {
    os = 'iPhone';
    platformType = 'mobile';
  } else if (/Android/i.test(ua)) {
    os = 'Android';
    platformType = /Mobile/i.test(ua) ? 'mobile' : 'tablet';
  } else if (/Windows/i.test(ua) || /Win/i.test(platform)) {
    os = 'Windows';
    platformType = 'desktop';
  } else if (/Mac/i.test(ua) || /Mac/i.test(platform)) {
    os = 'macOS';
    platformType = 'desktop';
  } else if (/Linux/i.test(ua) || /X11/i.test(ua)) {
    os = 'Linux';
    platformType = 'desktop';
  }

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/CriOS|Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/FxiOS|Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  const formFactor = platformType === 'mobile' ? 'Mobile' : platformType === 'tablet' ? 'Tablet' : 'Desktop';
  const osBrowser = `${os} ${browser} — ${formFactor}`;

  return {
    deviceId,
    deviceName: osBrowser,
    osBrowser,
    platformType,
  };
}

function readLocalDevices(): DeviceRecord[] {
  const raw = safeStorageGet(DEVICE_REGISTRY_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = safeJsonParse<unknown>(raw);
    return Array.isArray(parsed) ? (parsed as DeviceRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalDevices(devices: DeviceRecord[]): void {
  safeStorageSet(DEVICE_REGISTRY_STORAGE_KEY, JSON.stringify(devices));
}

function readLocalBannedDevices(): BannedDeviceEntry[] {
  const raw = safeStorageGet(BANNED_DEVICES_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = safeJsonParse<unknown>(raw);
    return Array.isArray(parsed) ? (parsed as BannedDeviceEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLocalBannedDevices(entries: BannedDeviceEntry[]): void {
  safeStorageSet(BANNED_DEVICES_STORAGE_KEY, JSON.stringify(entries));
}

export function getLocalBannedDevice(deviceId = getCurrentDeviceId()): BannedDeviceEntry | undefined {
  return readLocalBannedDevices().find((b) => b.deviceId === deviceId);
}

// ==================== USER CREDENTIAL LOCAL STORE ====================

export function getLocalUsers(): LocalUserCredentialRecord[] {
  const raw = safeStorageGet(LOCAL_USERS_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = safeJsonParse<unknown>(raw);
    return Array.isArray(parsed) ? (parsed as LocalUserCredentialRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalUsers(users: LocalUserCredentialRecord[]): void {
  safeStorageSet(LOCAL_USERS_STORAGE_KEY, JSON.stringify(users));
}

export function upsertLocalUser(record: LocalUserCredentialRecord): void {
  const list = getLocalUsers();
  const idx = list.findIndex(
    (u) =>
      u.id === record.id ||
      u.email.toLowerCase() === record.email.toLowerCase() ||
      u.username.toLowerCase() === record.username.toLowerCase()
  );
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...record };
  } else {
    list.push(record);
  }
  saveLocalUsers(list);
}

export function findLocalUser(identifier: string): LocalUserCredentialRecord | undefined {
  const q = identifier.trim().toLowerCase();
  if (!q) return undefined;
  return getLocalUsers().find((u) => u.email.toLowerCase() === q || u.username.toLowerCase() === q);
}

export function getLocalOwner(): LocalUserCredentialRecord | undefined {
  return getLocalUsers().find((u) => u.role === 'owner');
}

// ==================== DEVICE SESSION REGISTRATION ====================

function upsertLocalDeviceSession(params: {
  user: Pick<UserProfile, 'id' | 'username' | 'fullName' | 'role'>;
  sessionId: string | null;
  status: 'active' | 'logged_out' | 'banned';
  trusted: boolean;
  isPrimary?: boolean;
  incrementLoginCount?: boolean;
}): DeviceRecord {
  const meta = detectDeviceProfile();
  const devices = readLocalDevices();
  const now = new Date().toISOString();
  const idx = devices.findIndex((d) => d.deviceId === meta.deviceId);
  const existing = idx >= 0 ? devices[idx] : null;

  // Never override banned status accidentally during a normal registration write
  const banned = getLocalBannedDevice(meta.deviceId);
  const resolvedStatus = banned ? 'banned' : params.status;

  const updated: DeviceRecord = {
    deviceId: meta.deviceId,
    deviceName: existing?.deviceName || (params.isPrimary ? `${meta.osBrowser} (Primary)` : meta.deviceName),
    osBrowser: meta.osBrowser,
    platformType: meta.platformType,
    userId: params.user.id,
    username: params.user.username,
    userFullName: params.user.fullName,
    role: params.user.role,
    firstSeenAt: existing?.firstSeenAt || now,
    lastActiveAt: now,
    loginCount: (existing?.loginCount || 0) + (params.incrementLoginCount ? 1 : 0),
    status: resolvedStatus,
    trusted: existing?.trusted ?? params.trusted,
    isPrimary: existing?.isPrimary ?? params.isPrimary ?? false,
    activeSessionId: resolvedStatus === 'active' ? params.sessionId : null,
    bannedAt: banned?.bannedAt || existing?.bannedAt,
    banReason: banned?.reason || existing?.banReason,
  };

  if (idx >= 0) {
    devices[idx] = updated;
  } else {
    devices.unshift(updated);
  }
  writeLocalDevices(devices);

  if (resolvedStatus === 'active' && params.sessionId) {
    try {
      sessionStorage.setItem(ACTIVE_SESSION_ID_STORAGE_KEY, params.sessionId);
    } catch {
      // ignore sessionStorage error
    }
  }
  return updated;
}

// ==================== BACKUP IMPORT & CACHE WIPE ====================

export function parseBackupPackage(rawText: string): {
  user: LocalUserCredentialRecord;
  encryptedVault: EncryptedBlob;
  hasFullCredentials: boolean;
} {
  const pkg = safeJsonParse<LifeOsBackupPackage>(rawText);
  const encVault = pkg.encryptedVault || pkg.vault;
  const prof = pkg.ownerProfile || pkg.user;
  const creds = pkg.credentials || pkg.user;

  if (!encVault || !encVault.iv || !encVault.ciphertext || !prof) {
    throw new Error('Unrecognized .lifeos / .json vault backup format.');
  }

  const fullName = (creds?.fullName || prof.fullName || 'Owner').trim();
  const username = (creds?.username || prof.username || 'owner').trim();
  const email = (creds?.email || prof.email || '').trim().toLowerCase();
  const rawId = (creds?.id || prof.id || '').trim();
  const id = SAFE_USER_ID_RE.test(rawId) ? rawId : createUniqueId('usr');

  const salt = creds?.salt || '';
  const authVerifier = creds?.authVerifier || creds?.pbkdf2Hash || '';
  const hasFullCredentials = Boolean(salt && authVerifier);

  const record: LocalUserCredentialRecord = {
    id,
    fullName,
    username,
    email,
    role: 'owner',
    status: 'approved',
    salt,
    authVerifier,
    recoveryKeyHash: creds?.recoveryKeyHash || '',
    pinHash: creds?.pinHash || '',
    secQ1: creds?.secQ1 || 'What city were you born in?',
    secA1Hash: creds?.secA1Hash || '',
    secQ2: creds?.secQ2 || 'What is your childhood nickname?',
    secA2Hash: creds?.secA2Hash || '',
    storageQuotaMb: creds?.storageQuotaMb || 1024,
    createdAt: creds?.createdAt || pkg.exportedAt || new Date().toISOString(),
    needsFirstLocalBind: !hasFullCredentials,
  };

  return {
    user: record,
    encryptedVault: encVault,
    hasFullCredentials,
  };
}

export function commitBackupPackageToLocalStorage(parsed: {
  user: LocalUserCredentialRecord;
  encryptedVault: EncryptedBlob;
  hasFullCredentials: boolean;
}): void {
  const { user: record, encryptedVault: encVault } = parsed;
  const others = getLocalUsers().filter((u) => u.role !== 'owner' && u.id !== record.id);
  saveLocalUsers([record, ...others]);

  safeStorageSet(`vault_${record.id}`, JSON.stringify(encVault), { evictCachesOnQuota: true });
  safeStorageSet(OWNER_INIT_STORAGE_KEY, '1');
  safeStorageSet(
    OWNER_PROFILE_STORAGE_KEY,
    JSON.stringify({
      id: record.id,
      fullName: record.fullName,
      username: record.username,
      email: record.email,
      initializedAt: record.createdAt,
    })
  );
}

export function importBackupPackageToLocalStorage(rawText: string): {
  user: LocalUserCredentialRecord;
  encryptedVault: EncryptedBlob;
  hasFullCredentials: boolean;
} {
  const parsed = parseBackupPackage(rawText);
  commitBackupPackageToLocalStorage(parsed);
  return parsed;
}

export function wipeAllLocalAuthAndVaultStorage(options: { includeDeviceBans?: boolean } = {}): void {
  const preserveDeviceId = safeStorageGet(DEVICE_ID_STORAGE_KEY);
  const preserveBanned = options.includeDeviceBans ? null : safeStorageGet(BANNED_DEVICES_STORAGE_KEY);
  const preserveDevices = options.includeDeviceBans ? null : safeStorageGet(DEVICE_REGISTRY_STORAGE_KEY);

  const explicitKeys = [
    OWNER_INIT_STORAGE_KEY,
    OWNER_PROFILE_STORAGE_KEY,
    TRUSTED_DEVICE_STORAGE_KEY,
    LOCAL_USERS_STORAGE_KEY,
    'ownerProfile',
    'pendingUsers',
    'failedAttempts',
    'lifeos_vault',
  ];

  for (const key of explicitKeys) {
    safeStorageRemove(key);
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const toDelete: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k) continue;
        if (
          k.startsWith('vault_') ||
          k.startsWith('harun_') ||
          k.startsWith('auth_') ||
          k.includes('ownerProfile') ||
          k.includes('pendingUsers') ||
          k.includes('failedAttempts')
        ) {
          toDelete.push(k);
        }
      }
      for (const k of toDelete) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore storage restriction
  }

  if (preserveDeviceId) {
    safeStorageSet(DEVICE_ID_STORAGE_KEY, preserveDeviceId);
  }
  if (!options.includeDeviceBans) {
    if (preserveBanned) safeStorageSet(BANNED_DEVICES_STORAGE_KEY, preserveBanned);
    if (preserveDevices) safeStorageSet(DEVICE_REGISTRY_STORAGE_KEY, preserveDevices);
  }

  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.clear();
    }
  } catch {
    // ignore sessionStorage restriction
  }
}

// ==================== UNIFIED SECURITY AUTH ENGINE ====================

export const SecurityAuthEngine = {
  getCurrentDeviceId,
  detectDeviceProfile,
  getLocalUsers,
  findLocalUser,
  getLocalOwner,
  upsertLocalUser,
  importLifeOsBackup: importBackupPackageToLocalStorage,

  async checkCurrentDeviceBan(): Promise<{ isBanned: boolean; reason: string; deviceId: string }> {
    const deviceId = getCurrentDeviceId();
    const localBan = getLocalBannedDevice(deviceId);
    if (localBan) {
      return { isBanned: true, reason: localBan.reason || BANNED_DEVICE_ERROR, deviceId };
    }
    try {
      const res = await fetchWithTimeout(`/api/auth/device-status?deviceId=${encodeURIComponent(deviceId)}`, {
        timeoutMs: 4000,
      });
      if (res.ok && isJsonResponse(res)) {
        const data = (await res.json()) as { isBanned?: boolean; reason?: string };
        if (data.isBanned) {
          const reason = data.reason || BANNED_DEVICE_ERROR;
          const entries = readLocalBannedDevices();
          if (!entries.some((e) => e.deviceId === deviceId)) {
            entries.push({ deviceId, bannedAt: new Date().toISOString(), reason });
            writeLocalBannedDevices(entries);
          }
          return { isBanned: true, reason, deviceId };
        }
      }
    } catch {
      // static / offline mode relies on local ban check
    }
    return { isBanned: false, reason: '', deviceId };
  },

  async bootstrap(): Promise<BootstrapResult> {
    const deviceId = getCurrentDeviceId();
    const localBan = getLocalBannedDevice(deviceId);

    try {
      const res = await fetchWithTimeout(`/api/auth/bootstrap?deviceId=${encodeURIComponent(deviceId)}`, {
        timeoutMs: 5000,
      });
      if (res.ok && isJsonResponse(res)) {
        const d = (await res.json()) as {
          hasOwner?: boolean;
          pendingCount?: number;
          isBanned?: boolean;
          banReason?: string;
          activeDevicesCount?: number;
        };
        const serverHasOwner = Boolean(d.hasOwner);
        const localOwner = getLocalOwner();
        let resolvedHasOwner = serverHasOwner;

        if (serverHasOwner) {
          safeStorageSet(OWNER_INIT_STORAGE_KEY, '1');
        } else if (localOwner) {
          resolvedHasOwner = true;
          safeStorageSet(OWNER_INIT_STORAGE_KEY, '1');
        } else {
          resolvedHasOwner = false;
          safeStorageRemove(OWNER_INIT_STORAGE_KEY);
          safeStorageRemove(OWNER_PROFILE_STORAGE_KEY);
        }

        const isBanned = Boolean(localBan || d.isBanned);
        if (d.isBanned && !localBan) {
          const entries = readLocalBannedDevices();
          entries.push({
            deviceId,
            bannedAt: new Date().toISOString(),
            reason: d.banReason || BANNED_DEVICE_ERROR,
          });
          writeLocalBannedDevices(entries);
        }

        const localActive = readLocalDevices().filter((dev) => dev.status === 'active').length;
        return {
          hasOwner: resolvedHasOwner,
          pendingCount: d.pendingCount || 0,
          isBanned,
          banReason: localBan?.reason || d.banReason || BANNED_DEVICE_ERROR,
          currentDeviceId: deviceId,
          activeDevicesCount: Math.max(d.activeDevicesCount || 0, localActive),
        };
      }
    } catch {
      // static Vercel / offline fallback
    }

    const localOwnerFlag = Boolean(
      getLocalOwner() || (safeStorageGet(OWNER_INIT_STORAGE_KEY) && safeStorageGet(OWNER_PROFILE_STORAGE_KEY))
    );
    const localActive = readLocalDevices().filter((dev) => dev.status === 'active').length;
    const localPending = getLocalUsers().filter((u) => u.status === 'pending').length;

    return {
      hasOwner: localOwnerFlag,
      pendingCount: localPending,
      isBanned: Boolean(localBan),
      banReason: localBan?.reason || BANNED_DEVICE_ERROR,
      currentDeviceId: deviceId,
      activeDevicesCount: localActive,
    };
  },

  async verifyOwnerClaimCode(claimCode: string): Promise<{
    ok: boolean;
    claimToken?: string;
    claimCode?: string;
    notConfigured?: boolean;
    error?: string;
  }> {
    const candidate = (claimCode || '').trim();
    if (!candidate) {
      return { ok: false, error: 'Enter your private Owner Claim Passcode.' };
    }

    const deviceId = getCurrentDeviceId();
    try {
      const res = await fetchWithTimeout('/api/auth/verify-owner-claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claimCode: candidate, deviceId }),
        timeoutMs: 6000,
      });
      if (isJsonResponse(res)) {
        const data = (await res.json()) as {
          ok?: boolean;
          claimToken?: string;
          notConfigured?: boolean;
          error?: string;
        };
        if (res.ok && data.ok) {
          return { ok: true, claimToken: data.claimToken, claimCode: candidate };
        }
        if (res.status !== 404) {
          return {
            ok: false,
            notConfigured: data.notConfigured,
            error: data.error || 'Invalid Owner Claim Passcode. Owner setup blocked.',
          };
        }
      }
    } catch {
      // Static domain fallback continues below
    }

    const envHash = String(import.meta.env.VITE_OWNER_CLAIM_HASH || '').trim().toLowerCase();
    const envSalt = String(import.meta.env.VITE_OWNER_CLAIM_SALT || '').trim();
    const envPlain = String(import.meta.env.VITE_OWNER_CLAIM_CODE || '').trim();

    if (envHash) {
      let valid = false;
      if (envHash.includes(':')) {
        const [inlineSalt, expectedHex] = envHash.split(':', 2);
        const digest = await sha256Hex(`${inlineSalt}:${candidate}`);
        valid = constantTimeEqual(digest.toLowerCase(), expectedHex);
      } else if (envSalt) {
        const digest = await sha256Hex(`${envSalt}:${candidate}`);
        valid = constantTimeEqual(digest.toLowerCase(), envHash);
      } else {
        const digest = await sha256Hex(candidate);
        valid = constantTimeEqual(digest.toLowerCase(), envHash);
      }
      return valid
        ? { ok: true, claimCode: candidate }
        : { ok: false, error: 'Invalid Owner Claim Passcode. Owner setup blocked.' };
    }

    if (envPlain) {
      const [hCandidate, hExpected] = await Promise.all([sha256Hex(candidate), sha256Hex(envPlain)]);
      return constantTimeEqual(hCandidate, hExpected)
        ? { ok: true, claimCode: candidate }
        : { ok: false, error: 'Invalid Owner Claim Passcode. Owner setup blocked.' };
    }

    return {
      ok: false,
      notConfigured: true,
      error:
        'Owner Claim Passcode is not configured on this deployment. Restore an existing .lifeos vault file (Path A), or configure OWNER_CLAIM_CODE / VITE_OWNER_CLAIM_HASH in your deployment environment variables.',
    };
  },

  async initializeOwner(params: OwnerInitParams): Promise<OwnerInitResult> {
    if (!params.claimToken && !params.claimCode) {
      throw new Error('Owner Claim authorization is required before initializing an Owner Vault.');
    }
    if (!params.claimToken && params.claimCode) {
      const check = await this.verifyOwnerClaimCode(params.claimCode);
      if (!check.ok) {
        throw new Error(check.error || 'Invalid Owner Claim Passcode.');
      }
    }

    const banStatus = await this.checkCurrentDeviceBan();
    if (banStatus.isBanned) {
      throw new Error(BANNED_DEVICE_ERROR);
    }

    const deviceMeta = detectDeviceProfile();
    const sessionId = createUniqueId('sess');

    // Step 1: Rock-solid browser-safe Web Crypto (PBKDF2 100k SHA-256 + AES-256-GCM + fallback)
    const salt = generateSaltHex(16);
    const { authVerifier, vaultKey } = await deriveAuthAndVaultKeys(params.password, salt);
    const words = generate12WordRecoveryKey();
    const pin = generate6DigitPin();
    const recoveryKeyHash = await sha256Hex(words.trim().toLowerCase());
    const pinHash = await sha256Hex(pin);
    const secA1Hash = await sha256Hex(params.secA1.trim().toLowerCase());
    const secA2Hash = await sha256Hex(params.secA2.trim().toLowerCase());

    let userId = createUniqueId('usr');
    let sessionToken = `local_${generateSaltHex(16)}`;
    let finalFullName = params.fullName.trim();
    let finalUsername = params.username.trim();
    let finalEmail = params.email.trim().toLowerCase();
    let storageQuotaMb = 1024;
    let registeredViaBackend = false;

    // Step 2: Initialize strictly via dedicated /api/auth/init-owner endpoint
    try {
      const res = await fetchWithTimeout('/api/auth/init-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          claimToken: params.claimToken,
          claimCode: params.claimCode,
          fullName: finalFullName,
          username: finalUsername,
          email: finalEmail,
          salt,
          authVerifier,
          recoveryKeyHash,
          pinHash,
          secQ1: params.secQ1.trim(),
          secA1Hash,
          secQ2: params.secQ2.trim(),
          secA2Hash,
          device: {
            ...deviceMeta,
            sessionId,
            trusted: true,
            isPrimary: true,
          },
        }),
        timeoutMs: 8000,
      });

      if (isJsonResponse(res)) {
        const data = (await res.json()) as {
          id?: string;
          token?: string | null;
          fullName?: string;
          username?: string;
          email?: string;
          storageQuotaMb?: number;
          error?: string;
        };

        if (!res.ok || !data.id || !data.token) {
          throw new Error(data.error || 'Could not initialize Owner Vault.');
        }

        registeredViaBackend = true;
        userId = data.id;
        sessionToken = data.token;
        finalFullName = data.fullName || finalFullName;
        finalUsername = data.username || finalUsername;
        finalEmail = (data.email || finalEmail).toLowerCase();
        storageQuotaMb = data.storageQuotaMb || 1024;
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('already exists') ||
          err.message.includes('banned') ||
          err.message.includes('Claim') ||
          err.message.includes('configured'))
      ) {
        throw err;
      }
      // Static domain fallback continues locally
    }

    const createdAt = new Date().toISOString();
    const initialVault = createInitialVault(finalFullName);
    initialVault.security = {
      bannedDevices: initialVault.security?.bannedDevices || [],
      vaultRoleBinding: {
        accountId: userId,
        role: 'owner',
        emailHash: await sha256Hex(finalEmail),
        boundAt: createdAt,
      },
    };
    const encrypted = await encryptVaultJson(initialVault, vaultKey, initialVault.schemaVersion);

    if (registeredViaBackend) {
      await fetchWithTimeout(`/api/vault/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify(encrypted),
        timeoutMs: 8000,
      }).catch(() => {});
    }

    const localRecord: LocalUserCredentialRecord = {
      id: userId,
      fullName: finalFullName,
      username: finalUsername,
      email: finalEmail,
      role: 'owner',
      status: 'approved',
      salt,
      authVerifier,
      recoveryKeyHash,
      pinHash,
      secQ1: params.secQ1.trim(),
      secA1Hash,
      secQ2: params.secQ2.trim(),
      secA2Hash,
      storageQuotaMb,
      createdAt,
    };
    upsertLocalUser(localRecord);
    safeStorageSet(`vault_${userId}`, JSON.stringify(encrypted), { evictCachesOnQuota: true });
    safeStorageSet(OWNER_INIT_STORAGE_KEY, '1');
    safeStorageSet(
      OWNER_PROFILE_STORAGE_KEY,
      JSON.stringify({
        id: userId,
        fullName: finalFullName,
        username: finalUsername,
        email: finalEmail,
        initializedAt: createdAt,
      })
    );

    const ownerUser: UserProfile = {
      id: userId,
      fullName: finalFullName,
      username: finalUsername,
      email: finalEmail,
      role: 'owner',
      status: 'approved',
      storageQuotaMb,
      createdAt,
    };

    // Non-blocking zero-trust cloud sync for new-browser login
    this.syncEncryptedAccountToSupabase(localRecord, encrypted).catch(() => {});

    // Immediately register Device #1 (Primary Owner Device)
    upsertLocalDeviceSession({
      user: ownerUser,
      sessionId,
      status: 'active',
      trusted: true,
      isPrimary: true,
      incrementLoginCount: true,
    });

    return {
      user: ownerUser,
      token: sessionToken,
      vaultKey,
      initialVault,
      words,
      pin,
      secQ1: params.secQ1.trim(),
      secQ2: params.secQ2.trim(),
    };
  },

  async login(
    identifier: string,
    password: string,
    trustedDevice: boolean
  ): Promise<{ user: UserProfile; token: string; vaultKey: CryptoKey; preloadedVault?: VaultData }> {
    // Enforce ban gate FIRST before credential lookup
    const banStatus = await this.checkCurrentDeviceBan();
    if (banStatus.isBanned) {
      throw new Error(BANNED_DEVICE_ERROR);
    }

    const deviceMeta = detectDeviceProfile();
    const sessionId = createUniqueId('sess');
    let usedBackend = false;

    try {
      const initRes = await fetchWithTimeout('/api/auth/login-init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, deviceId: deviceMeta.deviceId }),
        timeoutMs: 7000,
      });

      if (isJsonResponse(initRes)) {
        const initData = (await initRes.json()) as {
          id?: string;
          salt?: string;
          secQ1?: string;
          secQ2?: string;
          error?: string;
          banned?: boolean;
        };

        if (initRes.status === 403 && initData.banned) {
          throw new Error(BANNED_DEVICE_ERROR);
        }

        if (initRes.ok && initData.id && initData.salt) {
          usedBackend = true;
          const { authVerifier, vaultKey } = await deriveAuthAndVaultKeys(password, initData.salt);
          const verifyRes = await fetchWithTimeout('/api/auth/login-verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: initData.id,
              authVerifier,
              device: {
                ...deviceMeta,
                sessionId,
                trusted: trustedDevice,
              },
            }),
            timeoutMs: 7000,
          });

          if (isJsonResponse(verifyRes)) {
            const verifyData = (await verifyRes.json()) as {
              token?: string;
              user?: UserProfile;
              error?: string;
              banned?: boolean;
            };
            if (verifyRes.status === 403 && verifyData.banned) {
              throw new Error(BANNED_DEVICE_ERROR);
            }
            if (!verifyRes.ok || !verifyData.token || !verifyData.user) {
              throw new Error(verifyData.error || 'Unable to unlock vault.');
            }

            const existingLocal = findLocalUser(verifyData.user.email) || findLocalUser(verifyData.user.username);
            upsertLocalUser({
              id: verifyData.user.id,
              fullName: verifyData.user.fullName,
              username: verifyData.user.username,
              email: verifyData.user.email,
              role: verifyData.user.role,
              status: verifyData.user.status,
              salt: initData.salt,
              authVerifier,
              recoveryKeyHash: existingLocal?.recoveryKeyHash || '',
              pinHash: existingLocal?.pinHash || '',
              secQ1: initData.secQ1 || existingLocal?.secQ1 || '',
              secA1Hash: existingLocal?.secA1Hash || '',
              secQ2: initData.secQ2 || existingLocal?.secQ2 || '',
              secA2Hash: existingLocal?.secA2Hash || '',
              storageQuotaMb: verifyData.user.storageQuotaMb,
              createdAt: verifyData.user.createdAt,
            });

            upsertLocalDeviceSession({
              user: verifyData.user,
              sessionId,
              status: 'active',
              trusted: trustedDevice,
              isPrimary: verifyData.user.role === 'owner' && readLocalDevices().length === 0,
              incrementLoginCount: true,
            });

            return { user: verifyData.user, token: verifyData.token, vaultKey };
          }
        } else if (initRes.status !== 404) {
          throw new Error(initData.error || 'Account not found.');
        }
      }
    } catch (err) {
      if (usedBackend || (err instanceof Error && (err.message.includes('banned') || err.message.includes('Incorrect') || err.message.includes('Pending') || err.message.includes('Denied') || err.message.includes('Suspended') || err.message.includes('locked')))) {
        throw err;
      }
      // Static domain or fresh-deploy fallback continues below
    }

    let localUser = findLocalUser(identifier);
    let cloudSyncedAccount = false;
    let cloudEncryptedVault: EncryptedBlob | null = null;

    if (!localUser) {
      const cloudSynced = await this.fetchEncryptedAccountFromSupabase(identifier).catch(() => null);
      if (cloudSynced) {
        localUser = cloudSynced.record;
        cloudSyncedAccount = true;
        cloudEncryptedVault = cloudSynced.encryptedVault;
      }
    }

    if (!localUser) {
      throw new Error('Account not found.');
    }
    if (localUser.lockedUntil && Date.now() < localUser.lockedUntil) {
      const secs = Math.ceil((localUser.lockedUntil - Date.now()) / 1000);
      throw new Error(`Vault temporarily locked. Try again in ${secs}s.`);
    }
    if (localUser.status === 'pending') {
      throw new Error('Account Pending Approval — Waiting for Harun (Admin) to approve your access request.');
    }
    if (localUser.status === 'rejected' || localUser.status === 'suspended') {
      throw new Error(
        localUser.status === 'rejected' ? 'Access Denied by Administrator.' : 'Account Suspended by Administrator.'
      );
    }

    let activeSalt = localUser.salt;
    let vaultKey: CryptoKey;
    let preloadedVault: VaultData | undefined;
    let sessionToken = `local_${generateSaltHex(16)}`;
    let profile: UserProfile = {
      id: localUser.id,
      fullName: localUser.fullName,
      username: localUser.username,
      email: localUser.email,
      role: localUser.role,
      status: localUser.status,
      storageQuotaMb: localUser.storageQuotaMb,
      createdAt: localUser.createdAt,
    };

    if (localUser.needsFirstLocalBind || !activeSalt || !localUser.authVerifier) {
      activeSalt = generateSaltHex(16);
      const derived = await deriveAuthAndVaultKeys(password, activeSalt);
      vaultKey = derived.vaultKey;
      upsertLocalUser({
        ...localUser,
        salt: activeSalt,
        authVerifier: derived.authVerifier,
        failedAttempts: 0,
        lockedUntil: 0,
        needsFirstLocalBind: false,
      });

      const rawVault = safeStorageGet(`vault_${localUser.id}`);
      let parsedBlobForBind: EncryptedBlob | null = null;
      if (rawVault) {
        try {
          parsedBlobForBind = safeJsonParse<EncryptedBlob>(rawVault);
          const dec = await decryptVaultJson<Partial<VaultData>>(parsedBlobForBind, vaultKey);
          preloadedVault = migrateVaultSchema(dec);
        } catch {
          preloadedVault = createInitialVault(localUser.fullName);
        }
      } else {
        preloadedVault = createInitialVault(localUser.fullName);
      }

      const encryptedForBind =
        parsedBlobForBind || (await encryptVaultJson(preloadedVault, vaultKey, preloadedVault.schemaVersion));

      try {
        const restoreRes = await fetchWithTimeout('/api/auth/restore-owner', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: localUser.id,
            fullName: localUser.fullName,
            username: localUser.username,
            email: localUser.email,
            salt: activeSalt,
            authVerifier: derived.authVerifier,
            recoveryKeyHash: localUser.recoveryKeyHash,
            pinHash: localUser.pinHash,
            secQ1: localUser.secQ1,
            secA1Hash: localUser.secA1Hash,
            secQ2: localUser.secQ2,
            secA2Hash: localUser.secA2Hash,
            encryptedVault: encryptedForBind,
          }),
          timeoutMs: 6000,
        });
        if (restoreRes.ok && isJsonResponse(restoreRes)) {
          const rData = (await restoreRes.json()) as { token?: string; user?: UserProfile };
          if (rData.token) sessionToken = rData.token;
          if (rData.user) profile = rData.user;
        }
      } catch {
        // static host fallback
      }
    } else {
      const derived = await deriveAuthAndVaultKeys(password, activeSalt);
      if (!constantTimeEqual(derived.authVerifier, localUser.authVerifier)) {
        const attempts = (localUser.failedAttempts || 0) + 1;
        const penaltySecs = LOCKOUT_SCHEDULE_SECONDS[Math.min(attempts, LOCKOUT_SCHEDULE_SECONDS.length - 1)] || 900;
        const lockedUntil = penaltySecs > 0 ? Date.now() + penaltySecs * 1000 : 0;
        upsertLocalUser({ ...localUser, failedAttempts: attempts, lockedUntil });
        throw new Error(
          penaltySecs > 0
            ? `Incorrect master password. Vault locked for ${penaltySecs}s.`
            : 'Incorrect master password.'
        );
      }
      if ((localUser.failedAttempts || 0) > 0 || (localUser.lockedUntil || 0) > 0) {
        upsertLocalUser({ ...localUser, failedAttempts: 0, lockedUntil: 0 });
      }
      vaultKey = derived.vaultKey;

      // If this login pulled a fresh encrypted account from Cloud Sync, decrypt & commit locally now
      if (cloudSyncedAccount) {
        let encryptedForBackend = cloudEncryptedVault;
        if (cloudEncryptedVault) {
          try {
            const decCloud = await decryptVaultJson<Partial<VaultData>>(cloudEncryptedVault, vaultKey);
            preloadedVault = migrateVaultSchema(decCloud);
          } catch {
            throw new Error('Synced cloud vault could not be decrypted with this Master Password.');
          }
          safeStorageSet(`vault_${localUser.id}`, JSON.stringify(cloudEncryptedVault), { evictCachesOnQuota: true });
        } else {
          preloadedVault = createInitialVault(localUser.fullName);
          encryptedForBackend = await encryptVaultJson(preloadedVault, vaultKey, preloadedVault.schemaVersion);
          safeStorageSet(`vault_${localUser.id}`, JSON.stringify(encryptedForBackend), { evictCachesOnQuota: true });
        }

        upsertLocalUser({ ...localUser, failedAttempts: 0, lockedUntil: 0 });
        if (localUser.role === 'owner') {
          safeStorageSet(OWNER_INIT_STORAGE_KEY, '1');
          safeStorageSet(
            OWNER_PROFILE_STORAGE_KEY,
            JSON.stringify({
              id: localUser.id,
              fullName: localUser.fullName,
              username: localUser.username,
              email: localUser.email,
              initializedAt: localUser.createdAt,
            })
          );

          try {
            const restoreRes = await fetchWithTimeout('/api/auth/restore-owner', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                id: localUser.id,
                fullName: localUser.fullName,
                username: localUser.username,
                email: localUser.email,
                salt: activeSalt,
                authVerifier: derived.authVerifier,
                recoveryKeyHash: localUser.recoveryKeyHash,
                pinHash: localUser.pinHash,
                secQ1: localUser.secQ1,
                secA1Hash: localUser.secA1Hash,
                secQ2: localUser.secQ2,
                secA2Hash: localUser.secA2Hash,
                encryptedVault: encryptedForBackend,
              }),
              timeoutMs: 6000,
            });
            if (restoreRes.ok && isJsonResponse(restoreRes)) {
              const rData = (await restoreRes.json()) as { token?: string; user?: UserProfile };
              if (rData.token) sessionToken = rData.token;
              if (rData.user) profile = rData.user;
            }
          } catch {
            // Static host fallback continues seamlessly with local session
          }
        }
      }
    }

    upsertLocalDeviceSession({
      user: profile,
      sessionId,
      status: 'active',
      trusted: trustedDevice,
      isPrimary: profile.role === 'owner' && readLocalDevices().length === 0,
      incrementLoginCount: true,
    });

    return { user: profile, token: sessionToken, vaultKey, preloadedVault };
  },

  async requestAccount(params: PublicRegisterParams): Promise<{
    id: string;
    fullName: string;
    username: string;
    email: string;
    noteToHarun: string;
    createdAt: string;
    words: string;
    pin: string;
    secQ1: string;
    secQ2: string;
    supabaseSynced: boolean;
    record: LocalUserCredentialRecord;
  }> {
    const banStatus = await this.checkCurrentDeviceBan();
    if (banStatus.isBanned) {
      throw new Error(BANNED_DEVICE_ERROR);
    }

    const deviceMeta = detectDeviceProfile();
    const salt = generateSaltHex(16);
    const { authVerifier, vaultKey } = await deriveAuthAndVaultKeys(params.password, salt);
    const words = generate12WordRecoveryKey();
    const pin = generate6DigitPin();
    const recoveryKeyHash = await sha256Hex(words.trim().toLowerCase());
    const pinHash = await sha256Hex(pin);
    const secA1Hash = await sha256Hex(params.secA1.trim().toLowerCase());
    const secA2Hash = await sha256Hex(params.secA2.trim().toLowerCase());

    let userId = createUniqueId('usr');
    let backendHandled = false;

    try {
      const res = await fetchWithTimeout('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: params.fullName.trim(),
          username: params.username.trim(),
          email: params.email.trim(),
          salt,
          authVerifier,
          recoveryKeyHash,
          pinHash,
          secQ1: params.secQ1.trim(),
          secA1Hash,
          secQ2: params.secQ2.trim(),
          secA2Hash,
          noteToHarun: params.noteToHarun.trim(),
          device: {
            ...deviceMeta,
            sessionId: null,
            trusted: false,
            isPrimary: false,
          },
        }),
        timeoutMs: 8000,
      });

      if (isJsonResponse(res)) {
        backendHandled = true;
        const data = (await res.json()) as { id?: string; error?: string };
        if (!res.ok || !data.id) {
          throw new Error(data.error || 'Registration request failed.');
        }
        userId = data.id;
      }
    } catch (err) {
      if (backendHandled || (err instanceof Error && (err.message.includes('exists') || err.message.includes('banned')))) {
        throw err;
      }
    }

    if (!backendHandled && (findLocalUser(params.email) || findLocalUser(params.username))) {
      throw new Error('An account with this username or email already exists.');
    }

    const createdAt = new Date().toISOString();
    const cleanFullName = params.fullName.trim();
    const cleanUsername = params.username.trim();
    const cleanEmail = params.email.trim().toLowerCase();
    const cleanNote = params.noteToHarun.trim();

    const record: LocalUserCredentialRecord = {
      id: userId,
      fullName: cleanFullName,
      username: cleanUsername,
      email: cleanEmail,
      role: 'member',
      status: 'pending',
      salt,
      authVerifier,
      recoveryKeyHash,
      pinHash,
      secQ1: params.secQ1.trim(),
      secA1Hash,
      secQ2: params.secQ2.trim(),
      secA2Hash,
      storageQuotaMb: 250,
      noteToHarun: cleanNote,
      createdAt,
    };
    upsertLocalUser(record);

    const initial = createInitialVault(cleanFullName);
    initial.security = {
      bannedDevices: initial.security?.bannedDevices || [],
      vaultRoleBinding: {
        accountId: userId,
        role: 'member',
        emailHash: await sha256Hex(cleanEmail),
        boundAt: createdAt,
      },
    };
    const enc = await encryptVaultJson(initial, vaultKey, initial.schemaVersion);
    safeStorageSet(`vault_${userId}`, JSON.stringify(enc), { evictCachesOnQuota: true });

    upsertLocalDeviceSession({
      user: {
        id: userId,
        fullName: cleanFullName,
        username: cleanUsername,
        role: 'member',
      },
      sessionId: null,
      status: 'logged_out',
      trusted: false,
      isPrimary: false,
      incrementLoginCount: false,
    });

    // Optional cross-device sync to Harun's configured Supabase intake table
    let supabaseSynced = false;
    const bridge = getPublicSupabaseBridge();
    if (bridge) {
      try {
        const sbRes = await fetchWithTimeout(`${bridge.supabaseUrl}/rest/v1/harun_access_requests`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: bridge.supabaseAnonKey,
            Authorization: `Bearer ${bridge.supabaseAnonKey}`,
            Prefer: 'resolution=merge-duplicates,return=minimal',
          },
          body: JSON.stringify({
            id: userId,
            full_name: cleanFullName,
            username: cleanUsername,
            email: cleanEmail,
            role: 'member',
            status: 'pending',
            salt,
            auth_verifier: authVerifier,
            recovery_key_hash: recoveryKeyHash,
            pin_hash: pinHash,
            sec_q1: params.secQ1.trim(),
            sec_a1_hash: secA1Hash,
            sec_q2: params.secQ2.trim(),
            sec_a2_hash: secA2Hash,
            note_to_harun: cleanNote,
            storage_quota_mb: 250,
            created_at: createdAt,
          }),
          timeoutMs: 6000,
        });
        if (sbRes.ok) {
          supabaseSynced = true;
        }
      } catch {
        // Offline or Supabase table not provisioned yet; localStorage + .adminsync still preserve request
      }
    }

    return {
      id: userId,
      fullName: cleanFullName,
      username: cleanUsername,
      email: params.email.trim(),
      noteToHarun: cleanNote,
      createdAt,
      words,
      pin,
      secQ1: params.secQ1.trim(),
      secQ2: params.secQ2.trim(),
      supabaseSynced,
      record,
    };
  },

  async checkApprovalStatus(
    identifier: string
  ): Promise<{ found: boolean; status?: string; username?: string; createdAt?: string }> {
    const q = identifier.trim().toLowerCase();
    try {
      const res = await fetchWithTimeout('/api/auth/check-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier }),
        timeoutMs: 7000,
      });
      if (isJsonResponse(res)) {
        return (await res.json()) as { found: boolean; status?: string; username?: string; createdAt?: string };
      }
    } catch {
      // static fallback
    }

    const bridge = getPublicSupabaseBridge();
    if (bridge && q) {
      try {
        const filterField = q.includes('@') ? 'email' : 'username';
        const endpoint = `${bridge.supabaseUrl}/rest/v1/harun_access_requests?${filterField}=eq.${encodeURIComponent(q)}&select=id,username,status,created_at,storage_quota_mb&limit=1`;
        const sbRes = await fetchWithTimeout(endpoint, {
          headers: {
            apikey: bridge.supabaseAnonKey,
            Authorization: `Bearer ${bridge.supabaseAnonKey}`,
          },
          timeoutMs: 6000,
        });
        if (sbRes.ok && isJsonResponse(sbRes)) {
          const rows = (await sbRes.json()) as Array<{
            id?: string;
            username?: string;
            status?: 'approved' | 'pending' | 'rejected' | 'suspended';
            created_at?: string;
            storage_quota_mb?: number;
          }>;
          if (Array.isArray(rows) && rows.length > 0 && rows[0].status) {
            const localMatch = findLocalUser(identifier);
            if (localMatch && localMatch.role !== 'owner') {
              upsertLocalUser({
                ...localMatch,
                status: rows[0].status,
                storageQuotaMb: rows[0].storage_quota_mb || localMatch.storageQuotaMb,
              });
            }
            return {
              found: true,
              status: rows[0].status,
              username: rows[0].username || localMatch?.username,
              createdAt: rows[0].created_at || localMatch?.createdAt,
            };
          }
        }
      } catch {
        // fall through to local status
      }
    }

    const localUser = findLocalUser(identifier);
    return localUser
      ? { found: true, status: localUser.status, username: localUser.username, createdAt: localUser.createdAt }
      : { found: false };
  },

  async lookupRecoveryQuestions(identifier: string): Promise<{ q1: string; q2: string }> {
    try {
      const res = await fetchWithTimeout('/api/auth/login-init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim(), deviceId: getCurrentDeviceId() }),
        timeoutMs: 7000,
      });
      if (isJsonResponse(res)) {
        const data = (await res.json()) as { secQ1?: string; secQ2?: string; error?: string };
        if (res.ok) {
          return {
            q1: data.secQ1 || 'Security Question 1',
            q2: data.secQ2 || 'Security Question 2',
          };
        }
        if (res.status !== 404) {
          throw new Error(data.error || 'No account found matching that email or username.');
        }
      }
    } catch (err) {
      if (err instanceof Error && !err.message.includes('fetch') && !err.message.includes('abort')) {
        throw err;
      }
    }

    let localUser = findLocalUser(identifier);
    if (!localUser) {
      const cloudSynced = await this.fetchEncryptedAccountFromSupabase(identifier).catch(() => null);
      if (cloudSynced) {
        localUser = cloudSynced.record;
        upsertLocalUser(localUser);
        if (cloudSynced.encryptedVault) {
          safeStorageSet(`vault_${localUser.id}`, JSON.stringify(cloudSynced.encryptedVault), { evictCachesOnQuota: true });
        }
      }
    }
    if (!localUser) {
      throw new Error('No account found matching that email or username.');
    }
    return {
      q1: localUser.secQ1 || 'Security Question 1',
      q2: localUser.secQ2 || 'Security Question 2',
    };
  },

  async resetPasswordWithRecovery(params: {
    identifier: string;
    method: 'key' | 'pin';
    words: string;
    pin: string;
    ans1: string;
    ans2: string;
    newPassword: string;
  }): Promise<void> {
    const newSalt = generateSaltHex(16);
    const { authVerifier: newAuthVerifier } = await deriveAuthAndVaultKeys(params.newPassword, newSalt);
    const recoveryKeyHash = params.method === 'key' ? await sha256Hex(params.words.trim().toLowerCase()) : undefined;
    const pinHash = params.method === 'pin' ? await sha256Hex(params.pin.trim()) : undefined;
    const secA1Hash = params.method === 'pin' ? await sha256Hex(params.ans1.trim().toLowerCase()) : undefined;
    const secA2Hash = params.method === 'pin' ? await sha256Hex(params.ans2.trim().toLowerCase()) : undefined;

    let recoveredViaBackend = false;
    try {
      const res = await fetchWithTimeout('/api/auth/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: params.identifier.trim(),
          method: params.method,
          recoveryKeyHash,
          pinHash,
          secA1Hash,
          secA2Hash,
          newSalt,
          newAuthVerifier,
        }),
        timeoutMs: 7000,
      });
      if (isJsonResponse(res)) {
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Recovery credentials did not match.');
        }
        recoveredViaBackend = true;
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('did not match')) {
        throw err;
      }
    }

    const localUser = findLocalUser(params.identifier);
    if (!recoveredViaBackend) {
      if (!localUser) throw new Error('Account not found.');
      if (localUser.lockedUntil && Date.now() < localUser.lockedUntil) {
        const secs = Math.ceil((localUser.lockedUntil - Date.now()) / 1000);
        throw new Error(`Vault locked. Wait ${secs}s.`);
      }
      const okKey = Boolean(
        params.method === 'key' &&
          recoveryKeyHash &&
          localUser.recoveryKeyHash &&
          constantTimeEqual(localUser.recoveryKeyHash, recoveryKeyHash)
      );
      const okPin = Boolean(
        params.method === 'pin' &&
          pinHash &&
          secA1Hash &&
          secA2Hash &&
          localUser.pinHash &&
          localUser.secA1Hash &&
          localUser.secA2Hash &&
          constantTimeEqual(localUser.pinHash, pinHash) &&
          constantTimeEqual(localUser.secA1Hash, secA1Hash) &&
          constantTimeEqual(localUser.secA2Hash, secA2Hash)
      );
      if (!okKey && !okPin) {
        const attempts = (localUser.failedAttempts || 0) + 1;
        const penaltySecs = LOCKOUT_SCHEDULE_SECONDS[Math.min(attempts, LOCKOUT_SCHEDULE_SECONDS.length - 1)] || 900;
        const lockedUntil = penaltySecs > 0 ? Date.now() + penaltySecs * 1000 : 0;
        upsertLocalUser({ ...localUser, failedAttempts: attempts, lockedUntil });
        throw new Error(
          penaltySecs > 0
            ? `Recovery credentials did not match. Locked for ${penaltySecs}s.`
            : 'Recovery credentials did not match.'
        );
      }
    }

    if (localUser) {
      const previousAuthVerifier = localUser.authVerifier;
      const updatedRecord: LocalUserCredentialRecord = {
        ...localUser,
        salt: newSalt,
        authVerifier: newAuthVerifier,
        failedAttempts: 0,
        lockedUntil: 0,
      };
      upsertLocalUser(updatedRecord);
      const rawEnc = safeStorageGet(`vault_${localUser.id}`);
      if (rawEnc) {
        try {
          const parsedEnc = safeJsonParse<EncryptedBlob>(rawEnc);
          this.syncEncryptedAccountToSupabase(updatedRecord, parsedEnc, undefined, previousAuthVerifier).catch(() => {});
        } catch {
          // ignore
        }
      }
    }
  },

  async restoreOwnerVaultWithPassword(
    rawText: string,
    password: string
  ): Promise<{ user: UserProfile; token: string; vaultKey: CryptoKey; vault: VaultData }> {
    const banStatus = await this.checkCurrentDeviceBan();
    if (banStatus.isBanned) {
      throw new Error(BANNED_DEVICE_ERROR);
    }

    const parsed = parseBackupPackage(rawText);
    const activeSalt = parsed.user.salt || generateSaltHex(16);
    const { authVerifier, vaultKey } = await deriveAuthAndVaultKeys(password, activeSalt);

    if (parsed.hasFullCredentials && !constantTimeEqual(authVerifier, parsed.user.authVerifier)) {
      throw new Error('Incorrect Master Password for this .lifeos backup.');
    }

    let restoredVault = createInitialVault(parsed.user.fullName);
    try {
      const raw = await decryptVaultJson<Partial<VaultData>>(parsed.encryptedVault, vaultKey);
      restoredVault = migrateVaultSchema(raw);
    } catch {
      if (!parsed.hasFullCredentials) {
        throw new Error('Incorrect Master Password or corrupted .lifeos backup.');
      }
    }

    if (restoredVault.security?.vaultRoleBinding?.role === 'member') {
      throw new Error('Security Alert: This .lifeos backup belongs to a Member account and cannot be restored as Owner.');
    }

    const finalUserRecord: LocalUserCredentialRecord = {
      ...parsed.user,
      salt: activeSalt,
      authVerifier,
      failedAttempts: 0,
      lockedUntil: 0,
      needsFirstLocalBind: false,
    };

    let finalToken = `local_${generateSaltHex(16)}`;
    let finalUser: UserProfile = {
      id: finalUserRecord.id,
      fullName: finalUserRecord.fullName,
      username: finalUserRecord.username,
      email: finalUserRecord.email,
      role: 'owner',
      status: 'approved',
      storageQuotaMb: 1024,
      createdAt: finalUserRecord.createdAt,
    };

    restoredVault.security = {
      bannedDevices: restoredVault.security?.bannedDevices || [],
      vaultRoleBinding: {
        accountId: finalUser.id,
        role: 'owner',
        emailHash: await sha256Hex(finalUser.email.toLowerCase()),
        boundAt: finalUser.createdAt,
      },
    };
    const boundEncryptedVault = await encryptVaultJson(restoredVault, vaultKey, restoredVault.schemaVersion);

    try {
      const res = await fetchWithTimeout('/api/auth/restore-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: finalUserRecord.id,
          fullName: finalUserRecord.fullName,
          username: finalUserRecord.username,
          email: finalUserRecord.email,
          salt: activeSalt,
          authVerifier,
          recoveryKeyHash: finalUserRecord.recoveryKeyHash,
          pinHash: finalUserRecord.pinHash,
          secQ1: finalUserRecord.secQ1,
          secA1Hash: finalUserRecord.secA1Hash,
          secQ2: finalUserRecord.secQ2,
          secA2Hash: finalUserRecord.secA2Hash,
          encryptedVault: boundEncryptedVault,
        }),
        timeoutMs: 7000,
      });
      if (isJsonResponse(res)) {
        const data = (await res.json()) as { token?: string; user?: UserProfile; error?: string };
        if (!res.ok || !data.token || !data.user) {
          throw new Error(data.error || 'Unable to restore owner vault.');
        }
        finalToken = data.token;
        finalUser = data.user;
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('exists')) {
        throw err;
      }
    }

    commitBackupPackageToLocalStorage({
      user: finalUserRecord,
      encryptedVault: boundEncryptedVault,
      hasFullCredentials: true,
    });

    this.syncEncryptedAccountToSupabase(finalUserRecord, boundEncryptedVault).catch(() => {});

    upsertLocalDeviceSession({
      user: finalUser,
      sessionId: createUniqueId('sess'),
      status: 'active',
      trusted: true,
      isPrimary: true,
      incrementLoginCount: true,
    });

    return { user: finalUser, token: finalToken, vaultKey, vault: restoredVault };
  },

  async factoryReset(
    user: UserProfile | null,
    token: string | null,
    password: string,
    pin: string,
    confirmPhrase: string
  ): Promise<void> {
    if (confirmPhrase.trim() !== 'DELETE MY VAULT') {
      throw new Error('Confirmation phrase mismatch. Type DELETE MY VAULT to confirm.');
    }
    const cleanPin = pin.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      throw new Error('A valid 6-Digit Emergency PIN is required.');
    }
    const pinHash = await sha256Hex(cleanPin);

    const localMatch =
      (user && findLocalUser(user.email)) ||
      (user && findLocalUser(user.username)) ||
      getLocalUsers().find((u) => u.id === user?.id);

    let activeSalt = localMatch?.salt || '';
    let expectedVerifier = localMatch?.authVerifier || '';
    let expectedPinHash = localMatch?.pinHash || '';

    if ((!activeSalt || !expectedVerifier || !expectedPinHash) && token && !token.startsWith('local_')) {
      const credRes = await fetchWithTimeout('/api/auth/export-credentials', {
        headers: { Authorization: `Bearer ${token}` },
        timeoutMs: 6000,
      });
      if (credRes.ok && isJsonResponse(credRes)) {
        const data = (await credRes.json()) as {
          credentials?: { salt?: string; authVerifier?: string; pinHash?: string };
        };
        activeSalt = activeSalt || data.credentials?.salt || '';
        expectedVerifier = expectedVerifier || data.credentials?.authVerifier || '';
        expectedPinHash = expectedPinHash || data.credentials?.pinHash || '';
      }
    }

    if (!activeSalt || !expectedVerifier) {
      throw new Error('Could not locate credential verifier for this session.');
    }

    const { authVerifier } = await deriveAuthAndVaultKeys(password, activeSalt);
    if (!constantTimeEqual(authVerifier, expectedVerifier)) {
      throw new Error('Incorrect master password. Factory reset aborted.');
    }

    if (expectedPinHash && !constantTimeEqual(pinHash, expectedPinHash)) {
      throw new Error('Incorrect 6-Digit Emergency PIN. Factory reset aborted.');
    }

    if (token && !token.startsWith('local_') && user?.role === 'owner') {
      const res = await fetchWithTimeout('/api/auth/factory-reset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ authVerifier, pinHash, confirmPhrase: confirmPhrase.trim() }),
        timeoutMs: 7000,
      });
      if (isJsonResponse(res) && !res.ok) {
        const errData = (await res.json()) as { error?: string };
        throw new Error(errData.error || 'Server verification failed for factory reset.');
      }
    }

    wipeAllLocalAuthAndVaultStorage({ includeDeviceBans: true });
  },

  // ==================== DEVICES MANAGER & LIVE SESSION CONTROL ====================

  syncBannedDevicesFromVault(vaultBanned: BannedDeviceEntry[] = []): void {
    if (!Array.isArray(vaultBanned) || vaultBanned.length === 0) return;
    const local = readLocalBannedDevices();
    const map = new Map<string, BannedDeviceEntry>();
    local.forEach((b) => map.set(b.deviceId, b));
    vaultBanned.forEach((b) => {
      if (b.deviceId && !map.has(b.deviceId)) map.set(b.deviceId, b);
    });
    writeLocalBannedDevices(Array.from(map.values()));
  },

  getBannedDevicesList(): BannedDeviceEntry[] {
    return readLocalBannedDevices();
  },

  ensureCurrentDeviceRegistered(user: UserProfile, trusted = true): DeviceRecord {
    let sessId: string | null = null;
    try {
      sessId = sessionStorage.getItem(ACTIVE_SESSION_ID_STORAGE_KEY);
    } catch {
      // ignore
    }
    if (!sessId) sessId = createUniqueId('sess');
    return upsertLocalDeviceSession({
      user,
      sessionId: sessId,
      status: 'active',
      trusted,
      isPrimary: user.role === 'owner' && readLocalDevices().length === 0,
      incrementLoginCount: false,
    });
  },

  async listDevices(token: string | null): Promise<DeviceRecord[]> {
    const localDevices = readLocalDevices();
    const localBanned = readLocalBannedDevices();

    if (token && !token.startsWith('local_')) {
      try {
        const res = await fetchWithTimeout('/api/devices', {
          headers: { Authorization: `Bearer ${token}` },
          timeoutMs: 6000,
        });
        if (res.ok && isJsonResponse(res)) {
          const data = (await res.json()) as { devices?: DeviceRecord[]; bannedDevices?: BannedDeviceEntry[] };
          if (Array.isArray(data.bannedDevices)) {
            writeLocalBannedDevices(data.bannedDevices);
          }
          if (Array.isArray(data.devices)) {
            writeLocalDevices(data.devices);
            return data.devices;
          }
        }
      } catch {
        // fallback to local list
      }
    }

    return localDevices.map((d) => {
      const ban = localBanned.find((b) => b.deviceId === d.deviceId);
      return ban
        ? { ...d, status: 'banned', activeSessionId: null, bannedAt: ban.bannedAt, banReason: ban.reason }
        : d;
    });
  },

  async getActiveDevicesCount(token: string | null): Promise<number> {
    const devices = await this.listDevices(token);
    return devices.filter((d) => d.status === 'active').length;
  },

  async renameDevice(deviceId: string, deviceName: string, token: string | null): Promise<DeviceRecord[]> {
    const cleanName = deviceName.trim();
    if (!cleanName) return this.listDevices(token);

    const devices = readLocalDevices().map((d) =>
      d.deviceId === deviceId ? { ...d, deviceName: cleanName } : d
    );
    writeLocalDevices(devices);

    if (token && !token.startsWith('local_')) {
      await fetchWithTimeout('/api/devices/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'rename', deviceId, deviceName: cleanName }),
        timeoutMs: 6000,
      }).catch(() => {});
    }
    return this.listDevices(token);
  },

  async setDeviceTrusted(deviceId: string, trusted: boolean, token: string | null): Promise<DeviceRecord[]> {
    const devices = readLocalDevices().map((d) =>
      d.deviceId === deviceId ? { ...d, trusted } : d
    );
    writeLocalDevices(devices);

    if (deviceId === getCurrentDeviceId()) {
      safeStorageSet(TRUSTED_DEVICE_STORAGE_KEY, trusted ? '1' : '0');
    }

    if (token && !token.startsWith('local_')) {
      await fetchWithTimeout('/api/devices/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'trust', deviceId, trusted }),
        timeoutMs: 6000,
      }).catch(() => {});
    }
    return this.listDevices(token);
  },

  async removeDeviceSession(deviceId: string, token: string | null): Promise<DeviceRecord[]> {
    const devices = readLocalDevices().map((d) =>
      d.deviceId === deviceId ? { ...d, status: 'logged_out' as const, activeSessionId: null } : d
    );
    writeLocalDevices(devices);

    if (deviceId === getCurrentDeviceId()) {
      try {
        sessionStorage.removeItem(ACTIVE_SESSION_ID_STORAGE_KEY);
      } catch {
        // ignore
      }
    }

    if (token && !token.startsWith('local_')) {
      await fetchWithTimeout('/api/devices/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'remove_session', deviceId }),
        timeoutMs: 6000,
      }).catch(() => {});
    }
    return this.listDevices(token);
  },

  async banDevice(deviceId: string, reason: string, token: string | null): Promise<{
    devices: DeviceRecord[];
    bannedDevices: BannedDeviceEntry[];
  }> {
    const now = new Date().toISOString();
    const finalReason = reason.trim() || BANNED_DEVICE_ERROR;
    const devices = readLocalDevices().map((d) =>
      d.deviceId === deviceId
        ? { ...d, status: 'banned' as const, activeSessionId: null, bannedAt: now, banReason: finalReason }
        : d
    );
    writeLocalDevices(devices);

    const target = devices.find((d) => d.deviceId === deviceId);
    const banned = readLocalBannedDevices().filter((b) => b.deviceId !== deviceId);
    banned.push({
      deviceId,
      deviceName: target?.deviceName,
      bannedAt: now,
      reason: finalReason,
    });
    writeLocalBannedDevices(banned);

    if (token && !token.startsWith('local_')) {
      await fetchWithTimeout('/api/devices/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'ban', deviceId, reason: finalReason }),
        timeoutMs: 6000,
      }).catch(() => {});
    }

    const updated = await this.listDevices(token);
    return { devices: updated, bannedDevices: readLocalBannedDevices() };
  },

  async unbanDevice(deviceId: string, token: string | null): Promise<{
    devices: DeviceRecord[];
    bannedDevices: BannedDeviceEntry[];
  }> {
    const banned = readLocalBannedDevices().filter((b) => b.deviceId !== deviceId);
    writeLocalBannedDevices(banned);

    const devices = readLocalDevices().map((d) =>
      d.deviceId === deviceId
        ? { ...d, status: 'logged_out' as const, bannedAt: undefined, banReason: undefined }
        : d
    );
    writeLocalDevices(devices);

    if (token && !token.startsWith('local_')) {
      await fetchWithTimeout('/api/devices/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'unban', deviceId }),
        timeoutMs: 6000,
      }).catch(() => {});
    }

    const updated = await this.listDevices(token);
    return { devices: updated, bannedDevices: readLocalBannedDevices() };
  },

  async logoutAllOtherDevices(token: string | null): Promise<DeviceRecord[]> {
    const currentId = getCurrentDeviceId();
    const devices = readLocalDevices().map((d) =>
      d.deviceId !== currentId && d.status !== 'banned'
        ? { ...d, status: 'logged_out' as const, activeSessionId: null }
        : d
    );
    writeLocalDevices(devices);

    if (token && !token.startsWith('local_')) {
      await fetchWithTimeout('/api/devices/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'logout_all_others', deviceId: currentId }),
        timeoutMs: 6000,
      }).catch(() => {});
    }
    return this.listDevices(token);
  },

  async lockCurrentDevice(token: string | null): Promise<void> {
    const currentId = getCurrentDeviceId();
    const devices = readLocalDevices().map((d) =>
      d.deviceId === currentId && d.status !== 'banned'
        ? { ...d, status: 'logged_out' as const, activeSessionId: null, lastActiveAt: new Date().toISOString() }
        : d
    );
    writeLocalDevices(devices);

    try {
      sessionStorage.removeItem(ACTIVE_SESSION_ID_STORAGE_KEY);
    } catch {
      // ignore
    }

    if (token && !token.startsWith('local_')) {
      await fetchWithTimeout('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ deviceId: currentId }),
        timeoutMs: 4000,
      }).catch(() => {});
    }
  },

  async validateCurrentSession(token: string | null): Promise<{ valid: boolean; reason?: string }> {
    const currentId = getCurrentDeviceId();
    const localBan = getLocalBannedDevice(currentId);
    if (localBan) {
      return { valid: false, reason: BANNED_DEVICE_ERROR };
    }

    const localDev = readLocalDevices().find((d) => d.deviceId === currentId);
    let currentSessionId: string | null = null;
    try {
      currentSessionId = sessionStorage.getItem(ACTIVE_SESSION_ID_STORAGE_KEY);
    } catch {
      // ignore
    }

    if (localDev) {
      if (localDev.status === 'banned') {
        return { valid: false, reason: BANNED_DEVICE_ERROR };
      }
      if (localDev.status === 'logged_out' || !localDev.activeSessionId) {
        return { valid: false, reason: 'This device session was remotely logged out by the Administrator.' };
      }
    }

    if (token && !token.startsWith('local_')) {
      try {
        const res = await fetchWithTimeout(`/api/auth/session-check?deviceId=${encodeURIComponent(currentId)}`, {
          headers: { Authorization: `Bearer ${token}` },
          timeoutMs: 4000,
        });
        if (isJsonResponse(res)) {
          const data = (await res.json()) as { valid?: boolean; banned?: boolean; reason?: string };
          if (res.status === 401 || res.status === 403 || data.valid === false) {
            return {
              valid: false,
              reason: data.banned
                ? BANNED_DEVICE_ERROR
                : data.reason || 'Session ended remotely. Please log in again.',
            };
          }
        }
      } catch {
        // network hiccup shouldn't force-lock offline
      }
    }

    return { valid: true };
  },

  // ==================== CROSS-DEVICE REQUEST SYNC (.adminsync & SUPABASE) ====================

  buildAdminSyncPayload(records: Array<Partial<LocalUserCredentialRecord> & { noteToHarun?: string }>): string {
    const safeUsers = records
      .filter((u) => u.role !== 'owner' && u.username && u.email)
      .map((u) => ({
        id: u.id || createUniqueId('usr'),
        fullName: u.fullName || u.username || 'Member',
        username: u.username,
        email: String(u.email).toLowerCase(),
        role: 'member' as const,
        status: (u.status || 'pending') as 'approved' | 'pending' | 'rejected' | 'suspended',
        salt: u.salt || '',
        authVerifier: u.authVerifier || '',
        recoveryKeyHash: u.recoveryKeyHash || '',
        pinHash: u.pinHash || '',
        secQ1: u.secQ1 || 'What city were you born in?',
        secA1Hash: u.secA1Hash || '',
        secQ2: u.secQ2 || 'What is your childhood nickname?',
        secA2Hash: u.secA2Hash || '',
        noteToHarun: u.noteToHarun || '',
        storageQuotaMb: u.storageQuotaMb || 250,
        createdAt: u.createdAt || new Date().toISOString(),
      }));

    return JSON.stringify(
      {
        format: 'harun-adminsync-v1',
        exportedAt: new Date().toISOString(),
        users: safeUsers,
      },
      null,
      2
    );
  },

  async importAdminSyncText(
    rawText: string,
    token: string | null
  ): Promise<{ mergedCount: number; message: string }> {
    const parsed = safeJsonParse<{
      users?: Array<Record<string, unknown>>;
      request?: Record<string, unknown>;
    }>(rawText);
    const list = Array.isArray(parsed.users)
      ? parsed.users
      : parsed.request
      ? [parsed.request]
      : [];

    if (list.length === 0) {
      throw new Error('No member account requests found inside this .adminsync file.');
    }

    const normalized: LocalUserCredentialRecord[] = [];
    for (const raw of list) {
      const username = String(raw.username || '').trim();
      const email = String(raw.email || '').trim().toLowerCase();
      if (!username || !email) continue;
      if (String(raw.role || '') === 'owner') continue;

      const existing = findLocalUser(email) || findLocalUser(username);
      const statusRaw = String(raw.status || 'pending');
      const safeStatus: LocalUserCredentialRecord['status'] =
        statusRaw === 'approved' || statusRaw === 'rejected' || statusRaw === 'suspended'
          ? statusRaw
          : 'pending';

      const record: LocalUserCredentialRecord = {
        id: existing?.id || (SAFE_USER_ID_RE.test(String(raw.id || '')) ? String(raw.id) : createUniqueId('usr')),
        fullName: String(raw.fullName || raw.full_name || existing?.fullName || username).trim(),
        username,
        email,
        role: 'member',
        status: existing ? existing.status : safeStatus,
        salt: String(raw.salt || existing?.salt || ''),
        authVerifier: String(raw.authVerifier || raw.auth_verifier || existing?.authVerifier || ''),
        recoveryKeyHash: String(raw.recoveryKeyHash || raw.recovery_key_hash || existing?.recoveryKeyHash || ''),
        pinHash: String(raw.pinHash || raw.pin_hash || existing?.pinHash || ''),
        secQ1: String(raw.secQ1 || raw.sec_q1 || existing?.secQ1 || 'What city were you born in?'),
        secA1Hash: String(raw.secA1Hash || raw.sec_a1_hash || existing?.secA1Hash || ''),
        secQ2: String(raw.secQ2 || raw.sec_q2 || existing?.secQ2 || 'What is your childhood nickname?'),
        secA2Hash: String(raw.secA2Hash || raw.sec_a2_hash || existing?.secA2Hash || ''),
        noteToHarun: String(raw.noteToHarun || raw.note_to_harun || existing?.noteToHarun || ''),
        storageQuotaMb: Number(raw.storageQuotaMb || raw.storage_quota_mb || existing?.storageQuotaMb || 250),
        createdAt: String(raw.createdAt || raw.created_at || existing?.createdAt || new Date().toISOString()),
      };
      upsertLocalUser(record);
      normalized.push(record);
    }

    let backendMerged = 0;
    if (token && !token.startsWith('local_') && normalized.length > 0) {
      try {
        const res = await fetchWithTimeout('/api/admin/import-sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ users: normalized }),
          timeoutMs: 7000,
        });
        if (res.ok && isJsonResponse(res)) {
          const data = (await res.json()) as { mergedCount?: number };
          backendMerged = data.mergedCount || 0;
        }
      } catch {
        // Static / offline mode still retains normalized records locally
      }
    }

    const total = Math.max(normalized.length, backendMerged);
    return {
      mergedCount: total,
      message: `Synced ${total} member request(s) into Admin Queue.`,
    };
  },

  async syncSupabaseAccessRequests(
    supabaseUrl: string,
    supabaseAnonKey: string,
    token: string | null
  ): Promise<{ syncedCount: number; message: string }> {
    const cleanUrl = (supabaseUrl || '').trim().replace(/\/+$/, '');
    const cleanKey = (supabaseAnonKey || '').trim();
    if (!isValidSupabaseUrl(cleanUrl) || !cleanKey) {
      throw new Error('Configure a valid HTTPS Supabase URL and Anon Key first.');
    }

    const res = await fetchWithTimeout(
      `${cleanUrl}/rest/v1/harun_access_requests?select=*&order=created_at.desc&limit=100`,
      {
        headers: {
          apikey: cleanKey,
          Authorization: `Bearer ${cleanKey}`,
        },
        timeoutMs: 8000,
      }
    );

    if (!res.ok) {
      throw new Error(
        res.status === 404
          ? 'Supabase table "harun_access_requests" not created yet. Create it to enable cloud pending-request sync, or use .adminsync export/import.'
          : `Supabase returned HTTP ${res.status} while checking access requests.`
      );
    }

    const rows = (await res.json()) as Array<Record<string, unknown>>;
    if (!Array.isArray(rows) || rows.length === 0) {
      return { syncedCount: 0, message: 'Supabase connected — 0 remote requests found.' };
    }

    const normalizedPayload = JSON.stringify({ users: rows });
    const merged = await this.importAdminSyncText(normalizedPayload, token);
    return {
      syncedCount: merged.mergedCount,
      message: `Synced ${merged.mergedCount} request(s) from Supabase.`,
    };
  },

  async pushSupabaseRequestDecision(
    targetUserId: string,
    status: 'approved' | 'pending' | 'rejected' | 'suspended',
    storageQuotaMb: number,
    supabaseUrl: string,
    supabaseAnonKey: string
  ): Promise<void> {
    const cleanUrl = (supabaseUrl || '').trim().replace(/\/+$/, '');
    const cleanKey = (supabaseAnonKey || '').trim();
    if (!isValidSupabaseUrl(cleanUrl) || !cleanKey || !targetUserId) return;

    await fetchWithTimeout(
      `${cleanUrl}/rest/v1/harun_access_requests?id=eq.${encodeURIComponent(targetUserId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          apikey: cleanKey,
          Authorization: `Bearer ${cleanKey}`,
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({ status, storage_quota_mb: storageQuotaMb }),
        timeoutMs: 6000,
      }
    ).catch(() => {});
  },

  async pullSupabaseOwnerBackup(supabaseUrl: string, supabaseAnonKey: string): Promise<string> {
    const cleanUrl = (supabaseUrl || '').trim().replace(/\/+$/, '');
    const cleanKey = (supabaseAnonKey || '').trim();
    if (!isValidSupabaseUrl(cleanUrl) || !cleanKey) {
      throw new Error('Enter a valid HTTPS Supabase Project URL and Anon Key.');
    }

    const res = await fetchWithTimeout(
      `${cleanUrl}/rest/v1/harun_vault_backups?select=payload,updated_at&order=updated_at.desc&limit=1`,
      {
        headers: {
          apikey: cleanKey,
          Authorization: `Bearer ${cleanKey}`,
        },
        timeoutMs: 9000,
      }
    );
    if (!res.ok) {
      throw new Error(
        res.status === 404
          ? 'No "harun_vault_backups" snapshot found in this Supabase project yet. Upload your .lifeos backup file instead.'
          : `Supabase backup fetch returned HTTP ${res.status}.`
      );
    }
    const rows = (await res.json()) as Array<{ payload?: unknown }>;
    if (!Array.isArray(rows) || rows.length === 0 || !rows[0].payload) {
      throw new Error('No encrypted vault backup snapshot stored in Supabase yet.');
    }
    return typeof rows[0].payload === 'string' ? rows[0].payload : JSON.stringify(rows[0].payload);
  },

  async syncEncryptedAccountToSupabase(
    record: LocalUserCredentialRecord,
    encryptedVault: EncryptedBlob,
    customBridge?: { supabaseUrl: string; supabaseAnonKey: string },
    previousAuthVerifier?: string
  ): Promise<boolean> {
    const bridge = customBridge || getPublicSupabaseBridge();
    if (bridge) {
      const cleanUrl = (bridge.supabaseUrl || '').trim().replace(/\/+$/, '');
      const cleanKey = (bridge.supabaseAnonKey || '').trim();
      if (isValidSupabaseUrl(cleanUrl) && cleanKey) {
        try {
          const [emailHash, usernameHash] = await Promise.all([
            sha256Hex(record.email.trim().toLowerCase()),
            sha256Hex(record.username.trim().toLowerCase()),
          ]);
          const resp = await fetchWithTimeout(`${cleanUrl}/rest/v1/harun_vault_sync?on_conflict=id`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: cleanKey,
              Authorization: `Bearer ${cleanKey}`,
              Prefer: 'resolution=merge-duplicates,return=minimal',
            },
            body: JSON.stringify({
              id: record.id,
              email_hash: emailHash,
              username_hash: usernameHash,
              full_name: record.fullName,
              username: record.username,
              email: record.email.toLowerCase(),
              role: record.role,
              status: record.status,
              salt: record.salt,
              auth_verifier: record.authVerifier,
              recovery_key_hash: record.recoveryKeyHash,
              pin_hash: record.pinHash,
              sec_q1: record.secQ1,
              sec_a1_hash: record.secA1Hash,
              sec_q2: record.secQ2,
              sec_a2_hash: record.secA2Hash,
              storage_quota_mb: record.storageQuotaMb || 1024,
              created_at: record.createdAt,
              encrypted_vault: encryptedVault,
              updated_at: new Date().toISOString(),
            }),
            timeoutMs: 8000,
          });
          if (resp.ok) return true;
        } catch {
          // Fall through to /api/auth-sync backend
        }
      }
    }

    try {
      const apiResp = await fetchWithTimeout('/api/auth-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert',
          record,
          encryptedVault,
          previousAuthVerifier,
        }),
        timeoutMs: 8000,
      });
      return apiResp.ok;
    } catch {
      return false;
    }
  },

  async syncVaultBlobByUserId(userId: string, encryptedVault: EncryptedBlob): Promise<boolean> {
    if (!userId) return false;
    const localMatch = getLocalUsers().find((u) => u.id === userId);
    if (!localMatch) return false;
    return this.syncEncryptedAccountToSupabase(localMatch, encryptedVault);
  },

  async fetchEncryptedAccountFromSupabase(
    identifier: string,
    customBridge?: { supabaseUrl: string; supabaseAnonKey: string }
  ): Promise<{ record: LocalUserCredentialRecord; encryptedVault: EncryptedBlob | null } | null> {
    const cleanId = identifier.trim().toLowerCase();
    if (!cleanId) return null;

    let idHash = '';
    try {
      idHash = await sha256Hex(cleanId);
    } catch {
      return null;
    }

    const bridge = customBridge || getPublicSupabaseBridge();
    if (bridge) {
      const cleanUrl = (bridge.supabaseUrl || '').trim().replace(/\/+$/, '');
      const cleanKey = (bridge.supabaseAnonKey || '').trim();
      if (isValidSupabaseUrl(cleanUrl) && cleanKey) {
        try {
          const queryUrl = `${cleanUrl}/rest/v1/harun_vault_sync?or=(email_hash.eq.${encodeURIComponent(
            idHash
          )},username_hash.eq.${encodeURIComponent(idHash)})&limit=1`;
          const res = await fetchWithTimeout(queryUrl, {
            headers: {
              apikey: cleanKey,
              Authorization: `Bearer ${cleanKey}`,
            },
            timeoutMs: 8000,
          });

          if (res.ok && isJsonResponse(res)) {
            const rows = (await res.json()) as Array<Record<string, unknown>>;
            if (Array.isArray(rows) && rows.length > 0) {
              const row = rows[0];
              const id = String(row.id || '');
              const salt = String(row.salt || '');
              const authVerifier = String(row.auth_verifier || '');
              if (id && salt && authVerifier) {
                const record: LocalUserCredentialRecord = {
                  id,
                  fullName: String(row.full_name || 'Harun'),
                  username: String(row.username || 'harun'),
                  email: String(row.email || cleanId).toLowerCase(),
                  role: row.role === 'member' ? 'member' : 'owner',
                  status:
                    row.status === 'pending' || row.status === 'rejected' || row.status === 'suspended'
                      ? row.status
                      : 'approved',
                  salt,
                  authVerifier,
                  recoveryKeyHash: String(row.recovery_key_hash || ''),
                  pinHash: String(row.pin_hash || ''),
                  secQ1: String(row.sec_q1 || 'Security Question 1'),
                  secA1Hash: String(row.sec_a1_hash || ''),
                  secQ2: String(row.sec_q2 || 'Security Question 2'),
                  secA2Hash: String(row.sec_a2_hash || ''),
                  storageQuotaMb: Number(row.storage_quota_mb || 1024),
                  createdAt: String(row.created_at || new Date().toISOString()),
                };

                let encryptedVault: EncryptedBlob | null = null;
                if (row.encrypted_vault) {
                  encryptedVault =
                    typeof row.encrypted_vault === 'string'
                      ? safeJsonParse<EncryptedBlob>(row.encrypted_vault)
                      : (row.encrypted_vault as EncryptedBlob);
                }

                return { record, encryptedVault };
              }
            }
          }
        } catch {
          // Fall through to /api/auth-sync silent backend lookup
        }
      }
    }

    try {
      const apiRes = await fetchWithTimeout(`/api/auth-sync?hash=${encodeURIComponent(idHash)}`, {
        timeoutMs: 8000,
      });
      if (!apiRes.ok || !isJsonResponse(apiRes)) return null;
      const data = (await apiRes.json()) as {
        ok?: boolean;
        found?: boolean;
        record?: LocalUserCredentialRecord;
        encryptedVault?: EncryptedBlob | null;
      };
      if (!data.ok || !data.found || !data.record) return null;
      if (!data.record.id || !data.record.salt || !data.record.authVerifier) return null;
      return {
        record: data.record,
        encryptedVault: data.encryptedVault ?? null,
      };
    } catch {
      return null;
    }
  },
};
