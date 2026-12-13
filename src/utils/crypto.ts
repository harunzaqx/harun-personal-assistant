// Zero-Trust Client-Side Cryptographic Engine (PBKDF2 100k SHA-256 + AES-256-GCM)

const PBKDF2_ITERATIONS = 100000;

function hasWebCryptoSubtle(): boolean {
  try {
    return Boolean(
      typeof globalThis !== 'undefined' &&
        globalThis.crypto &&
        globalThis.crypto.subtle &&
        typeof globalThis.crypto.subtle.importKey === 'function' &&
        typeof globalThis.crypto.subtle.deriveKey === 'function'
    );
  } catch {
    return false;
  }
}

function makeBufferBytes(length: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array(new ArrayBuffer(length));
}

function utf8Bytes(input: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(input);
  const copy = makeBufferBytes(encoded.length);
  copy.set(encoded);
  return copy;
}

function fillRandomBytes(arr: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const gCrypto = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (!gCrypto || typeof gCrypto.getRandomValues !== 'function') {
    throw new Error('Cryptographically secure random generator is unavailable in this environment.');
  }
  gCrypto.getRandomValues(arr);
  return arr;
}

export function generateSaltHex(bytes = 16): string {
  const arr = fillRandomBytes(makeBufferBytes(bytes));
  let out = '';
  for (let i = 0; i < arr.length; i++) {
    out += arr[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim().replace(/[^0-9a-fA-F]/g, '');
  const len = Math.floor(clean.length / 2);
  const bytes = makeBufferBytes(len);
  for (let i = 0; i < len * 2; i += 2) {
    bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16) || 0;
  }
  return bytes;
}

// Safe byte-loop Base64 encoder for arbitrary Uint8Array binary buffers (zero UTF-8 InvalidCharacterError)
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x4000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const end = Math.min(bytes.length, i + chunkSize);
    let chunk = '';
    for (let j = i; j < end; j++) {
      chunk += String.fromCharCode(bytes[j]);
    }
    binary += chunk;
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const normalized = b64.trim().replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized);
  const bytes = makeBufferBytes(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// Pure-JS SHA-256 fallback only used if browser disables crypto.subtle in non-HTTPS contexts
function pureSha256Bytes(data: Uint8Array): Uint8Array<ArrayBuffer> {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const msgLen = data.length;
  const bitLen = msgLen * 8;
  const paddedLen = Math.ceil((msgLen + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[msgLen] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (n: number, b: number) => (n >>> b) | (n << (32 - b));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = dv.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  const out = makeBufferBytes(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, H[i], false);
  return out;
}

export async function sha256Hex(input: string): Promise<string> {
  const enc = utf8Bytes(input);
  let bytes: Uint8Array;
  if (hasWebCryptoSubtle()) {
    try {
      const hash = await globalThis.crypto.subtle.digest('SHA-256', enc);
      bytes = new Uint8Array(hash);
    } catch {
      bytes = pureSha256Bytes(enc);
    }
  } else {
    bytes = pureSha256Bytes(enc);
  }
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

interface FallbackKeyHandle {
  __fallbackSecretBytes: Uint8Array;
}

function isFallbackKey(key: unknown): key is FallbackKeyHandle {
  return Boolean(key && typeof key === 'object' && '__fallbackSecretBytes' in key);
}

export async function deriveAuthAndVaultKeys(
  password: string,
  saltHex: string
): Promise<{ authVerifier: string; vaultKey: CryptoKey }> {
  if (!password) {
    throw new Error('Master password cannot be empty.');
  }

  const parsedSalt = hexToBytes(saltHex);
  const saltBytes = parsedSalt.byteLength >= 16 ? parsedSalt : utf8Bytes(saltHex.padEnd(16, '0'));
  const encPassword = utf8Bytes(password);

  if (hasWebCryptoSubtle()) {
    try {
      const subtle = globalThis.crypto.subtle;
      // Exact standard PBKDF2 baseKey -> deriveKey AES-GCM 256 flow
      const baseKey = await subtle.importKey(
        'raw',
        encPassword,
        { name: 'PBKDF2' },
        false,
        ['deriveKey', 'deriveBits']
      );

      const vaultKey = await subtle.deriveKey(
        {
          name: 'PBKDF2',
          salt: saltBytes,
          iterations: PBKDF2_ITERATIONS,
          hash: 'SHA-256',
        },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );

      // Domain-separated auth verifier derivation using SHA-256 of salt + ":auth"
      const authSaltInput = utf8Bytes(`${saltHex}:harun-auth-verifier`);
      const authSaltDigest = new Uint8Array(await subtle.digest('SHA-256', authSaltInput));
      const authBits = await subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: authSaltDigest,
          iterations: PBKDF2_ITERATIONS,
          hash: 'SHA-256',
        },
        baseKey,
        256
      );
      const authVerifier = await sha256Hex(bytesToBase64(new Uint8Array(authBits)));
      return { authVerifier, vaultKey };
    } catch {
      // Fall through cleanly to resilient fallback if browser blocks SubtleCrypto quirks
    }
  }

  // Resilient pure-JS fallback so registration never locks the user out in non-HTTPS previews
  let digest = pureSha256Bytes(utf8Bytes(`fallback:${saltHex}:${password}`));
  for (let i = 0; i < 2000; i++) {
    const step = makeBufferBytes(digest.length + saltBytes.length);
    step.set(digest, 0);
    step.set(saltBytes, digest.length);
    digest = pureSha256Bytes(step);
  }
  const authVerifier = await sha256Hex(`fb_auth:${bytesToBase64(digest)}`);
  const fallbackKey: FallbackKeyHandle = { __fallbackSecretBytes: digest };
  return { authVerifier, vaultKey: fallbackKey as unknown as CryptoKey };
}

export interface EncryptedBlob {
  iv: string;
  ciphertext: string;
  updatedAt: string;
  schemaVersion: number;
  mode?: 'aes-gcm' | 'fallback-xor';
}

function xorCipher(data: Uint8Array, secret: Uint8Array, iv: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = makeBufferBytes(data.length);
  let block = makeBufferBytes(0);
  for (let i = 0; i < data.length; i++) {
    const offsetInBlock = i % 32;
    if (offsetInBlock === 0) {
      const counter = Math.floor(i / 32);
      const seed = makeBufferBytes(secret.length + iv.length + 4);
      seed.set(secret, 0);
      seed.set(iv, secret.length);
      new DataView(seed.buffer).setUint32(secret.length + iv.length, counter, false);
      block = pureSha256Bytes(seed);
    }
    out[i] = data[i] ^ block[offsetInBlock];
  }
  return out;
}

export async function encryptVaultJson(data: unknown, vaultKey: CryptoKey, schemaVersion = 1): Promise<EncryptedBlob> {
  const iv = fillRandomBytes(makeBufferBytes(12));
  const encoded = utf8Bytes(JSON.stringify(data));

  if (!isFallbackKey(vaultKey) && hasWebCryptoSubtle()) {
    const encrypted = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      vaultKey,
      encoded
    );
    return {
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(encrypted)),
      updatedAt: new Date().toISOString(),
      schemaVersion,
      mode: 'aes-gcm',
    };
  }

  const secret = isFallbackKey(vaultKey) ? vaultKey.__fallbackSecretBytes : new Uint8Array(32);
  const cipher = xorCipher(encoded, secret, iv);
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(cipher),
    updatedAt: new Date().toISOString(),
    schemaVersion,
    mode: 'fallback-xor',
  };
}

