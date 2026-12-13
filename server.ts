import express, { NextFunction, Request, Response } from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import tls from 'tls';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const VAULTS_DIR = path.resolve(DATA_DIR, 'vaults');
const REGISTRY_PATH = path.join(DATA_DIR, 'registry.json');

fs.mkdirSync(VAULTS_DIR, { recursive: true });

app.set('trust proxy', 1);
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=(self)');
  next();
});

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const SAFE_USERNAME_RE = /^[a-zA-Z0-9_.-]{3,28}$/;
const SAFE_MEDIA_PARAM_RE = /^[a-zA-Z0-9._-]{1,128}$/;
const LOCKOUT_SCHEDULE = [0, 0, 0, 30, 60, 300, 900];

function resolveSafeVaultPath(userId: string): string | null {
  if (!SAFE_ID_RE.test(userId)) return null;
  const resolved = path.resolve(VAULTS_DIR, `${userId}.json`);
  if (!resolved.startsWith(VAULTS_DIR + path.sep)) return null;
  return resolved;
}

function safeTimingEqual(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const ipRateBuckets = new Map<string, number[]>();
function rateLimitAuth(maxRequests = 25, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (ipRateBuckets.get(ip) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({ error: 'Too many authentication requests. Please wait a minute and try again.' });
      return;
    }
    recent.push(now);
    ipRateBuckets.set(ip, recent);
    if (ipRateBuckets.size > 5000) {
      for (const [k, v] of ipRateBuckets.entries()) {
        if (v.every((ts) => now - ts >= windowMs)) ipRateBuckets.delete(k);
      }
    }
    next();
  };
}

interface UserRecord {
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
  noteToHarun: string;
  storageQuotaMb: number;
  failedAttempts: number;
  lockedUntil: number;
  createdAt: string;
  approvedAt?: string;
}

interface DeviceRecord {
  deviceId: string;
  deviceName: string;
  osBrowser: string;
  platformType: 'mobile' | 'tablet' | 'desktop';
  userId: string;
  username: string;
  userFullName: string;
  role: 'owner' | 'member';
  firstSeenAt: string;
  lastActiveAt: string;
  loginCount: number;
  status: 'active' | 'logged_out' | 'banned';
  trusted: boolean;
  isPrimary?: boolean;
  activeSessionId: string | null;
  bannedAt?: string;
  banReason?: string;
}

interface BannedDeviceEntry {
  deviceId: string;
  deviceName?: string;
  bannedAt: string;
  reason: string;
}

interface Registry {
  users: UserRecord[];
  devices: DeviceRecord[];
  bannedDevices: BannedDeviceEntry[];
}

const BANNED_DEVICE_MESSAGE = 'Access Blocked: This device has been banned by the Administrator';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripDangerousKeys<T>(val: T): T {
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map((item) => stripDangerousKeys(item)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(val as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    clean[key] = stripDangerousKeys((val as Record<string, unknown>)[key]);
  }
  return clean as T;
}

function readRegistry(): Registry {
  try {
    if (!fs.existsSync(REGISTRY_PATH)) {
      return { users: [], devices: [], bannedDevices: [] };
    }
    const raw = fs.readFileSync(REGISTRY_PATH, 'utf8');
    const parsed = stripDangerousKeys(JSON.parse(raw) as Partial<Registry>);
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      devices: Array.isArray(parsed.devices) ? parsed.devices : [],
      bannedDevices: Array.isArray(parsed.bannedDevices) ? parsed.bannedDevices : [],
    };
  } catch {
    return { users: [], devices: [], bannedDevices: [] };
  }
}

function writeRegistry(reg: Registry): void {
  fs.writeFileSync(REGISTRY_PATH, JSON.stringify(reg, null, 2), 'utf8');
}

function isDeviceBannedInRegistry(reg: Registry, deviceId?: string): BannedDeviceEntry | undefined {
  if (!deviceId) return undefined;
  return reg.bannedDevices.find((b) => b.deviceId === deviceId);
}

function recordRegistryDevice(
  reg: Registry,
  user: UserRecord,
  deviceInput: Partial<DeviceRecord> & { sessionId?: string | null },
  status: 'active' | 'logged_out' | 'banned',
  incrementLoginCount: boolean
): void {
  if (!deviceInput?.deviceId) return;
  const now = new Date().toISOString();
  const idx = reg.devices.findIndex((d) => d.deviceId === deviceInput.deviceId);
  const existing = idx >= 0 ? reg.devices[idx] : null;
  const ban = isDeviceBannedInRegistry(reg, deviceInput.deviceId);
  const resolvedStatus = ban ? 'banned' : status;

  const entry: DeviceRecord = {
    deviceId: deviceInput.deviceId,
    deviceName:
      existing?.deviceName ||
      deviceInput.deviceName ||
      (deviceInput.isPrimary ? `${deviceInput.osBrowser || 'Primary Device'} (Primary)` : 'Authorized Device'),
    osBrowser: deviceInput.osBrowser || existing?.osBrowser || 'Web Browser',
    platformType: deviceInput.platformType || existing?.platformType || 'desktop',
    userId: user.id,
    username: user.username,
    userFullName: user.fullName,
    role: user.role,
    firstSeenAt: existing?.firstSeenAt || now,
    lastActiveAt: now,
    loginCount: (existing?.loginCount || 0) + (incrementLoginCount ? 1 : 0),
    status: resolvedStatus,
    trusted: existing?.trusted ?? Boolean(deviceInput.trusted),
    isPrimary: existing?.isPrimary ?? Boolean(deviceInput.isPrimary),
    activeSessionId: resolvedStatus === 'active' ? deviceInput.sessionId || crypto.randomUUID() : null,
    bannedAt: ban?.bannedAt || existing?.bannedAt,
    banReason: ban?.reason || existing?.banReason,
  };

  if (idx >= 0) {
    reg.devices[idx] = entry;
  } else {
    reg.devices.unshift(entry);
  }
}

// Active session tokens (HMAC-like random token map in memory bound to optional deviceId)
const sessionTokens = new Map<
  string,
  { userId: string; role: 'owner' | 'member'; deviceId?: string; sessionId?: string; expiresAt: number }
>();

function issueToken(userId: string, role: 'owner' | 'member', deviceId?: string, sessionId?: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessionTokens.set(token, {
    userId,
    role,
    deviceId,
    sessionId,
    expiresAt: Date.now() + 1000 * 60 * 60 * 12,
  });
  return token;
}

function revokeTokensForDevice(deviceId: string): void {
  for (const [tok, entry] of sessionTokens.entries()) {
    if (entry.deviceId === deviceId) {
      sessionTokens.delete(tok);
    }
  }
}

function revokeAllOtherDeviceTokens(keepDeviceId: string): void {
  for (const [tok, entry] of sessionTokens.entries()) {
    if (entry.deviceId && entry.deviceId !== keepDeviceId) {
      sessionTokens.delete(tok);
    }
  }
}

function verifyToken(req: Request): { userId: string; role: 'owner' | 'member'; deviceId?: string } | null {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return null;
  const token = auth.slice(7);
  const entry = sessionTokens.get(token);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    sessionTokens.delete(token);
    return null;
  }
  if (entry.deviceId) {
    const reg = readRegistry();
    if (isDeviceBannedInRegistry(reg, entry.deviceId)) {
      sessionTokens.delete(token);
      return null;
    }
    const dev = reg.devices.find((d) => d.deviceId === entry.deviceId);
    if (dev && (dev.status === 'logged_out' || dev.status === 'banned' || !dev.activeSessionId)) {
      sessionTokens.delete(token);
      return null;
    }
  }
  return { userId: entry.userId, role: entry.role, deviceId: entry.deviceId };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.replace(/^\[|\]$/g, '').toLowerCase();
  if (!ip) return true;

  if (ip.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(ip.slice(7));
  }

  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
    return false;
  }

  return true;
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (u.username || u.password) return false;
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.internal') ||
      host.endsWith('.local') ||
      host.endsWith('.localhost')
    ) {
      return false;
    }
    if (net.isIP(host) > 0 && isPrivateOrReservedIp(host)) {
      return false;
    }
    if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function isSafeExternalUrlAsync(rawUrl: string): Promise<boolean> {
  if (!isSafeExternalUrl(rawUrl)) return false;
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (net.isIP(host) > 0) {
      return !isPrivateOrReservedIp(host);
    }
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) return false;
    return records.every((rec) => !isPrivateOrReservedIp(rec.address));
  } catch {
    return false;
  }
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 4500): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSafeExternal(
  rawUrl: string,
  init: RequestInit = {},
  ms = 8000,
  maxRedirects = 3
): Promise<globalThis.Response> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!(await isSafeExternalUrlAsync(currentUrl))) {
      throw new Error('Blocked unsafe external target.');
    }
    const resp = await fetchWithTimeout(currentUrl, { ...init, redirect: 'manual' }, ms);
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) return resp;
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }
    return resp;
  }
  throw new Error('Too many redirects.');
}

// Audius node cache
let cachedAudiusNodes: string[] = [];
let audiusNodesFetchedAt = 0;

async function getAudiusNodes(): Promise<string[]> {
  if (cachedAudiusNodes.length > 0 && Date.now() - audiusNodesFetchedAt < 1000 * 60 * 10) {
    return cachedAudiusNodes;
  }
  try {
    const res = await fetchWithTimeout('https://api.audius.co', {}, 3500);
    if (res.ok) {
      const json = (await res.json()) as { data?: string[] };
      if (Array.isArray(json.data) && json.data.length > 0) {
        cachedAudiusNodes = json.data.slice(0, 6);
        audiusNodesFetchedAt = Date.now();
        return cachedAudiusNodes;
      }
    }
  } catch {
    // Fallback nodes
  }
  return [
    'https://discoveryprovider.audius.co',
    'https://discoveryprovider2.audius.co',
    'https://discoveryprovider3.audius.co',
  ];
}

app.use(express.json({ limit: '15mb' }));
app.use((req: Request, _res: Response, next: NextFunction) => {
  if (req.body && typeof req.body === 'object') {
    req.body = stripDangerousKeys(req.body);
  }
  next();
});

// ================== AUTH & ADMIN ROUTES ==================

app.get('/api/auth/device-status', (req: Request, res: Response) => {
  const deviceId = String(req.query.deviceId || '').trim();
  const reg = readRegistry();
  const ban = isDeviceBannedInRegistry(reg, deviceId);
  res.json({
    isBanned: Boolean(ban),
    reason: ban ? ban.reason || BANNED_DEVICE_MESSAGE : '',
  });
});

app.get('/api/auth/bootstrap', (req: Request, res: Response) => {
  const deviceId = String(req.query.deviceId || '').trim();
  const reg = readRegistry();
  const owner = reg.users.find((u) => u.role === 'owner');
  const pendingCount = reg.users.filter((u) => u.status === 'pending').length;
  const ban = isDeviceBannedInRegistry(reg, deviceId);
  const activeDevicesCount = reg.devices.filter((d) => d.status === 'active').length;
  res.json({
    hasOwner: Boolean(owner),
    pendingCount,
    totalUsers: reg.users.length,
    isBanned: Boolean(ban),
    banReason: ban ? ban.reason || BANNED_DEVICE_MESSAGE : '',
    activeDevicesCount,
  });
});

// Owner claim single-use verification tokens (server-only, short-lived)
const ownerClaimTokens = new Map<string, { expiresAt: number }>();

function verifyServerOwnerClaimCode(rawCode: string): { configured: boolean; valid: boolean } {
  const candidate = (rawCode || '').trim();
  const envPlain = (process.env.OWNER_CLAIM_CODE || '').trim();
  const envHash = (process.env.OWNER_CLAIM_HASH || '').trim().toLowerCase();

  if (!envPlain && !envHash) {
    return { configured: false, valid: false };
  }
  if (!candidate) {
    return { configured: true, valid: false };
  }
  if (envPlain && safeTimingEqual(candidate, envPlain)) {
    return { configured: true, valid: true };
  }
  if (envHash) {
    if (envHash.includes(':')) {
      const [salt, expectedHex] = envHash.split(':', 2);
      const digest = crypto.createHash('sha256').update(`${salt}:${candidate}`, 'utf8').digest('hex');
      return { configured: true, valid: safeTimingEqual(digest, expectedHex) };
    }
    const digest = crypto.createHash('sha256').update(candidate, 'utf8').digest('hex');
    return { configured: true, valid: safeTimingEqual(digest, envHash) };
  }
  return { configured: true, valid: false };
}

function consumeOwnerClaimToken(token: string | undefined): boolean {
  if (!token) return false;
  const entry = ownerClaimTokens.get(token);
  if (!entry) return false;
  ownerClaimTokens.delete(token);
  return Date.now() <= entry.expiresAt;
}

app.post('/api/auth/verify-owner-claim', rateLimitAuth(10, 60_000), (req: Request, res: Response) => {
  const { claimCode, deviceId } = req.body as { claimCode?: string; deviceId?: string };
  const reg = readRegistry();
  if (deviceId && isDeviceBannedInRegistry(reg, deviceId)) {
    res.status(403).json({ banned: true, error: BANNED_DEVICE_MESSAGE });
    return;
  }
  if (reg.users.some((u) => u.role === 'owner')) {
    res.status(409).json({
      error: 'An Owner vault already exists on this deployment. Sign in or restore your .lifeos vault instead.',
    });
    return;
  }

  const check = verifyServerOwnerClaimCode(claimCode || '');
  if (!check.configured) {
    res.status(403).json({
      notConfigured: true,
      error:
        'Owner Claim Passcode is not configured on this server. Restore an existing .lifeos vault or configure OWNER_CLAIM_CODE in environment secrets.',
    });
    return;
  }
  if (!check.valid) {
    res.status(401).json({ ok: false, error: 'Invalid Owner Claim Passcode. Owner setup blocked.' });
    return;
  }

  const now = Date.now();
  for (const [k, v] of ownerClaimTokens.entries()) {
    if (v.expiresAt < now) ownerClaimTokens.delete(k);
  }
  const claimToken = crypto.randomBytes(24).toString('hex');
  ownerClaimTokens.set(claimToken, { expiresAt: now + 10 * 60_000 });
  res.json({ ok: true, claimToken });
});

