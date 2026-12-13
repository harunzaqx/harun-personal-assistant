import { FinanceState, VaultData } from '../types/vault';
import { fetchWithTimeout } from './safeWeb';
import { sanitizeMediaUrl } from './sanitize';

export const CLOUDINARY_FREE_GB = 25;
export const SUPABASE_FREE_GB = 1;
export const DEFAULT_CLOUDINARY_FOLDER = 'harun_personal_assistant';

const CLOUDINARY_CLOUD_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;
// 1x1 transparent PNG (68 bytes) used for live unsigned-preset verification without console 4xx errors
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

export interface ResolvedCloudConnectors {
  cloudName: string;
  uploadPreset: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  customStreamProxyUrl: string;
  cloudinaryConfigured: boolean;
  supabaseConfigured: boolean;
}

export interface CloudinaryUploadResult {
  ok: boolean;
  secureUrl: string;
  bytes: number;
  publicId: string;
  resourceType: string;
  error?: string;
}

export interface CloudConnectorTestResult {
  ok: boolean;
  cloudinaryOk: boolean;
  supabaseOk: boolean;
  cloudinaryMessage: string;
  supabaseMessage: string;
  badgeText: string;
}

export interface DynamicCloudStorageMetrics {
  vaultBytes: number;
  cloudMediaBytes: number;
  audioLocalBytes: number;
  usedBytes: number;
  usedMb: number;
  usedGb: number;
  cloudinaryQuotaMb: number;
  supabaseQuotaMb: number;
  extraQuotaMb: number;
  totalQuotaMb: number;
  totalQuotaGb: number;
  remainingMb: number;
  remainingGb: number;
  usedPercent: number;
  cloudinaryConfigured: boolean;
  supabaseConfigured: boolean;
  capacityLabel: string;
}

export function isValidSupabaseUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return Boolean(parsed.hostname);
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function resolveCloudConnectorConfig(
  connectors?: Partial<FinanceState['cloudConnectors']> | null
): ResolvedCloudConnectors {
  const cloudName = (connectors?.cloudinaryCloudName || '').trim();
  const explicitPreset = (connectors?.cloudinaryUploadPreset || '').trim();
  const uploadPreset = explicitPreset || (cloudName === 'v42alfbj' ? 'harun_vault' : '');
  const envSupabaseUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const envSupabaseAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const supabaseUrl = (connectors?.supabaseUrl || '').trim().replace(/\/+$/, '') || envSupabaseUrl;
  const supabaseAnonKey = (connectors?.supabaseAnonKey || '').trim() || envSupabaseAnonKey;
  const customStreamProxyUrl = (connectors?.customStreamProxyUrl || '').trim();

  return {
    cloudName,
    uploadPreset,
    supabaseUrl,
    supabaseAnonKey,
    customStreamProxyUrl,
    cloudinaryConfigured: Boolean(CLOUDINARY_CLOUD_NAME_RE.test(cloudName) && uploadPreset),
    supabaseConfigured: Boolean(isValidSupabaseUrl(supabaseUrl) && supabaseAnonKey.length >= 16),
  };
}

export const PUBLIC_SUPABASE_BRIDGE_KEY = 'harun_supabase_public_bridge';