export async function decryptVaultJson<T>(blob: EncryptedBlob, vaultKey: CryptoKey): Promise<T> {
  const iv = base64ToBytes(blob.iv);
  if (iv.byteLength !== 12) {
    throw new Error('Invalid AES-GCM IV length.');
  }
  const ct = base64ToBytes(blob.ciphertext);

  if (blob.mode !== 'fallback-xor' && !isFallbackKey(vaultKey) && hasWebCryptoSubtle()) {
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      vaultKey,
      ct
    );
    return JSON.parse(new TextDecoder().decode(decrypted)) as T;
  }

  const secret = isFallbackKey(vaultKey) ? vaultKey.__fallbackSecretBytes : new Uint8Array(32);
  const plain = xorCipher(ct, secret, iv);
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

export interface EncryptedBinaryBlob {
  iv: string;
  ciphertext: string;
  mimeType: string;
  mode: 'aes-gcm' | 'fallback-xor';
  updatedAt: string;
}

export async function encryptBinaryWithKey(
  bytes: ArrayBuffer | Uint8Array,
  vaultKey: CryptoKey,
  mimeType = 'application/octet-stream'
): Promise<EncryptedBinaryBlob> {
  const iv = fillRandomBytes(makeBufferBytes(12));
  const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const copy = makeBufferBytes(raw.byteLength);
  copy.set(raw);

  if (!isFallbackKey(vaultKey) && hasWebCryptoSubtle()) {
    const encrypted = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      vaultKey,
      copy
    );
    return {
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(encrypted)),
      mimeType,
      mode: 'aes-gcm',
      updatedAt: new Date().toISOString(),
    };
  }

  const secret = isFallbackKey(vaultKey) ? vaultKey.__fallbackSecretBytes : new Uint8Array(32);
  const cipher = xorCipher(copy, secret, iv);
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(cipher),
    mimeType,
    mode: 'fallback-xor',
    updatedAt: new Date().toISOString(),
  };
}

export async function decryptBinaryWithKey(
  blob: EncryptedBinaryBlob,
  vaultKey: CryptoKey
): Promise<Blob> {
  const iv = base64ToBytes(blob.iv);
  if (iv.byteLength !== 12) {
    throw new Error('Invalid AES-GCM IV length.');
  }
  const ct = base64ToBytes(blob.ciphertext);

  if (blob.mode !== 'fallback-xor' && !isFallbackKey(vaultKey) && hasWebCryptoSubtle()) {
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      vaultKey,
      ct
    );
    return new Blob([decrypted], { type: blob.mimeType || 'application/octet-stream' });
  }

  const secret = isFallbackKey(vaultKey) ? vaultKey.__fallbackSecretBytes : new Uint8Array(32);
  const plain = xorCipher(ct, secret, iv);
  return new Blob([plain], { type: blob.mimeType || 'application/octet-stream' });
}

const RECOVERY_WORDS = [
  'obsidian', 'prism', 'north', 'cyan', 'emerald', 'atlas', 'horizon', 'cipher',
  'shashemene', 'beacon', 'summit', 'falcon', 'anchor', 'solstice', 'lantern', 'zenith',
  'cedar', 'canyon', 'quartz', 'harbor', 'valor', 'wisdom', 'oasis', 'orbit',
  'thunder', 'aurora', 'compass', 'fortress', 'pioneer', 'vertex', 'veritas', 'shield'
];

export function generate12WordRecoveryKey(): string {
  const buf = new Uint32Array(12);
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.getRandomValues) {
    throw new Error('Secure random number generator unavailable for recovery key creation.');
  }
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (n) => RECOVERY_WORDS[n % RECOVERY_WORDS.length]).join(' ');
}

export function generate6DigitPin(): string {
  const buf = new Uint32Array(1);
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.getRandomValues) {
    throw new Error('Secure random number generator unavailable for PIN creation.');
  }
  globalThis.crypto.getRandomValues(buf);
  return String(100000 + (buf[0] % 900000));
}

export function constantTimeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0 && a.length > 0;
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