app.post('/api/auth/init-owner', rateLimitAuth(8, 60_000), (req: Request, res: Response) => {
  const body = req.body as Partial<UserRecord> & {
    claimToken?: string;
    claimCode?: string;
    device?: Partial<DeviceRecord> & { sessionId?: string | null };
  };

  if (!body.fullName || !body.username || !body.email || !body.salt || !body.authVerifier) {
    res.status(400).json({ error: 'Missing required owner initialization fields.' });
    return;
  }

  const trimmedUsername = body.username.trim();
  const emailLower = body.email.trim().toLowerCase();
  if (!SAFE_USERNAME_RE.test(trimmedUsername)) {
    res.status(400).json({ error: 'Invalid username format.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLower) || emailLower.length > 120) {
    res.status(400).json({ error: 'Invalid email address.' });
    return;
  }

  const reg = readRegistry();
  if (body.device?.deviceId && isDeviceBannedInRegistry(reg, body.device.deviceId)) {
    res.status(403).json({ banned: true, error: BANNED_DEVICE_MESSAGE });
    return;
  }
  if (reg.users.some((u) => u.role === 'owner')) {
    res.status(409).json({ error: 'An Owner vault already exists on this deployment. Log in or restore backup.' });
    return;
  }

  const tokenOk = consumeOwnerClaimToken(body.claimToken);
  const directCheck = verifyServerOwnerClaimCode(body.claimCode || '');
  if (!tokenOk && !directCheck.valid) {
    res.status(403).json({
      error: !directCheck.configured && !body.claimToken
        ? 'Owner Claim Passcode is not configured. Use Path A (.lifeos restore) or configure OWNER_CLAIM_CODE.'
        : 'Valid Owner Claim authorization is required to initialize an Owner vault.',
    });
    return;
  }

  const usernameLower = trimmedUsername.toLowerCase();
  if (reg.users.some((u) => u.username.toLowerCase() === usernameLower || u.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'An account with this username or email already exists.' });
    return;
  }

  const newOwner: UserRecord = {
    id: crypto.randomUUID(),
    fullName: body.fullName.trim().slice(0, 100),
    username: trimmedUsername,
    email: emailLower,
    role: 'owner',
    status: 'approved',
    salt: body.salt,
    authVerifier: body.authVerifier,
    recoveryKeyHash: body.recoveryKeyHash || '',
    pinHash: body.pinHash || '',
    secQ1: (body.secQ1 || 'Favorite place?').slice(0, 200),
    secA1Hash: body.secA1Hash || '',
    secQ2: (body.secQ2 || 'Childhood dream?').slice(0, 200),
    secA2Hash: body.secA2Hash || '',
    noteToHarun: 'Supreme Owner Vault Initialization',
    storageQuotaMb: 1024,
    failedAttempts: 0,
    lockedUntil: 0,
    createdAt: new Date().toISOString(),
    approvedAt: new Date().toISOString(),
  };

  reg.users.push(newOwner);
  if (body.device?.deviceId) {
    recordRegistryDevice(
      reg,
      newOwner,
      { ...body.device, isPrimary: true },
      'active',
      true
    );
  }
  writeRegistry(reg);

  res.json({
    id: newOwner.id,
    role: newOwner.role,
    status: newOwner.status,
    username: newOwner.username,
    email: newOwner.email,
    fullName: newOwner.fullName,
    storageQuotaMb: newOwner.storageQuotaMb,
    token: issueToken(newOwner.id, 'owner', body.device?.deviceId, body.device?.sessionId || undefined),
  });
});

app.post('/api/auth/register', rateLimitAuth(15, 60_000), (req: Request, res: Response) => {
  const body = req.body as Partial<UserRecord> & {
    device?: Partial<DeviceRecord> & { sessionId?: string | null };
  };
  if (!body.fullName || !body.username || !body.email || !body.salt || !body.authVerifier) {
    res.status(400).json({ error: 'Missing required registration fields.' });
    return;
  }

  const trimmedUsername = body.username.trim();
  const emailLower = body.email.trim().toLowerCase();
  if (!SAFE_USERNAME_RE.test(trimmedUsername)) {
    res.status(400).json({ error: 'Invalid username format.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLower) || emailLower.length > 120) {
    res.status(400).json({ error: 'Invalid email address.' });
    return;
  }

  const reg = readRegistry();
  if (body.device?.deviceId && isDeviceBannedInRegistry(reg, body.device.deviceId)) {
    res.status(403).json({ banned: true, error: BANNED_DEVICE_MESSAGE });
    return;
  }

  const usernameLower = trimmedUsername.toLowerCase();

  if (reg.users.some((u) => u.username.toLowerCase() === usernameLower || u.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'An account with this username or email already exists.' });
    return;
  }

  // SECURITY: Public registration ALWAYS creates a pending member request.
  // Owner initialization is strictly separated in /api/auth/init-owner.
  const newUser: UserRecord = {
    id: crypto.randomUUID(),
    fullName: body.fullName.trim().slice(0, 100),
    username: trimmedUsername,
    email: emailLower,
    role: 'member',
    status: 'pending',
    salt: body.salt,
    authVerifier: body.authVerifier,
    recoveryKeyHash: body.recoveryKeyHash || '',
    pinHash: body.pinHash || '',
    secQ1: (body.secQ1 || 'Favorite place?').slice(0, 200),
    secA1Hash: body.secA1Hash || '',
    secQ2: (body.secQ2 || 'Childhood dream?').slice(0, 200),
    secA2Hash: body.secA2Hash || '',
    noteToHarun: (body.noteToHarun || '').trim().slice(0, 500),
    storageQuotaMb: 250,
    failedAttempts: 0,
    lockedUntil: 0,
    createdAt: new Date().toISOString(),
  };

  reg.users.push(newUser);
  if (body.device?.deviceId) {
    recordRegistryDevice(
      reg,
      newUser,
      { ...body.device, isPrimary: false },
      'logged_out',
      false
    );
  }
  writeRegistry(reg);

  res.json({
    id: newUser.id,
    role: 'member',
    status: 'pending',
    username: newUser.username,
    email: newUser.email,
    fullName: newUser.fullName,
    storageQuotaMb: newUser.storageQuotaMb,
    token: null,
  });
});

app.post('/api/auth/login-init', rateLimitAuth(25, 60_000), (req: Request, res: Response) => {
  const { identifier, deviceId } = req.body as { identifier?: string; deviceId?: string };
  const reg = readRegistry();
  if (deviceId && isDeviceBannedInRegistry(reg, deviceId)) {
    res.status(403).json({ banned: true, error: BANNED_DEVICE_MESSAGE });
    return;
  }
  if (!identifier) {
    res.status(400).json({ error: 'Enter your email or username.' });
    return;
  }
  const q = identifier.trim().toLowerCase();
  const user = reg.users.find((u) => u.email.toLowerCase() === q || u.username.toLowerCase() === q);
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  if (user.lockedUntil && Date.now() < user.lockedUntil) {
    const secs = Math.ceil((user.lockedUntil - Date.now()) / 1000);
    res.status(429).json({ error: `Vault temporarily locked. Try again in ${secs}s.`, lockedSeconds: secs });
    return;
  }
  res.json({
    id: user.id,
    salt: user.salt,
    status: user.status,
    role: user.role,
    secQ1: user.secQ1,
    secQ2: user.secQ2,
  });
});

app.post('/api/auth/login-verify', rateLimitAuth(25, 60_000), (req: Request, res: Response) => {
  const { id, authVerifier, device } = req.body as {
    id?: string;
    authVerifier?: string;
    device?: Partial<DeviceRecord> & { sessionId?: string | null };
  };
  const reg = readRegistry();
  if (device?.deviceId && isDeviceBannedInRegistry(reg, device.deviceId)) {
    res.status(403).json({ banned: true, error: BANNED_DEVICE_MESSAGE });
    return;
  }
  if (!id || !authVerifier) {
    res.status(400).json({ error: 'Invalid credentials.' });
    return;
  }
  const user = reg.users.find((u) => u.id === id);
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  if (user.lockedUntil && Date.now() < user.lockedUntil) {
    const secs = Math.ceil((user.lockedUntil - Date.now()) / 1000);
    res.status(429).json({ error: `Vault locked. Wait ${secs}s.` });
    return;
  }

  if (!safeTimingEqual(user.authVerifier, authVerifier)) {
    user.failedAttempts += 1;
    const penaltySecs = LOCKOUT_SCHEDULE[Math.min(user.failedAttempts, LOCKOUT_SCHEDULE.length - 1)] || 900;
    if (penaltySecs > 0) {
      user.lockedUntil = Date.now() + penaltySecs * 1000;
    }
    writeRegistry(reg);
    res.status(401).json({
      error:
        penaltySecs > 0
          ? `Incorrect master password. Vault locked for ${penaltySecs}s.`
          : 'Incorrect master password.',
    });
    return;
  }

  // Reset failed attempts on valid password
  user.failedAttempts = 0;
  user.lockedUntil = 0;

  if (user.status === 'pending') {
    writeRegistry(reg);
    res.status(403).json({
      status: 'pending',
      error: 'Account Pending Approval — Waiting for Harun (Admin) to approve your access request.',
    });
    return;
  }
  if (user.status === 'rejected' || user.status === 'suspended') {
    writeRegistry(reg);
    res.status(403).json({
      status: user.status,
      error: user.status === 'rejected' ? 'Access Denied by Administrator.' : 'Account Suspended by Administrator.',
    });
    return;
  }

  const sessionId = device?.sessionId || crypto.randomUUID();
  if (device?.deviceId) {
    recordRegistryDevice(
      reg,
      user,
      { ...device, sessionId, isPrimary: user.role === 'owner' && reg.devices.length === 0 },
      'active',
      true
    );
  }
  writeRegistry(reg);

  const token = issueToken(user.id, user.role, device?.deviceId, sessionId);
  res.json({
    token,
    user: {
      id: user.id,
      fullName: user.fullName,
      username: user.username,
      email: user.email,
      role: user.role,
      status: user.status,
      storageQuotaMb: user.storageQuotaMb,
      createdAt: user.createdAt,
    },
  });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  const tokenStr = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const bodyDeviceId = (req.body as { deviceId?: string } | undefined)?.deviceId;
  const entry = tokenStr ? sessionTokens.get(tokenStr) : undefined;
  const targetDeviceId = bodyDeviceId || entry?.deviceId;

  if (tokenStr) sessionTokens.delete(tokenStr);
  if (targetDeviceId) {
    const reg = readRegistry();
    const dev = reg.devices.find((d) => d.deviceId === targetDeviceId);
    if (dev && dev.status !== 'banned') {
      dev.status = 'logged_out';
      dev.activeSessionId = null;
      dev.lastActiveAt = new Date().toISOString();
      writeRegistry(reg);
    }
  }
  res.json({ ok: true });
});

app.get('/api/auth/session-check', (req: Request, res: Response) => {
  const deviceId = String(req.query.deviceId || '').trim();
  const reg = readRegistry();
  if (deviceId && isDeviceBannedInRegistry(reg, deviceId)) {
    res.status(403).json({ valid: false, banned: true, reason: BANNED_DEVICE_MESSAGE });
    return;
  }
  const session = verifyToken(req);
  if (!session) {
    res.status(401).json({ valid: false, reason: 'Session invalidated or expired. Please log in again.' });
    return;
  }
  res.json({ valid: true });
});

app.post('/api/auth/check-status', rateLimitAuth(25, 60_000), (req: Request, res: Response) => {
  const { identifier } = req.body as { identifier?: string };
  if (!identifier) {
    res.status(400).json({ error: 'Enter your email or username.' });
    return;
  }
  const q = identifier.trim().toLowerCase();
  const reg = readRegistry();
  const user = reg.users.find((u) => u.email.toLowerCase() === q || u.username.toLowerCase() === q);
  if (!user) {
    res.json({ found: false });
    return;
  }
  res.json({
    found: true,
    status: user.status,
    username: user.username,
    createdAt: user.createdAt,
  });
});

app.post('/api/auth/recover', rateLimitAuth(15, 60_000), (req: Request, res: Response) => {
  const {
    identifier,
    method,
    recoveryKeyHash,
    pinHash,
    secA1Hash,
    secA2Hash,
    newSalt,
    newAuthVerifier,
  } = req.body as {
    identifier?: string;
    method?: 'key' | 'pin';
    recoveryKeyHash?: string;
    pinHash?: string;
    secA1Hash?: string;
    secA2Hash?: string;
    newSalt?: string;
    newAuthVerifier?: string;
  };

  if (!identifier || !newSalt || !newAuthVerifier) {
    res.status(400).json({ error: 'Incomplete recovery payload.' });
    return;
  }

  const q = identifier.trim().toLowerCase();
  const reg = readRegistry();
  const user = reg.users.find((u) => u.email.toLowerCase() === q || u.username.toLowerCase() === q);
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  if (user.lockedUntil && Date.now() < user.lockedUntil) {
    const secs = Math.ceil((user.lockedUntil - Date.now()) / 1000);
    res.status(429).json({ error: `Vault temporarily locked. Try again in ${secs}s.` });
    return;
  }

  let verified = false;
  if (method === 'key' && safeTimingEqual(user.recoveryKeyHash, recoveryKeyHash)) {
    verified = true;
  } else if (
    method === 'pin' &&
    safeTimingEqual(user.pinHash, pinHash) &&
    safeTimingEqual(user.secA1Hash, secA1Hash) &&
    safeTimingEqual(user.secA2Hash, secA2Hash)
  ) {
    verified = true;
  }

  if (!verified) {
    user.failedAttempts += 1;
    const penaltySecs = LOCKOUT_SCHEDULE[Math.min(user.failedAttempts, LOCKOUT_SCHEDULE.length - 1)] || 900;
    if (penaltySecs > 0) {
      user.lockedUntil = Date.now() + penaltySecs * 1000;
    }
    writeRegistry(reg);
    res.status(403).json({
      error:
        penaltySecs > 0
          ? `Recovery credentials did not match. Locked for ${penaltySecs}s.`
          : 'Recovery credentials did not match.',
    });
    return;
  }

  user.salt = newSalt;
  user.authVerifier = newAuthVerifier;
  user.failedAttempts = 0;
  user.lockedUntil = 0;
  writeRegistry(reg);

  res.json({ ok: true, userId: user.id });
});

app.get('/api/auth/export-credentials', (req: Request, res: Response) => {
  const session = verifyToken(req);
  if (!session) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const reg = readRegistry();
  const user = reg.users.find((u) => u.id === session.userId);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json({
    credentials: {
      id: user.id,
      fullName: user.fullName,
      username: user.username,
      email: user.email,
      role: user.role,
      status: user.status,
      salt: user.salt,
      authVerifier: user.authVerifier,
      recoveryKeyHash: user.recoveryKeyHash,
      pinHash: user.pinHash,
      secQ1: user.secQ1,
      secA1Hash: user.secA1Hash,
      secQ2: user.secQ2,
      secA2Hash: user.secA2Hash,
      storageQuotaMb: user.storageQuotaMb,
      createdAt: user.createdAt,
    },
  });
});

app.post('/api/auth/restore-owner', rateLimitAuth(10, 60_000), (req: Request, res: Response) => {
  const {
    id,
    fullName,
    username,
    email,
    salt,
    authVerifier,
    recoveryKeyHash,
    pinHash,
    secQ1,
    secA1Hash,
    secQ2,
    secA2Hash,
    encryptedVault,
  } = req.body as {
    id?: string;
    fullName: string;
    username: string;
    email: string;
    salt: string;
    authVerifier: string;
    recoveryKeyHash?: string;
    pinHash?: string;
    secQ1?: string;
    secA1Hash?: string;
    secQ2?: string;
    secA2Hash?: string;
    encryptedVault?: { iv?: unknown; ciphertext?: unknown };
  };

  if (!username || !email || !salt || !authVerifier) {
    res.status(400).json({ error: 'Invalid backup metadata.' });
    return;
  }

  if (
    !encryptedVault ||
    typeof encryptedVault.iv !== 'string' ||
    encryptedVault.iv.length < 12 ||
    typeof encryptedVault.ciphertext !== 'string' ||
    encryptedVault.ciphertext.length < 32
  ) {
    res.status(400).json({ error: 'A valid encrypted .lifeos vault payload is required to restore Owner access.' });
    return;
  }

  const cleanUsername = username.trim();
  const cleanEmail = email.trim().toLowerCase();
  if (!SAFE_USERNAME_RE.test(cleanUsername) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    res.status(400).json({ error: 'Invalid backup account profile.' });
    return;
  }

  const reg = readRegistry();
  const reqDeviceId = String((req.body as { deviceId?: string } | undefined)?.deviceId || '').trim();
  if (reqDeviceId && isDeviceBannedInRegistry(reg, reqDeviceId)) {
    res.status(403).json({ banned: true, error: BANNED_DEVICE_MESSAGE });
    return;
  }
  const existingOwner = reg.users.find((u) => u.role === 'owner');
  if (existingOwner) {
    res.status(409).json({ error: 'An Owner vault already exists on this deployment. Log in normally.' });
    return;
  }

  const safeOwnerId = id && SAFE_ID_RE.test(id.trim()) ? id.trim() : crypto.randomUUID();
  const safeVaultFile = resolveSafeVaultPath(safeOwnerId);
  if (!safeVaultFile) {
    res.status(400).json({ error: 'Invalid vault identifier.' });
    return;
  }

  const owner: UserRecord = {
    id: safeOwnerId,
    fullName: (fullName || 'Owner').trim().slice(0, 100),
    username: cleanUsername,
    email: cleanEmail,
    role: 'owner',
    status: 'approved',
    salt,
    authVerifier,
    recoveryKeyHash: recoveryKeyHash || '',
    pinHash: pinHash || '',
    secQ1: (secQ1 || 'Restored Owner Vault').slice(0, 200),
    secA1Hash: secA1Hash || '',
    secQ2: (secQ2 || 'Restored Owner Vault').slice(0, 200),
    secA2Hash: secA2Hash || '',
    noteToHarun: 'Restored from backup',
    storageQuotaMb: 1024,
    failedAttempts: 0,
    lockedUntil: 0,
    createdAt: new Date().toISOString(),
    approvedAt: new Date().toISOString(),
  };

  reg.users.push(owner);
  writeRegistry(reg);

  if (encryptedVault && typeof encryptedVault.iv === 'string' && typeof encryptedVault.ciphertext === 'string') {
    fs.writeFileSync(safeVaultFile, JSON.stringify(encryptedVault), 'utf8');
  }

  res.json({
    token: issueToken(owner.id, 'owner'),
    user: {
      id: owner.id,
      fullName: owner.fullName,
      username: owner.username,
      email: owner.email,
      role: owner.role,
      status: owner.status,
      storageQuotaMb: owner.storageQuotaMb,
      createdAt: owner.createdAt,
    },
  });
});

app.post('/api/auth/factory-reset', rateLimitAuth(10, 60_000), (req: Request, res: Response) => {
  const session = verifyToken(req);
  if (!session || session.role !== 'owner') {
    res.status(403).json({ error: 'Owner authentication required.' });
    return;
  }

  const { authVerifier, pinHash, confirmPhrase } = req.body as {
    authVerifier?: string;
    pinHash?: string;
    confirmPhrase?: string;
  };
  if (!authVerifier || !pinHash || confirmPhrase?.trim() !== 'DELETE MY VAULT') {
    res.status(400).json({ error: 'Master Password, 6-Digit Emergency PIN, and DELETE MY VAULT phrase are required.' });
    return;
  }

  const reg = readRegistry();
  const owner = reg.users.find((u) => u.id === session.userId && u.role === 'owner');
  if (!owner || !safeTimingEqual(owner.authVerifier, authVerifier)) {
    res.status(401).json({ error: 'Incorrect master password.' });
    return;
  }
  if (owner.pinHash && !safeTimingEqual(owner.pinHash, pinHash)) {
    res.status(401).json({ error: 'Incorrect 6-Digit Emergency PIN.' });
    return;
  }

  try {
    if (fs.existsSync(REGISTRY_PATH)) {
      fs.unlinkSync(REGISTRY_PATH);
    }
    if (fs.existsSync(VAULTS_DIR)) {
      for (const file of fs.readdirSync(VAULTS_DIR)) {
        if (file.endsWith('.json')) {
          fs.unlinkSync(path.join(VAULTS_DIR, file));
        }
      }
    }
    sessionTokens.clear();
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to wipe server registry.' });
  }
});

// Admin endpoints (Owner ONLY)
app.get('/api/admin/users', (req: Request, res: Response) => {
  const session = verifyToken(req);
  if (!session || session.role !== 'owner') {
    res.status(403).json({ error: 'Owner access required.' });
    return;
  }
  const reg = readRegistry();
  const safeUsers = reg.users.map((u) => ({
    id: u.id,
    fullName: u.fullName,
    username: u.username,
    email: u.email,
    role: u.role,
    status: u.status,
    noteToHarun: u.noteToHarun,
    storageQuotaMb: u.storageQuotaMb,
    failedAttempts: u.failedAttempts,
    lockedUntil: u.lockedUntil,
    createdAt: u.createdAt,
    approvedAt: u.approvedAt,
  }));
  res.json({ users: safeUsers });
});

app.post('/api/admin/decision', (req: Request, res: Response) => {
  const session = verifyToken(req);
  if (!session || session.role !== 'owner') {
    res.status(403).json({ error: 'Owner access required.' });
    return;
  }
  const { targetUserId, action, storageQuotaMb } = req.body as {
    targetUserId?: string;
    action?: 'approve' | 'reject' | 'suspend' | 'unlock' | 'quota';
    storageQuotaMb?: number;
  };
  const reg = readRegistry();
  const target = reg.users.find((u) => u.id === targetUserId);
  if (!target || target.role === 'owner') {
    res.status(404).json({ error: 'Target user not found or cannot modify owner.' });
    return;
  }
  if (action === 'approve') {
    target.status = 'approved';
    target.approvedAt = new Date().toISOString();
    if (typeof storageQuotaMb === 'number' && storageQuotaMb >= 50) {
      target.storageQuotaMb = storageQuotaMb;
    }
  } else if (action === 'reject') {
    target.status = 'rejected';
  } else if (action === 'suspend') {
    target.status = 'suspended';
  } else if (action === 'unlock') {
    target.failedAttempts = 0;
    target.lockedUntil = 0;
  } else if (action === 'quota' && typeof storageQuotaMb === 'number') {
    target.storageQuotaMb = Math.max(50, storageQuotaMb);
  }
  writeRegistry(reg);
  res.json({ ok: true });
});

app.post('/api/admin/import-sync', (req: Request, res: Response) => {
  const session = verifyToken(req);
  if (!session || session.role !== 'owner') {
    res.status(403).json({ error: 'Owner access required.' });
    return;
  }

  const incoming = Array.isArray((req.body as { users?: unknown[] } | undefined)?.users)
    ? ((req.body as { users: Array<Record<string, unknown>> }).users)
    : [];
  if (incoming.length === 0) {
    res.status(400).json({ error: 'No user records provided in sync payload.' });
    return;
  }

  const reg = readRegistry();
  let mergedCount = 0;

  for (const raw of incoming.slice(0, 150)) {
    const username = String(raw.username || '').trim();
    const email = String(raw.email || '').trim().toLowerCase();
    const fullName = String(raw.fullName || raw.full_name || 'Member').trim().slice(0, 100);
    if (!SAFE_USERNAME_RE.test(username) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      continue;
    }

    const existing = reg.users.find(
      (u) => u.email.toLowerCase() === email || u.username.toLowerCase() === username.toLowerCase()
    );
    if (existing) {
      if (existing.role === 'owner') continue;
      if (!existing.noteToHarun && (raw.noteToHarun || raw.note_to_harun)) {
        existing.noteToHarun = String(raw.noteToHarun || raw.note_to_harun || '').slice(0, 500);
      }
      if (!existing.authVerifier && raw.authVerifier && raw.salt) {
        existing.salt = String(raw.salt);
        existing.authVerifier = String(raw.authVerifier);
      }
      continue;
    }

    const rawId = String(raw.id || '').trim();
    const safeId = SAFE_ID_RE.test(rawId) && !reg.users.some((u) => u.id === rawId) ? rawId : crypto.randomUUID();
    const incomingStatus = String(raw.status || 'pending');
    const safeStatus: UserRecord['status'] =
      incomingStatus === 'approved' || incomingStatus === 'rejected' || incomingStatus === 'suspended'
        ? incomingStatus
        : 'pending';

    reg.users.push({
      id: safeId,
      fullName: fullName || username,
      username,
      email,
      // Security: never allow imported sync rows to elevate to Owner
      role: 'member',
      status: safeStatus,
      salt: String(raw.salt || ''),
      authVerifier: String(raw.authVerifier || raw.auth_verifier || ''),
      recoveryKeyHash: String(raw.recoveryKeyHash || raw.recovery_key_hash || ''),
      pinHash: String(raw.pinHash || raw.pin_hash || ''),
      secQ1: String(raw.secQ1 || raw.sec_q1 || 'Favorite place?').slice(0, 200),
      secA1Hash: String(raw.secA1Hash || raw.sec_a1_hash || ''),
      secQ2: String(raw.secQ2 || raw.sec_q2 || 'Childhood dream?').slice(0, 200),
      secA2Hash: String(raw.secA2Hash || raw.sec_a2_hash || ''),
      noteToHarun: String(raw.noteToHarun || raw.note_to_harun || '').trim().slice(0, 500),
      storageQuotaMb: Math.max(50, Number(raw.storageQuotaMb || raw.storage_quota_mb) || 250),
      failedAttempts: 0,
      lockedUntil: 0,
      createdAt: String(raw.createdAt || raw.created_at || new Date().toISOString()),
    });
    mergedCount++;
  }

  writeRegistry(reg);
  res.json({ ok: true, mergedCount });
});

// Devices Manager endpoints
app.get('/api/devices', (req: Request, res: Response) => {
  const session = verifyToken(req);
  if (!session) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const reg = readRegistry();
  const visibleDevices =
    session.role === 'owner' ? reg.devices : reg.devices.filter((d) => d.userId === session.userId);
  res.json({
    devices: visibleDevices,
    bannedDevices: session.role === 'owner' ? reg.bannedDevices : [],
  });
});

app.post('/api/devices/action', (req: Request, res: Response) => {
  const session = verifyToken(req);
  if (!session) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const { action, deviceId, deviceName, trusted, reason } = req.body as {
    action?: 'rename' | 'trust' | 'remove_session' | 'ban' | 'unban' | 'logout_all_others';
    deviceId?: string;
    deviceName?: string;
    trusted?: boolean;
    reason?: string;
  };

  const reg = readRegistry();

  if (action === 'logout_all_others') {
    if (session.role !== 'owner') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const keepId = deviceId || session.deviceId || '';
    reg.devices = reg.devices.map((d) =>
      d.deviceId !== keepId && d.status !== 'banned'
        ? { ...d, status: 'logged_out', activeSessionId: null }
        : d
    );
    revokeAllOtherDeviceTokens(keepId);
    writeRegistry(reg);
    res.json({ ok: true, devices: reg.devices, bannedDevices: reg.bannedDevices });
    return;
  }

  if (!deviceId) {
    res.status(400).json({ error: 'deviceId required.' });
    return;
  }

  const target = reg.devices.find((d) => d.deviceId === deviceId);
  const canModify = session.role === 'owner' || (target && target.userId === session.userId && action === 'rename');
  if (!canModify) {
    res.status(403).json({ error: 'Owner access required.' });
    return;
  }

  if (action === 'rename' && target && deviceName?.trim()) {
    target.deviceName = deviceName.trim();
  } else if (action === 'trust' && target) {
    target.trusted = Boolean(trusted);
  } else if (action === 'remove_session') {
    if (target && target.status !== 'banned') {
      target.status = 'logged_out';
      target.activeSessionId = null;
    }
    revokeTokensForDevice(deviceId);
  } else if (action === 'ban') {
    const now = new Date().toISOString();
    const banReason = reason?.trim() || BANNED_DEVICE_MESSAGE;
    if (target) {
      target.status = 'banned';
      target.activeSessionId = null;
      target.bannedAt = now;
      target.banReason = banReason;
    }
    reg.bannedDevices = reg.bannedDevices.filter((b) => b.deviceId !== deviceId);
    reg.bannedDevices.push({
      deviceId,
      deviceName: target?.deviceName,
      bannedAt: now,
      reason: banReason,
    });
    revokeTokensForDevice(deviceId);
  } else if (action === 'unban') {
    reg.bannedDevices = reg.bannedDevices.filter((b) => b.deviceId !== deviceId);
    if (target) {
      target.status = 'logged_out';
      target.bannedAt = undefined;
      target.banReason = undefined;
    }
  }

  writeRegistry(reg);
  res.json({ ok: true, devices: reg.devices, bannedDevices: reg.bannedDevices });
});

app.get('/api/vault/:userId', (req: Request, res: Response) => {
  const session = verifyToken(req);
  if (!session || session.userId !== req.params.userId) {
    res.status(403).json({ error: 'Unauthorized vault access.' });
    return;
  }
  const vaultFile = resolveSafeVaultPath(session.userId);
  if (!vaultFile) {
    res.status(400).json({ error: 'Invalid vault identifier.' });
    return;
  }
  if (!fs.existsSync(vaultFile)) {
    res.json({ exists: false });
    return;
  }
  try {
    const data = stripDangerousKeys(JSON.parse(fs.readFileSync(vaultFile, 'utf8')));
    res.json({ exists: true, payload: data });
  } catch {
    res.status(500).json({ error: 'Vault read error.' });
  }
});

app.put('/api/vault/:userId', (req: Request, res: Response) => {
  const session = verifyToken(req);
  if (!session || session.userId !== req.params.userId) {
    res.status(403).json({ error: 'Unauthorized vault write.' });
    return;
  }
  const vaultFile = resolveSafeVaultPath(session.userId);
  if (!vaultFile) {
    res.status(400).json({ error: 'Invalid vault identifier.' });
    return;
  }
  const body = req.body as { iv?: unknown; ciphertext?: unknown } | null;
  if (!body || typeof body.iv !== 'string' || typeof body.ciphertext !== 'string') {
    res.status(400).json({ error: 'Invalid encrypted vault payload.' });
    return;
  }
  fs.writeFileSync(vaultFile, JSON.stringify(body), 'utf8');
  res.json({ ok: true, savedAt: new Date().toISOString() });
});

// ================== GEMINI AI PROXY ROUTES ==================

async function callGeminiTextWithFallback(
  ai: GoogleGenAI,
  params: {
    contents: string;
    systemInstruction?: string;
    maxOutputTokens?: number;
  }
): Promise<string> {
  try {
    const primaryResp = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: params.contents,
      config: {
        ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}),
        ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
      },
    });
    if (primaryResp.text) return primaryResp.text;
  } catch {
    // Fallback to Gemini 4 runtime alias if needed
  }

  const fallbackResp = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: params.contents,
    config: {
      ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}),
      ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });
  return fallbackResp.text || '';
}

