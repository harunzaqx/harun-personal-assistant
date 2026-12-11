import { EncryptedBlob } from './crypto';
import { safeStorageGet, safeStorageRemove, safeStorageSet } from './safeWeb';

export const OWNER_INIT_STORAGE_KEY = 'harun_owner_initialized';
export const OWNER_PROFILE_STORAGE_KEY = 'harun_owner_profile';
export const TRUSTED_DEVICE_STORAGE_KEY = 'harun_trusted_device';
export const LOCAL_USERS_STORAGE_KEY = 'harun_local_users';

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
  createdAt: string;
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
  // Flexible alternate backup keys
  user?: Partial<LocalUserCredentialRecord> & {
    pbkdf2Hash?: string;
  };
  vault?: EncryptedBlob;
}

export function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.toLowerCase().includes('application/json');
}

export function createLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `usr_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function getLocalUsers(): LocalUserCredentialRecord[] {
  const raw = safeStorageGet(LOCAL_USERS_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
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

export function importBackupPackageToLocalStorage(rawText: string): {
  user: LocalUserCredentialRecord;
  encryptedVault: EncryptedBlob;
  hasFullCredentials: boolean;
} {
  const pkg = JSON.parse(rawText) as LifeOsBackupPackage;
  const encVault = pkg.encryptedVault || pkg.vault;
  const prof = pkg.ownerProfile || pkg.user;
  const creds = pkg.credentials || pkg.user;

  if (!encVault || !encVault.iv || !encVault.ciphertext || !prof) {
    throw new Error('Unrecognized .lifeos / .json vault backup format.');
  }

  const fullName = (creds?.fullName || prof.fullName || 'Owner').trim();
  const username = (creds?.username || prof.username || 'owner').trim();
  const email = (creds?.email || prof.email || '').trim().toLowerCase();
  const id = (creds?.id || prof.id || createLocalId()).trim();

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

  // Replace or upsert owner record cleanly in localStorage
  const others = getLocalUsers().filter((u) => u.role !== 'owner' && u.id !== record.id);
  saveLocalUsers([record, ...others]);

  safeStorageSet(`vault_${record.id}`, JSON.stringify(encVault));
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

  return {
    user: record,
    encryptedVault: encVault,
    hasFullCredentials,
  };
}

export function wipeAllLocalAuthAndVaultStorage(): void {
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

  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.clear();
    }
  } catch {
    // ignore sessionStorage restriction
  }
}
