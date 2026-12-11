// Zero-Trust Client-Side Cryptographic Engine (PBKDF2 250k + AES-256-GCM)

const PBKDF2_ITERATIONS = 250000;

function ensureSubtleCrypto(): SubtleCrypto {
  const gCrypto = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (!gCrypto || !gCrypto.subtle) {
    throw new Error('Web Crypto API (HTTPS / Secure Context) is unavailable in this browser.');
  }
  return gCrypto.subtle;
}

export function generateSaltHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/[^0-9a-fA-F]/g, '');
  const len = Math.floor(clean.length / 2);
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len * 2; i += 2) {
    bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16) || 0;
  }
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const chunkSize = 0x2000; // 8KB per chunk — completely avoids call-stack limits on mobile Safari/Chrome
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const end = Math.min(bytes.length, i + chunkSize);
    let chunkStr = '';
    for (let j = i; j < end; j++) {
      chunkStr += String.fromCharCode(bytes[j]);
    }
    parts.push(chunkStr);
  }
  return btoa(parts.join(''));
}

export function base64ToBytes(b64: string): Uint8Array {
  const normalized = b64.trim().replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function sha256Hex(input: string): Promise<string> {
  const subtle = ensureSubtleCrypto();
  const enc = new TextEncoder().encode(input);
  const hash = await subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function deriveAuthAndVaultKeys(
  password: string,
  saltHex: string
): Promise<{ authVerifier: string; vaultKey: CryptoKey }> {
  const subtle = ensureSubtleCrypto();
  const passwordBytes = new TextEncoder().encode(password);
  const keyMaterial = await subtle.importKey(
    'raw',
    passwordBytes,
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const saltBytes = new Uint8Array(hexToBytes(saltHex));

  // Derive 512 bits: first 256 bits -> server auth verifier hash, second 256 bits -> AES-GCM key
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    512
  );

  const fullBytes = new Uint8Array(bits);
  const authBytes = fullBytes.slice(0, 32);
  const aesBytes = fullBytes.slice(32, 64);

  const authVerifier = await sha256Hex(bytesToBase64(authBytes));
  const vaultKey = await subtle.importKey(
    'raw',
    aesBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  return { authVerifier, vaultKey };
}

export interface EncryptedBlob {
  iv: string;
  ciphertext: string;
  updatedAt: string;
  schemaVersion: number;
}

export async function encryptVaultJson(data: unknown, vaultKey: CryptoKey, schemaVersion = 1): Promise<EncryptedBlob> {
  const subtle = ensureSubtleCrypto();
  const iv = new Uint8Array(12); // fresh 96-bit IV on every save
  crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const encrypted = await subtle.encrypt({ name: 'AES-GCM', iv }, vaultKey, encoded);
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    updatedAt: new Date().toISOString(),
    schemaVersion,
  };
}

export async function decryptVaultJson<T>(blob: EncryptedBlob, vaultKey: CryptoKey): Promise<T> {
  const subtle = ensureSubtleCrypto();
  const iv = new Uint8Array(base64ToBytes(blob.iv));
  const ct = new Uint8Array(base64ToBytes(blob.ciphertext));
  const decrypted = await subtle.decrypt(
    { name: 'AES-GCM', iv },
    vaultKey,
    ct
  );
  return JSON.parse(new TextDecoder().decode(decrypted)) as T;
}

const RECOVERY_WORDS = [
  'obsidian', 'prism', 'north', 'cyan', 'emerald', 'atlas', 'horizon', 'cipher',
  'shashemene', 'beacon', 'summit', 'falcon', 'anchor', 'solstice', 'lantern', 'zenith',
  'cedar', 'canyon', 'quartz', 'harbor', 'valor', 'wisdom', 'oasis', 'orbit',
  'thunder', 'aurora', 'compass', 'fortress', 'pioneer', 'vertex', 'veritas', 'shield'
];

export function generate12WordRecoveryKey(): string {
  const buf = new Uint32Array(12);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => RECOVERY_WORDS[n % RECOVERY_WORDS.length]).join(' ');
}

export function generate6DigitPin(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(100000 + (buf[0] % 900000));
}

export function evaluatePasswordStrength(pw: string): {
  score: number;
  label: string;
  valid: boolean;
  checks: { len: boolean; upper: boolean; lower: boolean; num: boolean; sym: boolean };
} {
  const checks = {
    len: pw.length >= 10,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    num: /[0-9]/.test(pw),
    sym: /[^A-Za-z0-9]/.test(pw),
  };
  const score = Object.values(checks).filter(Boolean).length;
  const labels = ['Too Weak', 'Weak', 'Fair', 'Good', 'Strong', 'Fortress'];
  return {
    score,
    label: labels[score],
    valid: score === 5,
    checks,
  };
}

export function escapeHTML(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