app.post('/api/ai/chat', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key not configured on server. Using Harun Offline Intelligence Engine.',
      offlineFallbackAvailable: true,
    });
    return;
  }
  const { message, systemInstruction, history } = req.body as {
    message?: string;
    systemInstruction?: string;
    history?: Array<{ role: 'user' | 'model'; text: string }>;
  };

  if (!message) {
    res.status(400).json({ error: 'Message is required.' });
    return;
  }

  try {
    const contextTranscript = Array.isArray(history)
      ? history
          .slice(-16)
          .map((m) => `${m.role === 'user' ? 'Harun' : 'Spruce'}: ${m.text}`)
          .join('\n')
      : '';

    const fullPrompt = contextTranscript
      ? `Conversation History:\n${contextTranscript}\n\nLatest Message from Harun:\n${message}`
      : message;

    const text = await callGeminiTextWithFallback(ai, {
      contents: fullPrompt,
      systemInstruction:
        systemInstruction ||
        'You are "Spruce", Harun’s Mini-Gemini AI assistant and deep-reasoning companion in Shashemene, Ethiopia. Answer ANY topic deeply, clearly, and helpfully — science, coding, philosophy, psychology, Ethiopian & world history, business, creative writing, study strategies, or everyday life — while adapting to Harun’s personal vault context when relevant.',
      maxOutputTokens: 1600,
    });
    res.json({ text });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gemini request failed';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/ai/fix-query', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  const { query } = req.body as { query?: string };
  if (!query) {
    res.status(400).json({ error: 'Query required' });
    return;
  }
  if (!ai) {
    res.json({ corrected: query.trim(), changed: false });
    return;
  }
  try {
    const raw = await callGeminiTextWithFallback(ai, {
      contents: `Correct any spelling errors or expand partial lyrics into the exact song title and artist name for this music search query (supports English, Amharic, Afaan Oromo). Reply ONLY with the clean corrected search string, nothing else: "${query}"`,
      maxOutputTokens: 120,
    });
    const corrected = (raw || query).trim().replace(/^["']|["']$/g, '');
    res.json({ corrected, changed: corrected.toLowerCase() !== query.trim().toLowerCase() });
  } catch {
    res.json({ corrected: query.trim(), changed: false });
  }
});

app.post('/api/ai/sync-lyrics', async (req: Request, res: Response) => {
  const { title, artist, durationSec, syncedLyrics, plainLyrics } = req.body as {
    title?: string;
    artist?: string;
    durationSec?: number;
    syncedLyrics?: string;
    plainLyrics?: string;
  };
  const safeDuration = Number.isFinite(Number(durationSec)) && Number(durationSec) > 12 ? Number(durationSec) : 200;
  const fallback = {
    introLeadSec: Math.min(8, Math.max(2.2, Math.round(safeDuration * 0.045 * 10) / 10)),
    breathPauseRatio: 0.07,
    globalOffsetSec: 0,
    pacingMultiplier: 1,
    summary: 'Calibrated with local syllable & breathing-cadence timing model.',
  };

  const ai = getGeminiClient();
  if (!ai || (!syncedLyrics && !plainLyrics)) {
    res.json(fallback);
    return;
  }

  try {
    const sample = (syncedLyrics || plainLyrics || '').slice(0, 2200);
    const raw = await callGeminiTextWithFallback(ai, {
      contents: `Analyze vocal pacing for song "${title || 'Unknown'}" by "${artist || 'Unknown'}" (duration ${Math.round(
        safeDuration
      )} seconds).
Lyrics excerpt:
${sample}

Return ONLY a valid JSON object with numeric pacing estimates:
{"introLeadSec": number (1.5 to 18), "breathPauseRatio": number (0.03 to 0.14), "globalOffsetSec": number (-2.0 to 2.0), "pacingMultiplier": number (0.92 to 1.08), "summary": "brief 1 sentence summary"}`,
      maxOutputTokens: 220,
    });
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]) as Partial<typeof fallback>;
      res.json({
        introLeadSec: Math.max(1.5, Math.min(20, Number(parsed.introLeadSec) || fallback.introLeadSec)),
        breathPauseRatio: Math.max(0.03, Math.min(0.15, Number(parsed.breathPauseRatio) || fallback.breathPauseRatio)),
        globalOffsetSec: Math.max(-2.5, Math.min(2.5, Number(parsed.globalOffsetSec) || 0)),
        pacingMultiplier: Math.max(0.9, Math.min(1.1, Number(parsed.pacingMultiplier) || 1)),
        summary: typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim() : fallback.summary,
      });
      return;
    }
  } catch {
    // graceful fallback below
  }
  res.json(fallback);
});