export function savePublicSupabaseBridge(supabaseUrl: string, supabaseAnonKey: string): void {
  const cleanUrl = (supabaseUrl || '').trim().replace(/\/+$/, '');
  const cleanKey = (supabaseAnonKey || '').trim();
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (isValidSupabaseUrl(cleanUrl) && cleanKey.length >= 16) {
      window.localStorage.setItem(
        PUBLIC_SUPABASE_BRIDGE_KEY,
        JSON.stringify({ supabaseUrl: cleanUrl, supabaseAnonKey: cleanKey })
      );
    } else if (!cleanUrl && !cleanKey) {
      window.localStorage.removeItem(PUBLIC_SUPABASE_BRIDGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getPublicSupabaseBridge(): { supabaseUrl: string; supabaseAnonKey: string } | null {
  const envUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const envKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (isValidSupabaseUrl(envUrl) && envKey.length >= 16) {
    return { supabaseUrl: envUrl, supabaseAnonKey: envKey };
  }
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(PUBLIC_SUPABASE_BRIDGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { supabaseUrl?: string; supabaseAnonKey?: string };
    const cleanUrl = String(parsed.supabaseUrl || '').trim().replace(/\/+$/, '');
    const cleanKey = String(parsed.supabaseAnonKey || '').trim();
    if (isValidSupabaseUrl(cleanUrl) && cleanKey.length >= 16) {
      return { supabaseUrl: cleanUrl, supabaseAnonKey: cleanKey };
    }
  } catch {
    // ignore invalid JSON
  }
  return null;
}

export function canAutoCloudUpload(vault: VaultData | null | undefined): boolean {
  if (!vault) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (vault.settings?.performanceMode === 'low-data') return false;
  const resolved = resolveCloudConnectorConfig(vault.finance?.cloudConnectors);
  return resolved.cloudinaryConfigured;
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const match = /^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/i.exec((dataUrl || '').trim());
    if (!match) return null;
    const mime = match[1] || 'image/jpeg';
    const binary = atob(match[2]);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

function createTinyPngBlob(): Blob {
  const binary = atob(TINY_PNG_BASE64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'image/png' });
}

export async function uploadToCloudinary(
  file: Blob | File,
  folder: string = DEFAULT_CLOUDINARY_FOLDER,
  config: {
    cloudName: string;
    uploadPreset: string;
    fileName?: string;
    timeoutMs?: number;
  }
): Promise<CloudinaryUploadResult> {
  const cloudName = (config.cloudName || '').trim();
  const uploadPreset = (config.uploadPreset || '').trim();

  if (!CLOUDINARY_CLOUD_NAME_RE.test(cloudName)) {
    return {
      ok: false,
      secureUrl: '',
      bytes: 0,
      publicId: '',
      resourceType: '',
      error: 'Invalid Cloudinary Cloud Name.',
    };
  }
  if (!uploadPreset) {
    return {
      ok: false,
      secureUrl: '',
      bytes: 0,
      publicId: '',
      resourceType: '',
      error: 'Cloudinary Unsigned Upload Preset is required.',
    };
  }

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/auto/upload`;
  const fileName =
    file instanceof File && file.name ? file.name : config.fileName || 'harun_media_upload';

  const formData = new FormData();
  formData.append('file', file, fileName);
  formData.append('upload_preset', uploadPreset);
  formData.append('folder', (folder || DEFAULT_CLOUDINARY_FOLDER).trim());

  try {
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      body: formData,
      timeoutMs: config.timeoutMs ?? 90_000,
    });

    const data = (await res.json().catch(() => ({}))) as {
      secure_url?: string;
      url?: string;
      bytes?: number;
      public_id?: string;
      resource_type?: string;
      error?: { message?: string };
    };

    if (!res.ok) {
      return {
        ok: false,
        secureUrl: '',
        bytes: 0,
        publicId: '',
        resourceType: '',
        error: data?.error?.message || `Cloudinary upload failed (HTTP ${res.status}).`,
      };
    }

    const safeUrl = sanitizeMediaUrl(data.secure_url || data.url || '');
    if (!safeUrl || !safeUrl.startsWith('https://')) {
      return {
        ok: false,
        secureUrl: '',
        bytes: 0,
        publicId: '',
        resourceType: '',
        error: 'Cloudinary did not return a valid HTTPS secure_url.',
      };
    }

    return {
      ok: true,
      secureUrl: safeUrl,
      bytes: Number.isFinite(Number(data.bytes)) ? Number(data.bytes) : file.size || 0,
      publicId: String(data.public_id || ''),
      resourceType: String(data.resource_type || ''),
    };
  } catch (err) {
    return {
      ok: false,
      secureUrl: '',
      bytes: 0,
      publicId: '',
      resourceType: '',
      error:
        err instanceof Error && err.name === 'AbortError'
          ? 'Cloudinary upload timed out. Saved locally offline.'
          : 'Network error reaching Cloudinary. Saved locally offline.',
    };
  }
}

export async function testCloudConnectors(
  connectors?: Partial<FinanceState['cloudConnectors']> | null
): Promise<CloudConnectorTestResult> {
  const resolved = resolveCloudConnectorConfig(connectors);

  let cloudinaryOk = false;
  let cloudinaryMessage = 'Not configured';
  let supabaseOk = false;
  let supabaseMessage = 'Not configured';

  if (resolved.cloudinaryConfigured) {
    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(resolved.cloudName)}/image/upload`;
    const formData = new FormData();
    formData.append('file', createTinyPngBlob(), 'harun_connector_check.png');
    formData.append('upload_preset', resolved.uploadPreset);
    formData.append('folder', DEFAULT_CLOUDINARY_FOLDER);

    try {
      const res = await fetchWithTimeout(endpoint, {
        method: 'POST',
        body: formData,
        timeoutMs: 12_000,
      });
      const data = (await res.json().catch(() => ({}))) as {
        secure_url?: string;
        error?: { message?: string };
      };
      if (res.ok && data.secure_url) {
        cloudinaryOk = true;
        cloudinaryMessage = `Verified (${resolved.cloudName} · preset "${resolved.uploadPreset}")`;
      } else {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        cloudinaryMessage = msg.toLowerCase().includes('preset')
          ? `${msg} — ensure "${resolved.uploadPreset}" is created & set to Unsigned in Cloudinary.`
          : msg;
      }
    } catch {
      cloudinaryMessage = 'Network unreachable or timed out.';
    }
  } else if (resolved.cloudName || resolved.uploadPreset) {
    cloudinaryMessage = 'Enter both valid Cloudinary Cloud Name and Unsigned Upload Preset.';
  }

  if (resolved.supabaseConfigured) {
    try {
      const res = await fetchWithTimeout(`${resolved.supabaseUrl}/rest/v1/`, {
        method: 'GET',
        headers: {
          apikey: resolved.supabaseAnonKey,
          Authorization: `Bearer ${resolved.supabaseAnonKey}`,
        },
        timeoutMs: 9000,
      });
      if (res.ok) {
        supabaseOk = true;
        supabaseMessage = 'Supabase REST & Anon Key verified (1 GB Ready)';
      } else {
        supabaseMessage = `Supabase returned HTTP ${res.status} — check Project URL & Anon Key.`;
      }
    } catch {
      supabaseMessage = 'Could not reach Supabase REST endpoint.';
    }
  } else if (resolved.supabaseUrl || resolved.supabaseAnonKey) {
    supabaseMessage = 'Enter valid HTTPS Supabase Project URL and Anon Public Key.';
  }

  let badgeText = 'Saved Locally • Configure Cloudinary / Supabase to enable Cloud Sync';
  if (cloudinaryOk && supabaseOk) {
    badgeText = 'Connected • 25 GB Cloudinary + 1 GB Supabase Ready';
  } else if (cloudinaryOk && !resolved.supabaseUrl && !resolved.supabaseAnonKey) {
    badgeText = 'Connected • 25 GB Cloudinary Ready (Add Supabase for +1 GB)';
  } else if (cloudinaryOk) {
    badgeText = 'Cloudinary Connected (25 GB) • Supabase check needs attention';
  } else if (supabaseOk && !resolved.cloudName) {
    badgeText = 'Connected • 1 GB Supabase Ready (Add Cloudinary for +25 GB)';
  } else if (supabaseOk) {
    badgeText = 'Supabase Connected (1 GB) • Cloudinary check needs attention';
  } else if (resolved.cloudinaryConfigured || resolved.supabaseConfigured) {
    badgeText = 'Connection check failed — verify credentials & preset settings';
  }

  return {
    ok: cloudinaryOk || supabaseOk,
    cloudinaryOk,
    supabaseOk,
    cloudinaryMessage,
    supabaseMessage,
    badgeText,
  };
}

export function computeDynamicStorageMetrics(
  vault: VaultData,
  baseUserQuotaMb = 1024,
  offlineAudioBytes = 0
): DynamicCloudStorageMetrics {
  const resolved = resolveCloudConnectorConfig(vault.finance?.cloudConnectors);
  const vaultBytes = new Blob([JSON.stringify(vault)]).size;

  const momentCloudBytes = (vault.mirror?.moments || []).reduce(
    (sum, m) => sum + (Number(m.cloudBytes) || 0),
    0
  );
  const wallpaperCloudBytes = Number(vault.settings?.customWallpaperBytes) || 0;

  const audioMetas = vault.entertainment?.offlineAudioTracks || [];
  let audioCloudBytes = 0;
  let audioMetaSumBytes = 0;
  for (const t of audioMetas) {
    if (Number(t.cloudBytes) > 0) {
      audioCloudBytes += Number(t.cloudBytes) || 0;
    }
    audioMetaSumBytes += Number(t.cloudBytes) || Number(t.sizeBytes) || 0;
  }

  const totalAudioBytes = Math.max(offlineAudioBytes, audioMetaSumBytes);
  const cloudMediaBytes = momentCloudBytes + wallpaperCloudBytes + audioCloudBytes;
  const usedBytes = vaultBytes + totalAudioBytes + momentCloudBytes + wallpaperCloudBytes;
  const usedMb = Math.max(0.2, Math.round((usedBytes / (1024 * 1024)) * 100) / 100);
  const usedGb = Math.round((usedMb / 1024) * 1000) / 1000;

  const cloudinaryQuotaMb = resolved.cloudinaryConfigured ? CLOUDINARY_FREE_GB * 1024 : 0;
  const supabaseQuotaMb = resolved.supabaseConfigured ? SUPABASE_FREE_GB * 1024 : 0;
  const localFallbackQuotaMb = !resolved.supabaseConfigured ? baseUserQuotaMb || 1024 : 0;
  const extraQuotaMb = (vault.finance?.autoExtendCloud?.extraGbPurchased || 0) * 1024;

  const totalQuotaMb = cloudinaryQuotaMb + supabaseQuotaMb + localFallbackQuotaMb + extraQuotaMb;
  const totalQuotaGb = Math.round((totalQuotaMb / 1024) * 100) / 100;
  const remainingMb = Math.max(0, Math.round((totalQuotaMb - usedMb) * 100) / 100);
  const remainingGb = Math.round((remainingMb / 1024) * 100) / 100;
  const usedPercent = Math.min(100, Math.round((usedMb / Math.max(1, totalQuotaMb)) * 1000) / 10);

  const parts: string[] = [];
  if (resolved.cloudinaryConfigured) parts.push('25 GB Cloudinary');
  if (resolved.supabaseConfigured) parts.push('1 GB Supabase');
  else if (!resolved.supabaseConfigured) parts.push('1 GB Local Vault');
  if (extraQuotaMb > 0) parts.push(`+${Math.round(extraQuotaMb / 1024)} GB Extended`);

  return {
    vaultBytes,
    cloudMediaBytes,
    audioLocalBytes: totalAudioBytes,
    usedBytes,
    usedMb,
    usedGb,
    cloudinaryQuotaMb,
    supabaseQuotaMb,
    extraQuotaMb,
    totalQuotaMb,
    totalQuotaGb,
    remainingMb,
    remainingGb,
    usedPercent,
    cloudinaryConfigured: resolved.cloudinaryConfigured,
    supabaseConfigured: resolved.supabaseConfigured,
    capacityLabel: parts.join(' + '),
  };
}