app.post('/api/ai/route-dictation', async (req: Request, res: Response) => {
  const { sentence, subjectNames } = req.body as { sentence?: string; subjectNames?: string[] };
  const text = String(sentence || '').trim().slice(0, 1500);
  if (!text) {
    res.status(400).json({ error: 'Sentence is required.' });
    return;
  }
  const ai = getGeminiClient();
  if (!ai) {
    res.json({ actions: [], offlineFallback: true });
    return;
  }

  try {
    const subjectsList = Array.isArray(subjectNames) && subjectNames.length > 0
      ? subjectNames.join(', ')
      : 'Biology, Chemistry, Physics, Mathematics, English, Afaan Oromo, Information Technology, Economics';

    const raw = await callGeminiTextWithFallback(ai, {
      contents: `Extract structured personal vault actions from this single spoken/typed sentence by Harun.
Sentence: "${text}"
Valid academic subjects: ${subjectsList}

Return ONLY valid JSON matching:
{
  "actions": [
    {
      "type": "school_score" | "feeling" | "have_to_buy" | "task" | "secret_note",
      "summary": "short human-readable label",
      "payload": {
        // for school_score: { "subjectName": string, "get": number, "outOf": number, "reason": string }
        // for feeling: { "emotion": "Joy"|"Stress"|"Gratitude"|"Heartbreak"|"Loneliness"|"Pride"|"Fear"|"Peace", "intensity": number (1-10), "trigger": string, "reflection": string }
        // for have_to_buy: { "itemName": string, "estimatedPriceEtb": number, "horizon": "Short-Term"|"Mid-Term"|"Long-Term" }
        // for task: { "title": string, "dueDate": string, "priority": "High"|"Medium"|"Low" }
        // for secret_note: { "title": string, "content": string }
      }
    }
  ]
}`,
      maxOutputTokens: 500,
    });
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = stripDangerousKeys(JSON.parse(match[0]) as { actions?: unknown[] });
      if (Array.isArray(parsed.actions)) {
        res.json({ actions: parsed.actions.slice(0, 6) });
        return;
      }
    }
  } catch {
    // client regex parser handles offline fallback gracefully
  }
  res.json({ actions: [], offlineFallback: true });
});

// ================== MEDIA SEARCH & STREAMING PROXIES ==================

const PIPED_MIRRORS = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.private.coffee',
  'https://pipedapi.tokhmi.xyz',
];

const INVIDIOUS_MIRRORS = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
  'https://iv.melmac.space',
];

function applyMediaCorsHeaders(res: Response): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept, Origin');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type');
}

async function resolveVideoAudioViaCobalt(videoId: string): Promise<string | null> {
  const cobaltEndpoints = ['https://api.cobalt.tools/', 'https://cobalt-api.kwiatekmiki.com/'];
  for (const endpoint of cobaltEndpoints) {
    try {
      const resp = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            url: `https://www.youtube.com/watch?v=${videoId}`,
            downloadMode: 'audio',
            audioFormat: 'mp3',
          }),
        },
        3800
      );
      if (resp.ok) {
        const data = (await resp.json()) as { url?: string; status?: string };
        if (data?.url && (await isSafeExternalUrlAsync(data.url))) {
          return data.url;
        }
      }
    } catch {
      // try next Cobalt resolver
    }
  }
  return null;
}

async function resolveStreamForVideoId(
  videoId: string,
  mode: 'audio' | 'video'
): Promise<{ url: string; mimeType: string } | null> {
  // 1. Race Piped instances
  try {
    const pipedPick = await Promise.any(
      PIPED_MIRRORS.map(async (mirror) => {
        const r = await fetchWithTimeout(`${mirror}/streams/${encodeURIComponent(videoId)}`, {}, 3800);
        if (!r.ok) throw new Error('piped non-ok');
        const json = (await r.json()) as {
          audioStreams?: Array<{ url: string; bitrate?: number; mimeType?: string }>;
          videoStreams?: Array<{ url: string; videoOnly?: boolean; quality?: string; mimeType?: string }>;
        };
        if (mode === 'audio') {
          const best = json.audioStreams
            ?.filter((a) => Boolean(a.url))
            .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
          if (!best?.url) throw new Error('no piped audio');
          return { url: best.url, mimeType: best.mimeType || 'audio/mp4' };
        }
        const muxed =
          json.videoStreams?.find((v) => !v.videoOnly && v.url) ||
          json.videoStreams?.find((v) => Boolean(v.url));
        if (!muxed?.url) throw new Error('no piped video');
        return { url: muxed.url, mimeType: muxed.mimeType || 'video/mp4' };
      })
    );
    if (pipedPick?.url && (await isSafeExternalUrlAsync(pipedPick.url))) {
      return pipedPick;
    }
  } catch {
    // Fall through to Invidious
  }

  // 2. Race Invidious instances
  try {
    const invPick = await Promise.any(
      INVIDIOUS_MIRRORS.map(async (mirror) => {
        const r = await fetchWithTimeout(`${mirror}/api/v1/videos/${encodeURIComponent(videoId)}`, {}, 3800);
        if (!r.ok) throw new Error('invidious non-ok');
        const json = (await r.json()) as {
          adaptiveFormats?: Array<{ url?: string; type?: string; bitrate?: string }>;
          formatStreams?: Array<{ url?: string; type?: string; resolution?: string }>;
        };
        if (mode === 'audio') {
          const audioFmt = (json.adaptiveFormats || [])
            .filter((f) => f.url && (f.type || '').startsWith('audio/'))
            .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0))[0];
          if (!audioFmt?.url) throw new Error('no invidious audio');
          return { url: audioFmt.url, mimeType: audioFmt.type?.split(';')[0] || 'audio/mp4' };
        }
        const vidFmt =
          (json.formatStreams || []).find((f) => Boolean(f.url)) ||
          (json.adaptiveFormats || []).find((f) => f.url && (f.type || '').startsWith('video/'));
        if (!vidFmt?.url) throw new Error('no invidious video');
        return { url: vidFmt.url, mimeType: vidFmt.type?.split(';')[0] || 'video/mp4' };
      })
    );
    if (invPick?.url && (await isSafeExternalUrlAsync(invPick.url))) {
      return invPick;
    }
  } catch {
    // Fall through to Cobalt
  }

  // 3. Cobalt fallback for audio
  if (mode === 'audio') {
    const cobaltUrl = await resolveVideoAudioViaCobalt(videoId);
    if (cobaltUrl) {
      return { url: cobaltUrl, mimeType: 'audio/mpeg' };
    }
  }
  return null;
}

app.get('/api/media/music-search', async (req: Request, res: Response) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ tracks: [] });
    return;
  }

  const results: Array<{
    id: string;
    title: string;
    artist: string;
    duration: number;
    artwork: string;
    streamUrl: string;
    source: string;
    fallbackUrl?: string;
    embedUrl?: string;
  }> = [];

  // 1. Audius Full-Track Discovery Search (Tier 1)
  try {
    const nodes = await getAudiusNodes();
    for (const node of nodes.slice(0, 2)) {
      try {
        const url = `${node}/v1/tracks/search?query=${encodeURIComponent(q)}&app_name=HarunPersonalAssistant`;
        const r = await fetchWithTimeout(url, {}, 3800);
        if (r.ok) {
          const json = (await r.json()) as {
            data?: Array<{
              id: string;
              title: string;
              duration: number;
              user?: { name?: string };
              artwork?: { '480x480'?: string; '150x150'?: string };
            }>;
          };
          if (Array.isArray(json.data) && json.data.length > 0) {
            for (const t of json.data.slice(0, 12)) {
              results.push({
                id: `audius_${t.id}`,
                title: t.title,
                artist: t.user?.name || 'Independent Artist',
                duration: t.duration || 210,
                artwork: t.artwork?.['480x480'] || t.artwork?.['150x150'] || '',
                streamUrl: `${node}/v1/tracks/${encodeURIComponent(t.id)}/stream?app_name=HarunPersonalAssistant`,
                fallbackUrl: `/api/media/audius-stream/${encodeURIComponent(t.id)}`,
                source: 'Audius Full Stream',
              });
            }
            break;
          }
        }
      } catch {
        // try next node
      }
    }
  } catch {
    // ignore
  }

  // 2. Piped + Invidious Mirror Pool (Tier 2: Amharic / Afaan Oromo / Global audio-only)
  let tier2Count = 0;
  try {
    const pipedItems = await Promise.any(
      PIPED_MIRRORS.map(async (mirror) => {
        const pRes = await fetchWithTimeout(
          `${mirror}/search?q=${encodeURIComponent(q)}&filter=music_songs`,
          {},
          3500
        );
        if (!pRes.ok) throw new Error('piped search non-ok');
        const pJson = (await pRes.json()) as {
          items?: Array<{
            url?: string;
            title?: string;
            uploaderName?: string;
            duration?: number;
            thumbnail?: string;
          }>;
        };
        if (!Array.isArray(pJson.items) || pJson.items.length === 0) throw new Error('empty piped');
        return pJson.items;
      })
    );
    for (const item of pipedItems.slice(0, 8)) {
      const vidMatch = item.url?.match(/(?:[?&]v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{6,20})/);
      const vidId = vidMatch?.[1] || '';
      if (!vidId) continue;
      results.push({
        id: `piped_${vidId}`,
        title: item.title || q,
        artist: item.uploaderName || 'YouTube Music',
        duration: item.duration || 210,
        artwork: item.thumbnail || '',
        streamUrl: `/api/media/piped-audio/${encodeURIComponent(vidId)}`,
        embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(vidId)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
        source: 'Piped Full Stream',
      });
      tier2Count += 1;
    }
  } catch {
    // fallback to Invidious search
  }

  if (tier2Count === 0) {
    try {
      const invItems = await Promise.any(
        INVIDIOUS_MIRRORS.map(async (mirror) => {
          const iRes = await fetchWithTimeout(
            `${mirror}/api/v1/search?q=${encodeURIComponent(q)}&type=video`,
            {},
            3500
          );
          if (!iRes.ok) throw new Error('invidious search non-ok');
          const list = (await iRes.json()) as Array<{
            videoId?: string;
            title?: string;
            author?: string;
            lengthSeconds?: number;
            videoThumbnails?: Array<{ url?: string }>;
          }>;
          if (!Array.isArray(list) || list.length === 0) throw new Error('empty invidious');
          return list;
        })
      );
      for (const item of invItems.slice(0, 8)) {
        if (!item.videoId) continue;
        results.push({
          id: `inv_${item.videoId}`,
          title: item.title || q,
          artist: item.author || 'Audio Mirror',
          duration: item.lengthSeconds || 210,
          artwork: item.videoThumbnails?.[0]?.url || '',
          streamUrl: `/api/media/piped-audio/${encodeURIComponent(item.videoId)}`,
          embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(item.videoId)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
          source: 'Invidious Audio Mirror',
        });
      }
    } catch {
      // ignore
    }
  }

  // 3. Internet Archive Full Audio Search (Tier 3: Amharic / Afaan Oromo & public domain archives)
  try {
    const iaUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      `(${q}) AND mediatype:audio`
    )}&fl[]=identifier,title,creator&rows=8&output=json`;
    const iaRes = await fetchWithTimeout(iaUrl, {}, 3800);
    if (iaRes.ok) {
      const iaJson = (await iaRes.json()) as {
        response?: { docs?: Array<{ identifier: string; title?: string; creator?: string | string[] }> };
      };
      for (const doc of iaJson.response?.docs || []) {
        const creator = Array.isArray(doc.creator) ? doc.creator[0] : doc.creator || 'Archive Audio';
        results.push({
          id: `ia_${doc.identifier}`,
          title: doc.title || doc.identifier,
          artist: creator,
          duration: 240,
          artwork: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
          streamUrl: `/api/media/ia-audio/${encodeURIComponent(doc.identifier)}`,
          source: 'Internet Archive Full',
        });
      }
    }
  } catch {
    // ignore
  }

  res.json({ tracks: results });
});

app.get('/api/media/audius-stream/:trackId', async (req: Request, res: Response) => {
  const trackId = req.params.trackId;
  if (!SAFE_MEDIA_PARAM_RE.test(trackId)) {
    res.status(400).json({ error: 'Invalid track ID.' });
    return;
  }
  const nodes = await getAudiusNodes();
  for (const node of nodes) {
    try {
      const target = `${node}/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=HarunPersonalAssistant`;
      const headers: Record<string, string> = {};
      if (req.headers.range) headers['Range'] = req.headers.range;
      const upstream = await fetchSafeExternal(target, { headers }, 8000);
      if (upstream.ok || upstream.status === 206) {
        applyMediaCorsHeaders(res);
        res.status(upstream.status);
        const ct = upstream.headers.get('content-type') || 'audio/mpeg';
        res.setHeader('Content-Type', ct);
        const cl = upstream.headers.get('content-length');
        if (cl) res.setHeader('Content-Length', cl);
        const cr = upstream.headers.get('content-range');
        if (cr) res.setHeader('Content-Range', cr);
        res.setHeader('Accept-Ranges', 'bytes');
        if (upstream.body) {
          const reader = upstream.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(Buffer.from(value));
          }
          res.end();
          return;
        }
      }
    } catch {
      // try next node
    }
  }
  res.status(502).json({ error: 'All Audius nodes failed for this track.' });
});

app.get('/api/media/ia-audio/:identifier', async (req: Request, res: Response) => {
  const id = req.params.identifier;
  if (!SAFE_MEDIA_PARAM_RE.test(id)) {
    res.status(400).json({ error: 'Invalid archive identifier.' });
    return;
  }
  try {
    const metaRes = await fetchWithTimeout(`https://archive.org/metadata/${encodeURIComponent(id)}`, {}, 5000);
    if (!metaRes.ok) {
      res.status(404).json({ error: 'Archive item not found.' });
      return;
    }
    const meta = (await metaRes.json()) as { files?: Array<{ name: string; format?: string }> };
    const audioFile = meta.files?.find((f) => /\.(mp3|ogg|m4a|flac|wav)$/i.test(f.name));
    if (!audioFile) {
      res.status(404).json({ error: 'No playable audio file in archive item.' });
      return;
    }
    const fileUrl = `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(audioFile.name)}`;
    const headers: Record<string, string> = {};
    if (req.headers.range) headers['Range'] = req.headers.range;
    const upstream = await fetchSafeExternal(fileUrl, { headers }, 10000);
    applyMediaCorsHeaders(res);
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
    const cr = upstream.headers.get('content-range');
    if (cr) res.setHeader('Content-Range', cr);
    const cl = upstream.headers.get('content-length');
    if (cl) res.setHeader('Content-Length', cl);
    res.setHeader('Accept-Ranges', 'bytes');
    if (upstream.body) {
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
    }
    res.end();
  } catch {
    res.status(502).json({ error: 'Archive stream error.' });
  }
});

app.get('/api/media/piped-audio/:videoId', async (req: Request, res: Response) => {
  const videoId = req.params.videoId;
  if (!SAFE_MEDIA_PARAM_RE.test(videoId)) {
    res.status(400).json({ error: 'Invalid video ID.' });
    return;
  }
  try {
    const resolved = await resolveStreamForVideoId(videoId, 'audio');
    if (resolved) {
      const headers: Record<string, string> = {};
      if (req.headers.range) headers['Range'] = req.headers.range;
      const upstream = await fetchSafeExternal(resolved.url, { headers }, 9000);
      if (upstream.ok || upstream.status === 206) {
        applyMediaCorsHeaders(res);
        res.status(upstream.status);
        res.setHeader('Content-Type', resolved.mimeType || 'audio/mp4');
        const cr = upstream.headers.get('content-range');
        if (cr) res.setHeader('Content-Range', cr);
        const cl = upstream.headers.get('content-length');
        if (cl) res.setHeader('Content-Length', cl);
        res.setHeader('Accept-Ranges', 'bytes');
        if (upstream.body) {
          const reader = upstream.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(Buffer.from(value));
          }
          res.end();
          return;
        }
      }
    }
  } catch {
    // fall through
  }
  res.status(502).json({ error: 'Audio stream mirrors unavailable.' });
});

app.get('/api/media/video-search', async (req: Request, res: Response) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ videos: [] });
    return;
  }

  const videos: Array<{
    id: string;
    title: string;
    channel: string;
    duration: number;
    thumbnail: string;
    streamUrl: string;
    embedUrl?: string;
    source: string;
  }> = [];

  // 1. Race Piped Video Mirrors
  try {
    const pipedItems = await Promise.any(
      PIPED_MIRRORS.map(async (mirror) => {
        const r = await fetchWithTimeout(`${mirror}/search?q=${encodeURIComponent(q)}&filter=videos`, {}, 3800);
        if (!r.ok) throw new Error('piped vid non-ok');
        const j = (await r.json()) as {
          items?: Array<{ url?: string; title?: string; uploaderName?: string; duration?: number; thumbnail?: string }>;
        };
        if (!Array.isArray(j.items) || j.items.length === 0) throw new Error('empty piped vids');
        return j.items;
      })
    );
    for (const item of pipedItems.slice(0, 8)) {
      const vidMatch = item.url?.match(/(?:[?&]v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{6,20})/);
      const vidId = vidMatch?.[1] || '';
      if (!vidId) continue;
      videos.push({
        id: `piped_vid_${vidId}`,
        title: item.title || q,
        channel: item.uploaderName || 'Video Channel',
        duration: item.duration || 300,
        thumbnail: item.thumbnail || '',
        streamUrl: `/api/media/piped-video/${encodeURIComponent(vidId)}`,
        embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(vidId)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
        source: 'Piped Cinema',
      });
    }
  } catch {
    // fallback to Invidious video search
  }

  if (videos.length === 0) {
    try {
      const invItems = await Promise.any(
        INVIDIOUS_MIRRORS.map(async (mirror) => {
          const r = await fetchWithTimeout(
            `${mirror}/api/v1/search?q=${encodeURIComponent(q)}&type=video`,
            {},
            3800
          );
          if (!r.ok) throw new Error('invidious vid non-ok');
          const list = (await r.json()) as Array<{
            videoId?: string;
            title?: string;
            author?: string;
            lengthSeconds?: number;
            videoThumbnails?: Array<{ url?: string }>;
          }>;
          if (!Array.isArray(list) || list.length === 0) throw new Error('empty invidious vids');
          return list;
        })
      );
      for (const item of invItems.slice(0, 8)) {
        if (!item.videoId) continue;
        videos.push({
          id: `inv_vid_${item.videoId}`,
          title: item.title || q,
          channel: item.author || 'Video Mirror',
          duration: item.lengthSeconds || 300,
          thumbnail: item.videoThumbnails?.[0]?.url || '',
          streamUrl: `/api/media/piped-video/${encodeURIComponent(item.videoId)}`,
          embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(item.videoId)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
          source: 'Invidious Cinema',
        });
      }
    } catch {
      // ignore
    }
  }

  // 2. Internet Archive Public Video Search
  try {
    const iaUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      `(${q}) AND mediatype:movies`
    )}&fl[]=identifier,title,creator&rows=6&output=json`;
    const iaRes = await fetchWithTimeout(iaUrl, {}, 3800);
    if (iaRes.ok) {
      const iaJson = (await iaRes.json()) as {
        response?: { docs?: Array<{ identifier: string; title?: string; creator?: string | string[] }> };
      };
      for (const doc of iaJson.response?.docs || []) {
        videos.push({
          id: `ia_vid_${doc.identifier}`,
          title: doc.title || doc.identifier,
          channel: Array.isArray(doc.creator) ? doc.creator[0] : doc.creator || 'Internet Archive',
          duration: 360,
          thumbnail: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
          streamUrl: `/api/media/ia-video/${encodeURIComponent(doc.identifier)}`,
          embedUrl: `https://archive.org/embed/${encodeURIComponent(doc.identifier)}`,
          source: 'Archive Cinema',
        });
      }
    }
  } catch {
    // ignore
  }

  res.json({ videos });
});

app.get('/api/media/piped-video/:videoId', async (req: Request, res: Response) => {
  const videoId = req.params.videoId;
  if (!SAFE_MEDIA_PARAM_RE.test(videoId)) {
    res.status(400).json({ error: 'Invalid video ID.' });
    return;
  }
  try {
    const resolved = await resolveStreamForVideoId(videoId, 'video');
    if (resolved) {
      const headers: Record<string, string> = {};
      if (req.headers.range) headers['Range'] = req.headers.range;
      const upstream = await fetchSafeExternal(resolved.url, { headers }, 9000);
      if (upstream.ok || upstream.status === 206) {
        applyMediaCorsHeaders(res);
        res.status(upstream.status);
        res.setHeader('Content-Type', resolved.mimeType || 'video/mp4');
        const cr = upstream.headers.get('content-range');
        if (cr) res.setHeader('Content-Range', cr);
        const cl = upstream.headers.get('content-length');
        if (cl) res.setHeader('Content-Length', cl);
        res.setHeader('Accept-Ranges', 'bytes');
        if (upstream.body) {
          const reader = upstream.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(Buffer.from(value));
          }
          res.end();
          return;
        }
      }
    }
  } catch {
    // fall through
  }
  res.status(502).json({ error: 'Video stream unavailable.' });
});

app.get('/api/media/ia-video/:identifier', async (req: Request, res: Response) => {
  const id = req.params.identifier;
  if (!SAFE_MEDIA_PARAM_RE.test(id)) {
    res.status(400).json({ error: 'Invalid archive identifier.' });
    return;
  }
  try {
    const metaRes = await fetchWithTimeout(`https://archive.org/metadata/${encodeURIComponent(id)}`, {}, 5000);
    if (!metaRes.ok) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const meta = (await metaRes.json()) as { files?: Array<{ name: string }> };
    const vid = meta.files?.find((f) => /\.(mp4|webm|ogv)$/i.test(f.name));
    if (!vid) {
      res.status(404).json({ error: 'No MP4/WebM file found' });
      return;
    }
    const fileUrl = `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(vid.name)}`;
    const headers: Record<string, string> = {};
    if (req.headers.range) headers['Range'] = req.headers.range;
    const upstream = await fetchSafeExternal(fileUrl, { headers }, 10000);
    applyMediaCorsHeaders(res);
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'video/mp4');
    const cr = upstream.headers.get('content-range');
    if (cr) res.setHeader('Content-Range', cr);
    const cl = upstream.headers.get('content-length');
    if (cl) res.setHeader('Content-Length', cl);
    res.setHeader('Accept-Ranges', 'bytes');
    if (upstream.body) {
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
    }
    res.end();
  } catch {
    res.status(502).json({ error: 'Archive video stream failed.' });
  }
});

async function handleExpressStreamRelay(req: Request, res: Response) {
  const rawUrl = String(req.query.url || '');
  if (!(await isSafeExternalUrlAsync(rawUrl))) {
    applyMediaCorsHeaders(res);
    res.status(400).json({ error: 'Invalid or unsafe stream URL.' });
    return;
  }
  try {
    const headers: Record<string, string> = {
      Accept: '*/*',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    };
    if (req.headers.range) headers['Range'] = req.headers.range;
    const parsedTarget = new URL(rawUrl);
    if (!parsedTarget.hostname.includes('drive.google.com')) {
      headers['Referer'] = `${parsedTarget.origin}/`;
    }
    const upstream = await fetchSafeExternal(rawUrl, { headers, method: req.method === 'HEAD' ? 'HEAD' : 'GET' }, 12000);
    applyMediaCorsHeaders(res);
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
    const cr = upstream.headers.get('content-range');
    if (cr) res.setHeader('Content-Range', cr);
    const cl = upstream.headers.get('content-length');
    if (cl) res.setHeader('Content-Length', cl);
    res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    if (req.method !== 'HEAD' && upstream.body) {
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
    }
    res.end();
  } catch {
    applyMediaCorsHeaders(res);
    res.status(502).json({ error: 'Stream proxy error.' });
  }
}

app.options('/api/stream', (_req: Request, res: Response) => {
  applyMediaCorsHeaders(res);
  res.status(204).end();
});
app.head('/api/stream', handleExpressStreamRelay);
app.get('/api/stream', handleExpressStreamRelay);
app.get('/api/media/stream-proxy', handleExpressStreamRelay);

async function queryLrclibAndOvh(
  title: string,
  artist: string
): Promise<{ syncedLyrics: string; plainLyrics: string; source: string } | null> {
  const cleanArtist =
    artist && artist.toLowerCase() !== 'local library' && artist.toLowerCase() !== 'unknown artist' ? artist : '';

  const candidateUrls: string[] = [];
  if (cleanArtist) {
    candidateUrls.push(
      `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(cleanArtist)}`,
      `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanArtist} ${title}`)}`
    );
  }
  candidateUrls.push(`https://lrclib.net/api/search?q=${encodeURIComponent(title)}`);

  for (const lrcUrl of candidateUrls) {
    try {
      const r = await fetchWithTimeout(lrcUrl, {}, 4500);
      if (r.ok) {
        const arr = (await r.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string }>;
        if (Array.isArray(arr) && arr.length > 0) {
          const hit = arr.find((x) => x.syncedLyrics) || arr.find((x) => x.plainLyrics);
          if (hit && (hit.syncedLyrics || hit.plainLyrics)) {
            return {
              syncedLyrics: hit.syncedLyrics || '',
              plainLyrics: hit.plainLyrics || '',
              source: 'LRCLIB',
            };
          }
        }
      }
    } catch {
      // try next endpoint
    }
  }

  if (cleanArtist) {
    try {
      const ovh = await fetchWithTimeout(
        `https://api.lyrics.ovh/v1/${encodeURIComponent(cleanArtist)}/${encodeURIComponent(title)}`,
        {},
        4000
      );
      if (ovh.ok) {
        const data = (await ovh.json()) as { lyrics?: string };
        if (data.lyrics) {
          return { syncedLyrics: '', plainLyrics: data.lyrics, source: 'Lyrics.ovh' };
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

app.get('/api/media/lyrics', async (req: Request, res: Response) => {
  const title = String(req.query.title || '').trim();
  const artist = String(req.query.artist || '').trim();
  const lang = String(req.query.lang || 'auto').trim();
  if (!title) {
    res.json({ syncedLyrics: '', plainLyrics: '', source: 'none' });
    return;
  }

  // 1. Direct LRCLIB + Lyrics.ovh lookup
  const direct = await queryLrclibAndOvh(title, artist);
  if (direct) {
    res.json(direct);
    return;
  }

  // 2. Harun AI multi-language (English, Amharic አማርኛ, Afaan Oromo) query cleaner & transliteration helper
  const ai = getGeminiClient();
  if (ai) {
    try {
      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Given this song metadata (title="${title}", artist="${artist}", languageHint="${lang}"), return ONLY a single JSON object {"title":"...","artist":"..."} with the official canonical song title and artist name (supporting English, Amharic/Ethiopic script or Latin transliteration, and Afaan Oromo). If unknown, clean up obvious typos or extra words.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          maxOutputTokens: 120,
        },
      });
      const raw = (resp.text || '').trim();
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as { title?: string; artist?: string };
        const aiTitle = (parsed.title || '').trim();
        const aiArtist = (parsed.artist || '').trim();
        if (aiTitle && (aiTitle.toLowerCase() !== title.toLowerCase() || aiArtist.toLowerCase() !== artist.toLowerCase())) {
          const retried = await queryLrclibAndOvh(aiTitle, aiArtist || artist);
          if (retried) {
            res.json({ ...retried, source: `${retried.source} (AI Normalized)` });
            return;
          }
        }
      }
    } catch {
      // ignore AI fallback failure
    }
  }

  res.json({ syncedLyrics: '', plainLyrics: '', source: 'none' });
});

async function queryCoverArtProviders(title: string, artist: string): Promise<{ artworkUrl: string; source: string } | null> {
  const cleanArtist =
    artist &&
    artist.toLowerCase() !== 'local library' &&
    artist.toLowerCase() !== 'unknown artist' &&
    artist.toLowerCase() !== 'local folder'
      ? artist
      : '';
  const term = cleanArtist ? `${cleanArtist} ${title}` : title;

  // 1. iTunes Search API (reliable 600x600 album art across global + Ethiopian catalogs)
  try {
    const itRes = await fetchWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=6`,
      {},
      4500
    );
    if (itRes.ok) {
      const itJson = (await itRes.json()) as {
        results?: Array<{ artworkUrl100?: string; artworkUrl60?: string }>;
      };
      const hit = itJson.results?.find((r) => r.artworkUrl100 || r.artworkUrl60);
      const rawArt = hit?.artworkUrl100 || hit?.artworkUrl60 || '';
      if (rawArt) {
        return {
          artworkUrl: rawArt.replace(/\/\d+x\d+bb\./i, '/600x600bb.'),
          source: 'iTunes',
        };
      }
    }
  } catch {
    // try Deezer
  }

  // 2. Deezer Public Search API
  try {
    const dzRes = await fetchWithTimeout(
      `https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=5`,
      {},
      4500
    );
    if (dzRes.ok) {
      const dzJson = (await dzRes.json()) as {
        data?: Array<{ album?: { cover_big?: string; cover_medium?: string }; artist?: { picture_big?: string } }>;
      };
      const hit = dzJson.data?.find((d) => d.album?.cover_big || d.album?.cover_medium || d.artist?.picture_big);
      const art = hit?.album?.cover_big || hit?.album?.cover_medium || hit?.artist?.picture_big || '';
      if (art) {
        return { artworkUrl: art, source: 'Deezer' };
      }
    }
  } catch {
    // try Audius
  }

  // 3. Audius Discovery Track Artwork
  try {
    const nodes = await getAudiusNodes();
    for (const node of nodes.slice(0, 2)) {
      const audRes = await fetchWithTimeout(
        `${node}/v1/tracks/search?query=${encodeURIComponent(term)}&app_name=HarunPersonalAssistant`,
        {},
        4000
      );
      if (audRes.ok) {
        const audJson = (await audRes.json()) as {
          data?: Array<{ artwork?: { '480x480'?: string; '150x150'?: string } }>;
        };
        const hit = audJson.data?.find((d) => d.artwork?.['480x480'] || d.artwork?.['150x150']);
        const art = hit?.artwork?.['480x480'] || hit?.artwork?.['150x150'] || '';
        if (art) {
          return { artworkUrl: art, source: 'Audius' };
        }
      }
    }
  } catch {
    // ignore
  }

  return null;
}

app.get('/api/media/artwork', async (req: Request, res: Response) => {
  const title = String(req.query.title || '').trim();
  const artist = String(req.query.artist || '').trim();
  const lang = String(req.query.lang || 'auto').trim();
  if (!title) {
    res.json({ artworkUrl: '', source: 'none' });
    return;
  }

  const direct = await queryCoverArtProviders(title, artist);
  if (direct) {
    res.json(direct);
    return;
  }

  // AI canonical query normalization fallback for noisy filenames / Amharic / Afaan Oromo tracks
  const ai = getGeminiClient();
  if (ai) {
    try {
      const raw = await callGeminiTextWithFallback(ai, {
        contents: `Given this song metadata (title="${title}", artist="${artist}", languageHint="${lang}"), return ONLY a JSON object {"title":"...","artist":"..."} with the official canonical song title and artist name so an album art search can match it.`,
        maxOutputTokens: 120,
      });
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as { title?: string; artist?: string };
        const aiTitle = (parsed.title || '').trim();
        const aiArtist = (parsed.artist || '').trim();
        if (aiTitle && (aiTitle.toLowerCase() !== title.toLowerCase() || aiArtist.toLowerCase() !== artist.toLowerCase())) {
          const retried = await queryCoverArtProviders(aiTitle, aiArtist || artist);
          if (retried) {
            res.json({ ...retried, source: `${retried.source} (AI Normalized)` });
            return;
          }
        }
      }
    } catch {
      // ignore AI fallback failure
    }
  }

  res.json({ artworkUrl: '', source: 'none' });
});

app.get('/api/media/artwork-proxy', async (req: Request, res: Response) => {
  const rawUrl = String(req.query.url || '').trim();
  if (!(await isSafeExternalUrlAsync(rawUrl))) {
    res.status(400).json({ error: 'Invalid artwork URL.' });
    return;
  }
  try {
    const upstream = await fetchSafeExternal(rawUrl, {}, 7000);
    if (!upstream.ok) {
      res.status(502).json({ error: 'Artwork fetch failed.' });
      return;
    }
    const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      res.status(415).json({ error: 'Upstream response is not an image.' });
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) {
      res.status(413).json({ error: 'Artwork image too large.' });
      return;
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  } catch {
    res.status(502).json({ error: 'Artwork proxy error.' });
  }
});

// Universal Stream & Social Media Link Resolver (matches /api/resolve.js Edge contract)
app.options('/api/resolve', (_req: Request, res: Response) => {
  applyMediaCorsHeaders(res);
  res.status(204).end();
});

async function handleUniversalResolve(rawUrl: string, res: Response) {
  applyMediaCorsHeaders(res);
  if (!rawUrl || !(await isSafeExternalUrlAsync(rawUrl))) {
    res.status(400).json({ error: 'Invalid or restricted external URL.' });
    return;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    res.status(400).json({ error: 'Malformed URL.' });
    return;
  }

  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

  // Direct file extensions
  if (/\.(mp4|webm|mov|m4v|mp3|m4a|ogg|wav|flac|aac|m3u8)(\?|#|$)/i.test(parsed.pathname)) {
    res.json({
      provider: 'direct',
      title: decodeURIComponent(parsed.pathname.split('/').pop() || 'Direct Media'),
      author: host,
      thumbnail: '',
      primaryStreamUrl: rawUrl,
      audioUrl: /\.(mp3|m4a|ogg|wav|flac|aac)(\?|#|$)/i.test(parsed.pathname) ? rawUrl : null,
      embedUrl: null,
      candidates: [{ url: rawUrl, quality: 'Direct', mimeType: rawUrl.includes('.m3u8') ? 'application/x-mpegURL' : 'video/mp4' }],
      originalUrl: rawUrl,
    });
    return;
  }

  // YouTube
  const ytMatch =
    rawUrl.match(/[?&]v=([a-zA-Z0-9_-]{6,20})/) ||
    rawUrl.match(/youtu\.be\/([a-zA-Z0-9_-]{6,20})/) ||
    rawUrl.match(/youtube\.com\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{6,20})/);
  if ((host.includes('youtube.com') || host === 'youtu.be') && ytMatch?.[1]) {
    const vid = ytMatch[1];
    const embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(vid)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
    let title = 'YouTube Media';
    let author = 'YouTube';
    let thumbnail = `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`;
    try {
      const oe = await fetchWithTimeout(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${vid}`)}&format=json`, {}, 3000);
      if (oe.ok) {
        const oj = (await oe.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
        title = oj.title || title;
        author = oj.author_name || author;
        thumbnail = oj.thumbnail_url || thumbnail;
      }
    } catch {
      // ignore
    }
    const audioResolved = await resolveStreamForVideoId(vid, 'audio').catch(() => null);
    res.json({
      provider: 'youtube',
      videoId: vid,
      title,
      author,
      thumbnail,
      primaryStreamUrl: `/api/media/piped-video/${encodeURIComponent(vid)}`,
      audioUrl: audioResolved?.url || `/api/media/piped-audio/${encodeURIComponent(vid)}`,
      embedUrl,
      candidates: [
        { url: `/api/media/piped-video/${encodeURIComponent(vid)}`, quality: 'HD Proxy', mimeType: 'video/mp4' },
      ],
      originalUrl: rawUrl,
    });
    return;
  }

  // Google Drive / Dropbox / Vimeo
  if (host.includes('drive.google.com')) {
    const m = rawUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) || rawUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (m?.[1]) {
      const id = m[1];
      res.json({
        provider: 'gdrive',
        title: 'Google Drive Video',
        author: 'Google Drive',
        thumbnail: '',
        primaryStreamUrl: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`,
        audioUrl: null,
        embedUrl: `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`,
        candidates: [{ url: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`, quality: 'Direct', mimeType: 'video/mp4' }],
        originalUrl: rawUrl,
      });
      return;
    }
  }
  if (host.includes('dropbox.com')) {
    const direct = new URL(rawUrl);
    direct.searchParams.set('raw', '1');
    direct.searchParams.delete('dl');
    res.json({
      provider: 'dropbox',
      title: 'Dropbox Media',
      author: 'Dropbox',
      thumbnail: '',
      primaryStreamUrl: direct.toString(),
      audioUrl: null,
      embedUrl: null,
      candidates: [{ url: direct.toString(), quality: 'Direct', mimeType: 'video/mp4' }],
      originalUrl: rawUrl,
    });
    return;
  }
  if (host.includes('vimeo.com')) {
    const vm = parsed.pathname.match(/\/(\d{6,12})/);
    if (vm?.[1]) {
      res.json({
        provider: 'vimeo',
        title: 'Vimeo Video',
        author: 'Vimeo',
        thumbnail: '',
        primaryStreamUrl: null,
        audioUrl: null,
        embedUrl: `https://player.vimeo.com/video/${vm[1]}?autoplay=1`,
        candidates: [],
        originalUrl: rawUrl,
      });
      return;
    }
  }

  // Social platforms via Cobalt + OpenGraph fallback
  for (const ep of ['https://api.cobalt.tools/', 'https://cobalt-api.kwiatekmiki.com/']) {
    try {
      const cRes = await fetchWithTimeout(
        ep,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ url: rawUrl, videoQuality: '720' }),
        },
        4500
      );
      if (cRes.ok) {
        const cj = (await cRes.json()) as { url?: string; picker?: Array<{ url?: string }> };
        const stream = cj.url || cj.picker?.[0]?.url;
        if (stream && (await isSafeExternalUrlAsync(stream))) {
          res.json({
            provider: host,
            title: 'Social Media Stream',
            author: host,
            thumbnail: '',
            primaryStreamUrl: stream,
            audioUrl: stream,
            embedUrl: null,
            candidates: [{ url: stream, quality: '720p', mimeType: 'video/mp4' }],
            originalUrl: rawUrl,
          });
          return;
        }
      }
    } catch {
      // try next
    }
  }

  // OpenGraph HTML extraction
  try {
    const pageRes = await fetchSafeExternal(rawUrl, { headers: { Accept: 'text/html' } }, 5000);
    if (pageRes.ok && (pageRes.headers.get('content-type') || '').includes('html')) {
      const html = (await pageRes.text()).slice(0, 120000);
      const ogVid = html.match(/<meta[^>]+property=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/i)?.[1]
        || html.match(/<video[^>]+src=["']([^"']+)["']/i)?.[1];
      const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] || host;
      const ogImg = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] || '';
      if (ogVid && (await isSafeExternalUrlAsync(ogVid))) {
        res.json({
          provider: host,
          title: ogTitle,
          author: host,
          thumbnail: ogImg,
          primaryStreamUrl: ogVid,
          audioUrl: null,
          embedUrl: null,
          candidates: [{ url: ogVid, quality: 'OpenGraph', mimeType: 'video/mp4' }],
          originalUrl: rawUrl,
        });
        return;
      }
    }
  } catch {
    // fallback
  }

  res.status(404).json({ error: 'Could not extract a direct stream from this link.', originalUrl: rawUrl });
}

app.get('/api/resolve', async (req: Request, res: Response) => {
  await handleUniversalResolve(String(req.query.url || '').trim(), res);
});

app.post('/api/resolve', async (req: Request, res: Response) => {
  await handleUniversalResolve(String((req.body as { url?: string })?.url || '').trim(), res);
});

// ================== FOR YOU & LIVE QUOTES ==================

app.get('/api/feed/for-you', async (req: Request, res: Response) => {
  const q = String(req.query.q || 'software engineering scholarship study').trim();
  const topic = String(req.query.topic || 'all').trim();

  const items: Array<{
    id: string;
    title: string;
    summary: string;
    url: string;
    source: string;
    category: string;
    publishedAt: string;
  }> = [];

  // 1. HackerNews Algolia
  if (topic === 'all' || topic === 'tech' || topic === 'finance') {
    try {
      const hnRes = await fetchWithTimeout(
        `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&hitsPerPage=8`,
        {},
        4000
      );
      if (hnRes.ok) {
        const hn = (await hnRes.json()) as {
          hits?: Array<{ objectID: string; title?: string; url?: string; author?: string; created_at?: string; points?: number }>;
        };
        for (const h of hn.hits || []) {
          if (!h.title) continue;
          items.push({
            id: `hn_${h.objectID}`,
            title: h.title,
            summary: `Community discussion (${h.points || 0} points) by ${h.author || 'contributor'}.`,
            url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
            source: 'Hacker News',
            category: 'Tech & Ideas',
            publishedAt: h.created_at || new Date().toISOString(),
          });
        }
      }
    } catch {
      // ignore
    }
  }

  // 2. Dev.to Articles
  if (topic === 'all' || topic === 'tech' || topic === 'study') {
    try {
      const tag = topic === 'study' ? 'productivity' : 'programming';
      const devRes = await fetchWithTimeout(`https://dev.to/api/articles?tag=${tag}&per_page=6`, {}, 4000);
      if (devRes.ok) {
        const articles = (await devRes.json()) as Array<{
          id: number;
          title: string;
          description: string;
          url: string;
          published_at: string;
        }>;
        for (const a of articles) {
          if (q && topic !== 'all' && !a.title.toLowerCase().includes(q.toLowerCase()) && q !== 'software engineering scholarship study') {
            // still include top matches
          }
          items.push({
            id: `dev_${a.id}`,
            title: a.title,
            summary: a.description || 'Developer essay and guide.',
            url: a.url,
            source: 'DEV Community',
            category: 'Engineering & Study',
            publishedAt: a.published_at,
          });
        }
      }
    } catch {
      // ignore
    }
  }

  // 3. Wikipedia East Africa / Ethiopia / Knowledge Search
  try {
    const wikiQuery = topic === 'ethiopia' ? `${q} Ethiopia East Africa` : q;
    const wikiRes = await fetchWithTimeout(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        wikiQuery
      )}&format=json&srlimit=5`,
      {},
      4000
    );
    if (wikiRes.ok) {
      const wJson = (await wikiRes.json()) as {
        query?: { search?: Array<{ pageid: number; title: string; snippet: string; timestamp: string }> };
      };
      for (const s of wJson.query?.search || []) {
        items.push({
          id: `wiki_${s.pageid}`,
          title: s.title,
          summary: s.snippet.replace(/<[^>]+>/g, ''),
          url: `https://en.wikipedia.org/?curid=${s.pageid}`,
          source: 'Knowledge Atlas',
          category: 'Research & Context',
          publishedAt: s.timestamp,
        });
      }
    }
  } catch {
    // ignore
  }

  res.json({ items });
});

// ================== NEURAL AMERICAN MALE TTS ENGINE (/api/tts) ==================

const EDGE_TTS_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_TTS_GEC_VERSION = '1-130.0.2849.68';
const ALLOWED_NEURAL_MALE_VOICES = [
  'en-US-AndrewMultilingualNeural',
  'en-US-GuyNeural',
  'en-US-ChristopherNeural',
];

function cleanSpruceSpeechText(raw: unknown): string {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_~>#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

function escapeSsmlXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function encodeWsClientFrame(text: string, opcode = 0x1): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  const mask = crypto.randomBytes(4);
  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ mask[i % 4];
  }
  return Buffer.concat([header, mask, masked]);
}

async function synthesizeEdgeNeuralNode(
  text: string,
  voice: string,
  rate: string,
  pitch: string
): Promise<Buffer | null> {
  const unixMs = BigInt(Date.now());
  let ticks = (unixMs + 11644473600000n) * 10000n;
  ticks -= ticks % 3000000000n;
  const secMsGec = crypto
    .createHash('sha256')
    .update(`${ticks.toString()}${EDGE_TTS_TOKEN}`)
    .digest('hex')
    .toUpperCase();

  const connId = crypto.randomUUID().replace(/-/g, '');
  const reqId = crypto.randomUUID().replace(/-/g, '');
  const wsPath =
    `/consumer/speech/synthesize/readaloud/edge/v1` +
    `?TrustedClientToken=${EDGE_TTS_TOKEN}` +
    `&Sec-MS-GEC=${secMsGec}` +
    `&Sec-MS-GEC-Version=${EDGE_TTS_GEC_VERSION}` +
    `&ConnectionId=${connId}`;

  return new Promise((resolve) => {
    let settled = false;
    const audioChunks: Buffer[] = [];
    let socket: tls.TLSSocket | null = null;
    let upgraded = false;
    let rxBuf = Buffer.alloc(0);
    let currentMsgOpcode = 0x1;
    let currentFragments: Buffer[] = [];

    const finish = (buf: Buffer | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket?.destroy();
      } catch {
        // ignore
      }
      resolve(buf && buf.length > 256 ? buf : null);
    };

    const timer = setTimeout(() => {
      finish(audioChunks.length > 0 ? Buffer.concat(audioChunks) : null);
    }, 5000);

    try {
      socket = tls.connect(
        {
          host: 'speech.platform.bing.com',
          port: 443,
          servername: 'speech.platform.bing.com',
        },
        () => {
          const wsKey = crypto.randomBytes(16).toString('base64');
          const reqHeaders = [
            `GET ${wsPath} HTTP/1.1`,
            'Host: speech.platform.bing.com',
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Key: ${wsKey}`,
            'Sec-WebSocket-Version: 13',
            'Origin: chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
            'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0',
            '',
            '',
          ].join('\r\n');
          socket?.write(reqHeaders);
        }
      );

      socket.on('data', (chunk: Buffer) => {
        rxBuf = Buffer.concat([rxBuf, chunk]);

        if (!upgraded) {
          const hdrEnd = rxBuf.indexOf('\r\n\r\n');
          if (hdrEnd === -1) return;
          const headerStr = rxBuf.subarray(0, hdrEnd).toString('utf8');
          if (!/^HTTP\/1\.[01]\s+101\b/i.test(headerStr)) {
            finish(null);
            return;
          }
          upgraded = true;
          rxBuf = rxBuf.subarray(hdrEnd + 4);

          const ts = new Date().toISOString();
          const cfgMsg =
            `X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
            JSON.stringify({
              context: {
                synthesis: {
                  audio: {
                    metadataoptions: {
                      sentenceBoundaryEnabled: 'false',
                      wordBoundaryEnabled: 'false',
                    },
                    outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
                  },
                },
              },
            });
          const ssml =
            `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>` +
            `<voice name='${voice}'>` +
            `<prosody rate='${rate}' pitch='${pitch}'>${escapeSsmlXml(text)}</prosody>` +
            `</voice></speak>`;
          const ssmlMsg =
            `X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}\r\nPath:ssml\r\n\r\n${ssml}`;

          socket?.write(encodeWsClientFrame(cfgMsg, 0x1));
          socket?.write(encodeWsClientFrame(ssmlMsg, 0x1));
        }

        while (rxBuf.length >= 2) {
          const b0 = rxBuf[0];
          const b1 = rxBuf[1];
          const fin = (b0 & 0x80) !== 0;
          const opcode = b0 & 0x0f;
          const masked = (b1 & 0x80) !== 0;
          let payloadLen = b1 & 0x7f;
          let offset = 2;

          if (payloadLen === 126) {
            if (rxBuf.length < 4) break;
            payloadLen = rxBuf.readUInt16BE(2);
            offset = 4;
          } else if (payloadLen === 127) {
            if (rxBuf.length < 10) break;
            payloadLen = Number(rxBuf.readBigUInt64BE(2));
            offset = 10;
          }

          const maskLen = masked ? 4 : 0;
          if (rxBuf.length < offset + maskLen + payloadLen) break;

          let payload = rxBuf.subarray(offset + maskLen, offset + maskLen + payloadLen);
          if (masked) {
            const mKey = rxBuf.subarray(offset, offset + 4);
            const unmasked = Buffer.allocUnsafe(payloadLen);
            for (let i = 0; i < payloadLen; i++) {
              unmasked[i] = payload[i] ^ mKey[i % 4];
            }
            payload = unmasked;
          }
          rxBuf = rxBuf.subarray(offset + maskLen + payloadLen);

          if (opcode === 0x8) {
            finish(audioChunks.length > 0 ? Buffer.concat(audioChunks) : null);
            return;
          }
          if (opcode === 0x9) {
            socket?.write(encodeWsClientFrame(payload.toString('utf8'), 0xa));
            continue;
          }
          if (opcode === 0xa) continue;

          if (opcode !== 0x0) {
            currentMsgOpcode = opcode;
            currentFragments = [payload];
          } else {
            currentFragments.push(payload);
          }

          if (!fin) continue;
          const fullPayload = currentFragments.length === 1 ? currentFragments[0] : Buffer.concat(currentFragments);
          currentFragments = [];

          if (currentMsgOpcode === 0x1) {
            const msgStr = fullPayload.toString('utf8');
            if (msgStr.includes('Path:turn.end')) {
              finish(audioChunks.length > 0 ? Buffer.concat(audioChunks) : null);
              return;
            }
          } else if (currentMsgOpcode === 0x2 && fullPayload.length >= 2) {
            const metaLen = fullPayload.readUInt16BE(0);
            const audioOffset = 2 + metaLen;
            if (audioOffset < fullPayload.length) {
              const hdrText = fullPayload.subarray(2, audioOffset).toString('utf8');
              if (hdrText.includes('Path:audio')) {
                audioChunks.push(fullPayload.subarray(audioOffset));
              }
            }
          }
        }
      });

      socket.on('error', () => finish(audioChunks.length > 0 ? Buffer.concat(audioChunks) : null));
      socket.on('close', () => finish(audioChunks.length > 0 ? Buffer.concat(audioChunks) : null));
    } catch {
      finish(null);
    }
  });
}

function splitTtsChunksNode(text: string, maxLen = 220): string[] {
  if (text.length <= maxLen) return [text];
  const sentences = text.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (!s) continue;
    if ((buf ? `${buf} ${s}` : s).length <= maxLen) {
      buf = buf ? `${buf} ${s}` : s;
    } else {
      if (buf) chunks.push(buf);
      if (s.length <= maxLen) {
        buf = s;
      } else {
        for (let i = 0; i < s.length; i += maxLen) {
          chunks.push(s.slice(i, i + maxLen));
        }
        buf = '';
      }
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

async function synthesizeNeuralMaleHttpNode(
  text: string,
  primaryVoice: string
): Promise<{ audio: Buffer; voiceName: string } | null> {
  const voiceMap: Record<string, Array<{ id: string; label: string }>> = {
    'en-US-AndrewMultilingualNeural': [
      { id: 'en_male_narration', label: 'Andrew Neural Male' },
      { id: 'en_us_006', label: 'Guy Neural Male' },
    ],
    'en-US-GuyNeural': [
      { id: 'en_us_006', label: 'Guy Neural Male' },
      { id: 'en_male_narration', label: 'Andrew Neural Male' },
    ],
    'en-US-ChristopherNeural': [
      { id: 'en_us_007', label: 'Christopher Neural Male' },
      { id: 'en_us_010', label: 'Confident Neural Male' },
    ],
  };

  const candidates = voiceMap[primaryVoice] || voiceMap['en-US-AndrewMultilingualNeural'];
  const chunks = splitTtsChunksNode(text, 220);

  for (const cand of candidates) {
    const parts: Buffer[] = [];
    let okAll = true;
    for (const chunk of chunks) {
      try {
        const res = await fetchWithTimeout(
          'https://tiktok-tts.weilnet.workers.dev/api/generation',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: chunk, voice: cand.id }),
          },
          4500
        );
        if (!res.ok) {
          okAll = false;
          break;
        }
        const json = (await res.json()) as { success?: boolean; data?: string };
        if (!json?.success || typeof json?.data !== 'string' || !json.data) {
          okAll = false;
          break;
        }
        const buf = Buffer.from(json.data, 'base64');
        if (buf.length < 128) {
          okAll = false;
          break;
        }
        parts.push(buf);
      } catch {
        okAll = false;
        break;
      }
    }
    if (okAll && parts.length > 0) {
      return { audio: Buffer.concat(parts), voiceName: cand.label };
    }
  }
  return null;
}

app.options('/api/tts', (_req: Request, res: Response) => {
  applyMediaCorsHeaders(res);
  res.status(204).end();
});

async function handleTtsRequest(req: Request, res: Response) {
  applyMediaCorsHeaders(res);
  const rawText = req.method === 'POST' ? req.body?.text : req.query.text;
  const rawVoice = String(req.method === 'POST' ? req.body?.voice || '' : req.query.voice || '').trim();
  const rawRate = String(req.method === 'POST' ? req.body?.rate || '' : req.query.rate || '').trim();
  const rawPitch = String(req.method === 'POST' ? req.body?.pitch || '' : req.query.pitch || '').trim();

  const text = cleanSpruceSpeechText(rawText);
  if (!text) {
    res.status(400).json({ error: 'No speakable text provided.' });
    return;
  }

  const primaryVoice = ALLOWED_NEURAL_MALE_VOICES.includes(rawVoice)
    ? rawVoice
    : ALLOWED_NEURAL_MALE_VOICES[0];
  const rate = /^[+-]?\d{1,2}%$/.test(rawRate) ? rawRate : '-4%';
  const pitch = /^[+-]?\d{1,2}Hz$/.test(rawPitch) ? rawPitch : '-2Hz';

  const edgeAudio = await synthesizeEdgeNeuralNode(text, primaryVoice, rate, pitch);
  if (edgeAudio && edgeAudio.length > 256) {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Spruce-Voice-Engine', 'neural-male');
    res.setHeader('X-Spruce-Voice-Name', primaryVoice);
    res.send(edgeAudio);
    return;
  }

  const fallback = await synthesizeNeuralMaleHttpNode(text, primaryVoice);
  if (fallback) {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Spruce-Voice-Engine', 'neural-male');
    res.setHeader('X-Spruce-Voice-Name', fallback.voiceName);
    res.send(fallback.audio);
    return;
  }

  res.status(503).json({ fallback: 'offline', error: 'Neural TTS temporarily unavailable.' });
}

app.get('/api/tts', (req: Request, res: Response) => {
  void handleTtsRequest(req, res);
});

app.post('/api/tts', express.json({ limit: '64kb' }), (req: Request, res: Response) => {
  void handleTtsRequest(req, res);
});

const AUTH_SYNC_HASH_RE = /^[a-f0-9]{64}$/i;
const AUTH_SYNC_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getServerSupabaseSyncConfig(): { url: string; key: string } | null {
  const url = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const key = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
  ).trim();
  if (!url || key.length < 16) return null;
  try {
    const parsed = new URL(url);
    const validProto =
      parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'));
    if (!validProto) return null;
    return { url, key };
  } catch {
    return null;
  }
}

function parseSyncEncryptedVault(raw: unknown): { iv: string; ciphertext: string; [key: string]: unknown } | null {
  if (!raw) return null;
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = stripDangerousKeys(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const rec = obj as Record<string, unknown>;
  if (
    typeof rec.iv !== 'string' ||
    rec.iv.length < 12 ||
    typeof rec.ciphertext !== 'string' ||
    rec.ciphertext.length < 32
  ) {
    return null;
  }
  return rec as { iv: string; ciphertext: string; [key: string]: unknown };
}

async function handleNodeAuthSyncLookup(
  sb: { url: string; key: string },
  hashRaw: string,
  res: Response
): Promise<void> {
  const hash = String(hashRaw || '').trim().toLowerCase();
  if (!AUTH_SYNC_HASH_RE.test(hash)) {
    res.status(400).json({ ok: false, error: 'Invalid lookup hash.' });
    return;
  }

  const queryUrl = `${sb.url}/rest/v1/harun_vault_sync?or=(email_hash.eq.${hash},username_hash.eq.${hash})&limit=1`;
  const resp = await fetchWithTimeout(
    queryUrl,
    {
      headers: {
        apikey: sb.key,
        Authorization: `Bearer ${sb.key}`,
      },
    },
    7000
  );

  if (!resp.ok) {
    res.status(502).json({ ok: false, error: 'Cloud sync query failed.' });
    return;
  }

  const rows = (await resp.json()) as Array<Record<string, unknown>>;
  if (!Array.isArray(rows) || rows.length === 0) {
    res.json({ ok: true, found: false });
    return;
  }

  const row = rows[0];
  const id = String(row.id || '');
  const salt = String(row.salt || '');
  const authVerifier = String(row.auth_verifier || '');
  if (!id || !salt || !authVerifier) {
    res.json({ ok: true, found: false });
    return;
  }

  res.json({
    ok: true,
    found: true,
    record: {
      id,
      fullName: String(row.full_name || 'Harun'),
      username: String(row.username || 'harun'),
      email: String(row.email || '').toLowerCase(),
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
    },
    encryptedVault: parseSyncEncryptedVault(row.encrypted_vault),
  });
}

app.get('/api/auth-sync', rateLimitAuth(30, 60_000), async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const sb = getServerSupabaseSyncConfig();
  if (!sb) {
    res.status(503).json({
      ok: false,
      configured: false,
      error: 'Cloud sync environment variables are not configured.',
    });
    return;
  }
  try {
    await handleNodeAuthSyncLookup(sb, String(req.query.hash || ''), res);
  } catch {
    res.status(502).json({ ok: false, error: 'Cloud sync service unavailable.' });
  }
});

app.post(
  '/api/auth-sync',
  rateLimitAuth(30, 60_000),
  express.json({ limit: '6mb' }),
  async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const sb = getServerSupabaseSyncConfig();
    if (!sb) {
      res.status(503).json({
        ok: false,
        configured: false,
        error: 'Cloud sync environment variables are not configured.',
      });
      return;
    }

    try {
      const body = stripDangerousKeys(req.body || {}) as Record<string, unknown>;
      if (body.action === 'lookup') {
        await handleNodeAuthSyncLookup(
          sb,
          String(body.hash || body.identifierHash || ''),
          res
        );
        return;
      }

      if (body.action !== 'upsert') {
        res.status(400).json({ ok: false, error: 'Unsupported auth-sync action.' });
        return;
      }

      const record = body.record as Record<string, unknown> | undefined;
      const previousAuthVerifier = String(body.previousAuthVerifier || '').trim();
      const encryptedVault = parseSyncEncryptedVault(body.encryptedVault);

      if (!record || typeof record !== 'object') {
        res.status(400).json({ ok: false, error: 'Missing account record.' });
        return;
      }

      for (const forbidden of ['password', 'masterPassword', 'pin', 'recoveryWords']) {
        if (forbidden in record || forbidden in body) {
          res.status(400).json({ ok: false, error: 'Plaintext credentials are not accepted.' });
          return;
        }
      }

      if (!encryptedVault) {
        res.status(400).json({ ok: false, error: 'A valid AES-256-GCM encrypted vault is required.' });
        return;
      }

      const id = String(record.id || '').trim();
      const email = String(record.email || '').trim().toLowerCase();
      const username = String(record.username || '').trim();
      const salt = String(record.salt || '').trim();
      const authVerifier = String(record.authVerifier || '').trim();

      if (
        !SAFE_ID_RE.test(id) ||
        !AUTH_SYNC_EMAIL_RE.test(email) ||
        username.length < 2 ||
        username.length > 48 ||
        salt.length < 16 ||
        authVerifier.length < 32
      ) {
        res.status(400).json({ ok: false, error: 'Invalid zero-trust credential record.' });
        return;
      }

      const emailHash = crypto.createHash('sha256').update(email).digest('hex');
      const usernameHash = crypto.createHash('sha256').update(username.toLowerCase()).digest('hex');

      const existingByIdRes = await fetchWithTimeout(
        `${sb.url}/rest/v1/harun_vault_sync?id=eq.${encodeURIComponent(id)}&select=id,auth_verifier&limit=1`,
        {
          headers: {
            apikey: sb.key,
            Authorization: `Bearer ${sb.key}`,
          },
        },
        6000
      );

      if (existingByIdRes.ok) {
        const existingRows = (await existingByIdRes.json()) as Array<{ id?: string; auth_verifier?: string }>;
        if (Array.isArray(existingRows) && existingRows.length > 0) {
          const storedVerifier = String(existingRows[0].auth_verifier || '');
          const matchesCurrent = safeTimingEqual(storedVerifier, authVerifier);
          const matchesPrevious = Boolean(
            previousAuthVerifier && safeTimingEqual(storedVerifier, previousAuthVerifier)
          );
          if (!matchesCurrent && !matchesPrevious) {
            res.status(403).json({ ok: false, error: 'Credential verification failed for cloud update.' });
            return;
          }
        } else {
          const collisionRes = await fetchWithTimeout(
            `${sb.url}/rest/v1/harun_vault_sync?or=(email_hash.eq.${emailHash},username_hash.eq.${usernameHash})&select=id&limit=1`,
            {
              headers: {
                apikey: sb.key,
                Authorization: `Bearer ${sb.key}`,
              },
            },
            6000
          );
          if (collisionRes.ok) {
            const collisionRows = (await collisionRes.json()) as Array<{ id?: string }>;
            if (Array.isArray(collisionRows) && collisionRows.length > 0 && collisionRows[0].id !== id) {
              res.status(409).json({ ok: false, error: 'Account identifier already registered in cloud sync.' });
              return;
            }
          }
        }
      }

      const upsertRes = await fetchWithTimeout(
        `${sb.url}/rest/v1/harun_vault_sync?on_conflict=id`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: sb.key,
            Authorization: `Bearer ${sb.key}`,
            Prefer: 'resolution=merge-duplicates,return=minimal',
          },
          body: JSON.stringify({
            id,
            email_hash: emailHash,
            username_hash: usernameHash,
            full_name: String(record.fullName || 'Harun').slice(0, 100),
            username,
            email,
            role: record.role === 'member' ? 'member' : 'owner',
            status:
              record.status === 'pending' || record.status === 'rejected' || record.status === 'suspended'
                ? record.status
                : 'approved',
            salt,
            auth_verifier: authVerifier,
            recovery_key_hash: String(record.recoveryKeyHash || ''),
            pin_hash: String(record.pinHash || ''),
            sec_q1: String(record.secQ1 || '').slice(0, 200),
            sec_a1_hash: String(record.secA1Hash || ''),
            sec_q2: String(record.secQ2 || '').slice(0, 200),
            sec_a2_hash: String(record.secA2Hash || ''),
            storage_quota_mb: Number(record.storageQuotaMb || 1024),
            created_at: String(record.createdAt || new Date().toISOString()),
            encrypted_vault: encryptedVault,
            updated_at: new Date().toISOString(),
          }),
        },
        8000
      );

      if (!upsertRes.ok) {
        res.status(502).json({ ok: false, error: 'Cloud sync write failed.' });
        return;
      }

      res.json({ ok: true, synced: true });
    } catch {
      res.status(502).json({ ok: false, error: 'Cloud sync service unavailable.' });
    }
  }
);

app.get('/api/quotes/live', async (_req: Request, res: Response) => {
  try {
    const r = await fetchWithTimeout('https://dummyjson.com/quotes?limit=15', {}, 4000);
    if (r.ok) {
      const j = (await r.json()) as { quotes?: Array<{ id: number; quote: string; author: string }> };
      res.json({
        quotes: (j.quotes || []).map((q) => ({
          id: `live_${q.id}`,
          text: q.quote,
          author: q.author,
          lang: 'en',
        })),
      });
      return;
    }
  } catch {
    // fallback
  }
  res.json({ quotes: [] });
});

// ================== FOOTBALL MATCHDAY HUB (/api/sports) ==================

const SPORTS_LEAGUES: Record<string, { name: string; espnSlug: string | null }> = {
  'eng.1': { name: 'Premier League', espnSlug: 'eng.1' },
  'esp.1': { name: 'La Liga', espnSlug: 'esp.1' },
  'uefa.champions': { name: 'UEFA Champions League', espnSlug: 'uefa.champions' },
  'eth.1': { name: 'Ethiopian Premier League', espnSlug: null },
  intl: { name: 'International Tournaments', espnSlug: 'caf.nations' },
};
const SAFE_SPORTS_EVENT_RE = /^[a-zA-Z0-9_-]{1,32}$/;

async function fetchSportsJsonNode(url: string, timeoutMs = 6000): Promise<any | null> {
  try {
    const r = await fetchWithTimeout(url, {}, timeoutMs);
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

function mapNodeEspnEvent(ev: any, leagueKey: string, fallbackLeagueName: string) {
  const comp = ev?.competitions?.[0];
  const competitors: any[] = comp?.competitors || [];
  const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0] || {};
  const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1] || {};
  const state = ev?.status?.type?.state || 'pre';
  const status = state === 'in' ? 'live' : state === 'post' ? 'finished' : 'upcoming';
  return {
    id: String(ev?.id || ''),
    league: leagueKey,
    leagueName: fallbackLeagueName,
    espnSlug: ev?._espnSlug || leagueKey,
    status,
    statusText: String(
      ev?.status?.type?.shortDetail || ev?.status?.type?.description || (status === 'upcoming' ? 'Scheduled' : 'FT')
    ),
    clockDisplay: String(ev?.status?.displayClock || ''),
    startTimeIso: String(ev?.date || ''),
    venue: String(comp?.venue?.fullName || ''),
    home: {
      id: String(homeComp?.team?.id || ''),
      name: String(homeComp?.team?.displayName || homeComp?.team?.name || 'Home'),
      shortName: String(homeComp?.team?.abbreviation || homeComp?.team?.shortDisplayName || 'HOM'),
      badge: String(homeComp?.team?.logo || homeComp?.team?.logos?.[0]?.href || ''),
      score: status === 'upcoming' ? '' : String(homeComp?.score ?? '0'),
    },
    away: {
      id: String(awayComp?.team?.id || ''),
      name: String(awayComp?.team?.displayName || awayComp?.team?.name || 'Away'),
      shortName: String(awayComp?.team?.abbreviation || awayComp?.team?.shortDisplayName || 'AWY'),
      badge: String(awayComp?.team?.logo || awayComp?.team?.logos?.[0]?.href || ''),
      score: status === 'upcoming' ? '' : String(awayComp?.score ?? '0'),
    },
    source: 'ESPN',
  };
}

function mapNodeSdbEvent(ev: any, leagueKey: string, leagueName: string) {
  const rawStatus = String(ev?.strStatus || '').toLowerCase();
  const hasScore = ev?.intHomeScore !== null && ev?.intHomeScore !== undefined && ev?.intHomeScore !== '';
  let status = 'upcoming';
  if (rawStatus.includes('match finished') || rawStatus === 'ft' || rawStatus === 'aet' || (hasScore && !rawStatus.includes('not'))) {
    status = 'finished';
  }
  if (rawStatus.includes('live') || rawStatus.includes('1h') || rawStatus.includes('2h') || rawStatus.includes('ht')) {
    status = 'live';
  }
  const iso = ev?.strTimestamp
    ? String(ev.strTimestamp).endsWith('Z')
      ? ev.strTimestamp
      : `${ev.strTimestamp}Z`
    : ev?.dateEvent
      ? `${ev.dateEvent}T${ev.strTime || '15:00:00'}Z`
      : '';
  return {
    id: String(ev?.idEvent || ''),
    league: leagueKey,
    leagueName,
    status,
    statusText: String(ev?.strStatus || (status === 'finished' ? 'FT' : 'Scheduled')),
    clockDisplay: String(ev?.strProgress || ''),
    startTimeIso: iso,
    venue: String(ev?.strVenue || ev?.strCity || ''),
    home: {
      id: String(ev?.idHomeTeam || ''),
      name: String(ev?.strHomeTeam || 'Home'),
      shortName: String(ev?.strHomeTeam || 'HOM').slice(0, 3).toUpperCase(),
      badge: String(ev?.strHomeTeamBadge || ''),
      score: status === 'upcoming' ? '' : String(ev?.intHomeScore ?? '0'),
    },
    away: {
      id: String(ev?.idAwayTeam || ''),
      name: String(ev?.strAwayTeam || 'Away'),
      shortName: String(ev?.strAwayTeam || 'AWY').slice(0, 3).toUpperCase(),
      badge: String(ev?.strAwayTeamBadge || ''),
      score: status === 'upcoming' ? '' : String(ev?.intAwayScore ?? '0'),
    },
    source: 'TheSportsDB',
  };
}

function buildNodeStatMap(statsArr: any[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const s of statsArr || []) {
    if (s?.name) map.set(s.name, String(s.displayValue ?? s.value ?? '0'));
  }
  return map;
}

function estimateNodeXg(map: Map<string, string>, goalsFallback = 0): string {
  const rawXg = map.get('expectedGoals');
  if (rawXg !== undefined && rawXg !== '') return String(rawXg);
  const onTarget = Number(map.get('shotsOnTarget') || 0);
  const totalShots = Number(map.get('totalShots') || 0);
  const blocked = Number(map.get('blockedShots') || 0);
  const pkGoals = Number(map.get('penaltyKickGoals') || 0);
  if (totalShots === 0 && onTarget === 0) {
    return goalsFallback > 0 ? (goalsFallback * 0.85).toFixed(2) : '0.00';
  }
  const offTarget = Math.max(0, totalShots - onTarget - blocked);
  const val = onTarget * 0.31 + offTarget * 0.06 + blocked * 0.04 + pkGoals * 0.76;
  return val.toFixed(2);
}

function formatNodePassAcc(map: Map<string, string>): string {
  const acc = Number(map.get('accuratePasses') || 0);
  const tot = Number(map.get('totalPasses') || 0);
  if (tot > 0) return `${Math.round((acc / tot) * 100)}%`;
  const pct = Number(map.get('passPct') || 0);
  if (pct > 0 && pct <= 1) return `${Math.round(pct * 100)}%`;
  if (pct > 1) return `${Math.round(pct)}%`;
  return '—';
}

app.get('/api/sports', async (req: Request, res: Response) => {
  const action = String(req.query.action || 'scoreboard');
  const league = String(req.query.league || 'eng.1');
  const eventId = String(req.query.eventId || '');
  const espnSlug = String(req.query.espnSlug || '');

  const meta = SPORTS_LEAGUES[league];
  if (!meta) {
    res.status(400).json({ ok: false, error: 'Unsupported league.' });
    return;
  }

  try {
    if (action === 'scoreboard') {
      res.setHeader('Cache-Control', 'public, max-age=30');
      if (league === 'eth.1') {
        const [nextJson, pastJson] = await Promise.all([
          fetchSportsJsonNode('https://www.thesportsdb.com/api/v1/json/123/eventsnextleague.php?id=4959'),
          fetchSportsJsonNode('https://www.thesportsdb.com/api/v1/json/123/eventspastleague.php?id=4959'),
        ]);
        const seen = new Set<string>();
        const merged: any[] = [];
        for (const ev of [...(nextJson?.events || []), ...(pastJson?.events || [])]) {
          const m = mapNodeSdbEvent(ev, league, meta.name);
          if (m.id && !seen.has(m.id)) {
            seen.add(m.id);
            merged.push(m);
          }
        }
        res.json({ ok: true, league, matches: merged.slice(0, 20) });
        return;
      }

      if (league === 'intl') {
        const slugs = ['caf.nations', 'fifa.world', 'fifa.friendly'];
        const results = await Promise.all(
          slugs.map((slug) =>
            fetchSportsJsonNode(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard`).then(
              (json) => ({ slug, json })
            )
          )
        );
        const matches: any[] = [];
        for (const { slug, json } of results) {
          const leagueLabel = String(json?.leagues?.[0]?.name || meta.name);
          for (const ev of json?.events || []) {
            ev._espnSlug = slug;
            matches.push(mapNodeEspnEvent(ev, league, leagueLabel));
          }
        }
        res.json({ ok: true, league, matches: matches.slice(0, 20) });
        return;
      }

      const json = await fetchSportsJsonNode(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/${meta.espnSlug}/scoreboard`
      );
      const matches = (Array.isArray(json?.events) ? json.events : []).map((ev: any) => {
        ev._espnSlug = meta.espnSlug;
        return mapNodeEspnEvent(ev, league, meta.name);
      });
      res.json({ ok: true, league, matches });
      return;
    }

    if (action === 'standings') {
      res.setHeader('Cache-Control', 'public, max-age=120');
      if (league === 'eth.1') {
        let tableJson = await fetchSportsJsonNode(
          'https://www.thesportsdb.com/api/v1/json/123/lookuptable.php?l=4959&s=2026-2027'
        );
        if (!Array.isArray(tableJson?.table) || tableJson.table.length === 0) {
          tableJson = await fetchSportsJsonNode(
            'https://www.thesportsdb.com/api/v1/json/123/lookuptable.php?l=4959&s=2025-2026'
          );
        }
        const standings = (Array.isArray(tableJson?.table) ? tableJson.table : []).map((r: any, idx: number) => ({
          rank: Number(r.intRank || idx + 1),
          teamId: String(r.idTeam || ''),
          teamName: String(r.strTeam || 'Club'),
          badge: String(r.strBadge || ''),
          played: Number(r.intPlayed || 0),
          won: Number(r.intWin || 0),
          drawn: Number(r.intDraw || 0),
          lost: Number(r.intLoss || 0),
          gd: Number(r.intGoalDifference || 0),
          points: Number(r.intPoints || 0),
          form: String(r.strForm || ''),
          group: String(r.strGroup || ''),
          note: String(r.strDescription || ''),
        }));
        res.json({ ok: true, league, standings });
        return;
      }

      const slug = league === 'intl' ? 'caf.nations' : meta.espnSlug;
      const json = await fetchSportsJsonNode(`https://site.api.espn.com/apis/v2/sports/soccer/${slug}/standings`);
      const groups: any[] = Array.isArray(json?.children) ? json.children : [];
      const standings: any[] = [];
      for (const g of groups) {
        const gName = groups.length > 1 ? String(g.name || '') : '';
        const gEntries: any[] = Array.isArray(g?.standings?.entries) ? g.standings.entries : [];
        for (let i = 0; i < gEntries.length; i += 1) {
          const e = gEntries[i];
          const statMap = new Map<string, any>();
          for (const s of e?.stats || []) statMap.set(s.name, s);
          standings.push({
            rank: Number(statMap.get('rank')?.value ?? i + 1),
            teamId: String(e?.team?.id || ''),
            teamName: String(e?.team?.displayName || e?.team?.name || 'Club'),
            badge: String(e?.team?.logos?.[0]?.href || ''),
            played: Number(statMap.get('gamesPlayed')?.value ?? 0),
            won: Number(statMap.get('wins')?.value ?? 0),
            drawn: Number(statMap.get('ties')?.value ?? 0),
            lost: Number(statMap.get('losses')?.value ?? 0),
            gd: Number(statMap.get('pointDifferential')?.value ?? 0),
            points: Number(statMap.get('points')?.value ?? 0),
            form: '',
            group: gName,
            note: String(e?.note?.description || ''),
          });
        }
      }
      res.json({ ok: true, league, standings });
      return;
    }

    if (action === 'summary') {
      if (!SAFE_SPORTS_EVENT_RE.test(eventId)) {
        res.status(400).json({ ok: false, error: 'Invalid eventId.' });
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=30');

      if (league === 'eth.1') {
        const [evJson, statsJson, lineupsJson, tlJson] = await Promise.all([
          fetchSportsJsonNode(`https://www.thesportsdb.com/api/v1/json/123/lookupevent.php?id=${encodeURIComponent(eventId)}`),
          fetchSportsJsonNode(`https://www.thesportsdb.com/api/v1/json/123/lookupeventstats.php?id=${encodeURIComponent(eventId)}`),
          fetchSportsJsonNode(`https://www.thesportsdb.com/api/v1/json/123/lookuplineup.php?id=${encodeURIComponent(eventId)}`),
          fetchSportsJsonNode(`https://www.thesportsdb.com/api/v1/json/123/lookuptimeline.php?id=${encodeURIComponent(eventId)}`),
        ]);
        const ev = evJson?.events?.[0];
        const statRows: any[] = Array.isArray(statsJson?.eventstats) ? statsJson.eventstats : [];
        const findSdb = (n: string) => statRows.find((s) => String(s.strStat || '').toLowerCase().includes(n));
        const poss = findSdb('possession');
        const sot = findSdb('shots on');
        const shots = findSdb('total shots');
        const passes = findSdb('passes');
        const corners = findSdb('corner');
        const fouls = findSdb('foul');
        const lineups: any[] = Array.isArray(lineupsJson?.lineup) ? lineupsJson.lineup : [];
        const splitLineup = (teamName: string) => {
          const items = lineups.filter((l) => l.strTeam === teamName);
          return {
            teamName,
            formation: String(items[0]?.strFormation || '4-3-3'),
            starters: items
              .filter((l) => l.strSubstitute !== 'Yes')
              .map((l) => ({
                name: String(l.strPlayer || ''),
                position: String(l.strPositionShort || l.strPosition || ''),
                jersey: String(l.intSquadNumber || ''),
              })),
            bench: items
              .filter((l) => l.strSubstitute === 'Yes')
              .map((l) => ({
                name: String(l.strPlayer || ''),
                position: String(l.strPositionShort || l.strPosition || ''),
                jersey: String(l.intSquadNumber || ''),
              })),
          };
        };
        const timeline: any[] = Array.isArray(tlJson?.timeline) ? tlJson.timeline : [];
        res.json({
          ok: true,
          summary: {
            eventId,
            hasLiveStats: statRows.length > 0,
            stats: {
              possessionHome: Number(poss?.intHome || 50),
              possessionAway: Number(poss?.intAway || 50),
              shotsOnTargetHome: String(sot?.intHome ?? '—'),
              shotsOnTargetAway: String(sot?.intAway ?? '—'),
              totalShotsHome: String(shots?.intHome ?? '—'),
              totalShotsAway: String(shots?.intAway ?? '—'),
              xgHome: sot ? (Number(sot.intHome || 0) * 0.31).toFixed(2) : '—',
              xgAway: sot ? (Number(sot.intAway || 0) * 0.31).toFixed(2) : '—',
              passAccuracyHome: passes ? `${passes.intHome}%` : '—',
              passAccuracyAway: passes ? `${passes.intAway}%` : '—',
              cornersHome: String(corners?.intHome ?? '—'),
              cornersAway: String(corners?.intAway ?? '—'),
              foulsHome: String(fouls?.intHome ?? '—'),
              foulsAway: String(fouls?.intAway ?? '—'),
            },
            lineups: [
              splitLineup(String(ev?.strHomeTeam || 'Home')),
              splitLineup(String(ev?.strAwayTeam || 'Away')),
            ],
            headToHead: [],
            keyEvents: timeline.slice(0, 12).map((t) => ({
              minute: String(t.intTime || ''),
              type: String(t.strTimeline || ''),
              text: `${t.strTimelineDetail || ''} ${t.strPlayer || ''}`.trim(),
              teamName: String(t.strTeam || ''),
            })),
          },
        });
        return;
      }

      const slug = espnSlug && /^[a-z0-9.]+$/i.test(espnSlug) ? espnSlug : meta.espnSlug || 'eng.1';
      const sum = await fetchSportsJsonNode(
        `https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/summary?event=${encodeURIComponent(eventId)}`
      );
      if (!sum) {
        res.status(404).json({ ok: false, error: 'Match summary unavailable.' });
        return;
      }

      const comp = sum?.header?.competitions?.[0];
      const competitors: any[] = comp?.competitors || [];
      const homeComp = competitors.find((c) => c.homeAway === 'home') || competitors[0];
      const awayComp = competitors.find((c) => c.homeAway === 'away') || competitors[1];
      const homeId = String(homeComp?.team?.id || '');
      const boxTeams: any[] = Array.isArray(sum.boxscore?.teams) ? sum.boxscore.teams : [];
      const homeBox = boxTeams.find((t) => String(t.team?.id) === homeId) || boxTeams[0];
      const awayBox = boxTeams.find((t) => String(t.team?.id) !== String(homeBox?.team?.id)) || boxTeams[1];
      const hMap = buildNodeStatMap(homeBox?.statistics);
      const aMap = buildNodeStatMap(awayBox?.statistics);
      const hasStats = hMap.has('possessionPct') || hMap.has('shotsOnTarget') || hMap.has('totalShots');
      const hPoss = Number(hMap.get('possessionPct') ?? 50);
      const aPoss = Number(aMap.get('possessionPct') ?? 100 - hPoss);

      const lineups = (Array.isArray(sum.rosters) ? sum.rosters : []).map((r: any) => {
        const players: any[] = Array.isArray(r.roster) ? r.roster : [];
        return {
          teamName: String(r.team?.displayName || 'Team'),
          formation: String(r.formation || '4-3-3'),
          starters: players
            .filter((p) => p.starter)
            .map((p) => ({
              name: String(p.athlete?.displayName || ''),
              position: String(p.position?.abbreviation || ''),
              jersey: String(p.jersey || ''),
            })),
          bench: players
            .filter((p) => !p.starter)
            .slice(0, 9)
            .map((p) => ({
              name: String(p.athlete?.displayName || ''),
              position: String(p.position?.abbreviation || ''),
              jersey: String(p.jersey || ''),
            })),
        };
      });

      const h2hEvents: any[] = [];
      for (const grp of sum.headToHeadGames || []) {
        for (const ev of grp?.events || []) {
          const c0 = ev?.competitors?.[0];
          const c1 = ev?.competitors?.[1];
          if (!c0 || !c1) continue;
          const hm = ev.competitors.find((c: any) => c.homeAway === 'home') || c0;
          const aw = ev.competitors.find((c: any) => c.homeAway === 'away') || c1;
          h2hEvents.push({
            date: String(ev.date || '').slice(0, 10),
            competition: String(ev.competitionName || ''),
            homeTeam: String(hm.team?.displayName || ''),
            homeScore: String(hm.score ?? '0'),
            awayTeam: String(aw.team?.displayName || ''),
            awayScore: String(aw.score ?? '0'),
          });
        }
      }

      const keyEvents = (Array.isArray(sum.keyEvents) ? sum.keyEvents : [])
        .filter((k: any) => {
          const t = String(k.type?.type || '').toLowerCase();
          return t.includes('goal') || t.includes('card') || k.scoringPlay;
        })
        .slice(0, 14)
        .map((k: any) => ({
          minute: String(k.clock?.displayValue || ''),
          type: String(k.type?.text || k.type?.type || 'Event'),
          text: String(k.shortText || k.text || ''),
          teamName: String(k.team?.displayName || ''),
        }));

      res.json({
        ok: true,
        summary: {
          eventId,
          hasLiveStats: hasStats,
          stats: {
            possessionHome: Number.isFinite(hPoss) ? hPoss : 50,
            possessionAway: Number.isFinite(aPoss) ? aPoss : 50,
            shotsOnTargetHome: String(hMap.get('shotsOnTarget') ?? '—'),
            shotsOnTargetAway: String(aMap.get('shotsOnTarget') ?? '—'),
            totalShotsHome: String(hMap.get('totalShots') ?? '—'),
            totalShotsAway: String(aMap.get('totalShots') ?? '—'),
            xgHome: hasStats ? estimateNodeXg(hMap, Number(homeComp?.score || 0)) : '—',
            xgAway: hasStats ? estimateNodeXg(aMap, Number(awayComp?.score || 0)) : '—',
            passAccuracyHome: hasStats ? formatNodePassAcc(hMap) : '—',
            passAccuracyAway: hasStats ? formatNodePassAcc(aMap) : '—',
            cornersHome: String(hMap.get('wonCorners') ?? '—'),
            cornersAway: String(aMap.get('wonCorners') ?? '—'),
            foulsHome: String(hMap.get('foulsCommitted') ?? '—'),
            foulsAway: String(aMap.get('foulsCommitted') ?? '—'),
          },
          lineups,
          headToHead: h2hEvents.slice(0, 5),
          keyEvents,
        },
      });
      return;
    }

    res.status(400).json({ ok: false, error: 'Unsupported sports action.' });
  } catch {
    res.status(502).json({ ok: false, error: 'Sports data feed temporarily unavailable.' });
  }
});

// ================== START SERVER + VITE MIDDLEWARE ==================

const NO_HMR_VITE_CLIENT_JS = `
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay extends HTMLElement {}
`;

async function startServer() {
  const httpServer = http.createServer(app);
  const hmrDisabled = process.env.DISABLE_HMR === 'true';

  if (process.env.NODE_ENV !== 'production') {
    if (hmrDisabled) {
      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(NO_HMR_VITE_CLIENT_JS);
      });
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : { server: httpServer },
        watch: hmrDisabled ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Harun Personal Assistant server running on port ${PORT}`);
  });
}

startServer();

