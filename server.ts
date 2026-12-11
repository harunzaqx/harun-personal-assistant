import express, { Request, Response } from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const VAULTS_DIR = path.join(DATA_DIR, 'vaults');
const REGISTRY_PATH = path.join(DATA_DIR, 'registry.json');

fs.mkdirSync(VAULTS_DIR, { recursive: true });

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

interface Registry {
  users: UserRecord[];
}

function readRegistry(): Registry {
  try {
    if (!fs.existsSync(REGISTRY_PATH)) {
      return { users: [] };
    }
    const raw = fs.readFileSync(REGISTRY_PATH, 'utf8');
    return JSON.parse(raw) as Registry;
  } catch {
    return { users: [] };
  }
}

function writeRegistry(reg: Registry): void {
  fs.writeFileSync(REGISTRY_PATH, JSON.stringify(reg, null, 2), 'utf8');
}

// Active session tokens (HMAC-like random token map in memory)
const sessionTokens = new Map<string, { userId: string; role: 'owner' | 'member'; expiresAt: number }>();

function issueToken(userId: string, role: 'owner' | 'member'): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessionTokens.set(token, { userId, role, expiresAt: Date.now() + 1000 * 60 * 60 * 12 });
  return token;
}

function verifyToken(req: Request): { userId: string; role: 'owner' | 'member' } | null {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return null;
  const token = auth.slice(7);
  const entry = sessionTokens.get(token);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    sessionTokens.delete(token);
    return null;
  }
  return { userId: entry.userId, role: entry.role };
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

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('172.16.') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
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

// ================== AUTH & ADMIN ROUTES ==================

app.get('/api/auth/bootstrap', (_req: Request, res: Response) => {
  const reg = readRegistry();
  const owner = reg.users.find((u) => u.role === 'owner');
  const pendingCount = reg.users.filter((u) => u.status === 'pending').length;
  res.json({
    hasOwner: Boolean(owner),
    pendingCount,
    totalUsers: reg.users.length,
  });
});

app.post('/api/auth/register', (req: Request, res: Response) => {
  const body = req.body as Partial<UserRecord>;
  if (!body.fullName || !body.username || !body.email || !body.salt || !body.authVerifier) {
    res.status(400).json({ error: 'Missing required registration fields.' });
    return;
  }

  const reg = readRegistry();
  const usernameLower = body.username.trim().toLowerCase();
  const emailLower = body.email.trim().toLowerCase();

  if (reg.users.some((u) => u.username.toLowerCase() === usernameLower || u.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'An account with this username or email already exists.' });
    return;
  }

  const hasOwner = reg.users.some((u) => u.role === 'owner');
  const isOwner = !hasOwner;

  const newUser: UserRecord = {
    id: crypto.randomUUID(),
    fullName: body.fullName.trim(),
    username: body.username.trim(),
    email: emailLower,
    role: isOwner ? 'owner' : 'member',
    status: isOwner ? 'approved' : 'pending',
    salt: body.salt,
    authVerifier: body.authVerifier,
    recoveryKeyHash: body.recoveryKeyHash || '',
    pinHash: body.pinHash || '',
    secQ1: body.secQ1 || 'Favorite place?',
    secA1Hash: body.secA1Hash || '',
    secQ2: body.secQ2 || 'Childhood dream?',
    secA2Hash: body.secA2Hash || '',
    noteToHarun: (body.noteToHarun || '').trim(),
    storageQuotaMb: isOwner ? 1024 : 250,
    failedAttempts: 0,
    lockedUntil: 0,
    createdAt: new Date().toISOString(),
    approvedAt: isOwner ? new Date().toISOString() : undefined,
  };

  reg.users.push(newUser);
  writeRegistry(reg);

  res.json({
    id: newUser.id,
    role: newUser.role,
    status: newUser.status,
    username: newUser.username,
    email: newUser.email,
    fullName: newUser.fullName,
    storageQuotaMb: newUser.storageQuotaMb,
    token: isOwner ? issueToken(newUser.id, newUser.role) : null,
  });
});

app.post('/api/auth/login-init', (req: Request, res: Response) => {
  const { identifier } = req.body as { identifier?: string };
  if (!identifier) {
    res.status(400).json({ error: 'Enter your email or username.' });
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

app.post('/api/auth/login-verify', (req: Request, res: Response) => {
  const { id, authVerifier } = req.body as { id?: string; authVerifier?: string };
  if (!id || !authVerifier) {
    res.status(400).json({ error: 'Invalid credentials.' });
    return;
  }
  const reg = readRegistry();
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

  if (user.authVerifier !== authVerifier) {
    user.failedAttempts += 1;
    const lockSchedule = [0, 0, 0, 30, 60, 300, 900];
    const penaltySecs = lockSchedule[Math.min(user.failedAttempts, lockSchedule.length - 1)] || 900;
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
  writeRegistry(reg);

  if (user.status === 'pending') {
    res.status(403).json({
      status: 'pending',
      error: 'Account Pending Approval — Waiting for Harun (Admin) to approve your access request.',
    });
    return;
  }
  if (user.status === 'rejected' || user.status === 'suspended') {
    res.status(403).json({
      status: user.status,
      error: user.status === 'rejected' ? 'Access Denied by Administrator.' : 'Account Suspended by Administrator.',
    });
    return;
  }

  const token = issueToken(user.id, user.role);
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

app.post('/api/auth/check-status', (req: Request, res: Response) => {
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

app.post('/api/auth/recover', (req: Request, res: Response) => {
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

  let verified = false;
  if (method === 'key' && recoveryKeyHash && user.recoveryKeyHash === recoveryKeyHash) {
    verified = true;
  } else if (
    method === 'pin' &&
    pinHash &&
    secA1Hash &&
    secA2Hash &&
    user.pinHash === pinHash &&
    user.secA1Hash === secA1Hash &&
    user.secA2Hash === secA2Hash
  ) {
    verified = true;
  }

  if (!verified) {
    res.status(403).json({ error: 'Recovery credentials did not match.' });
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

app.post('/api/auth/restore-owner', (req: Request, res: Response) => {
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
    encryptedVault?: unknown;
  };

  if (!username || !email || !salt || !authVerifier) {
    res.status(400).json({ error: 'Invalid backup metadata.' });
    return;
  }

  const reg = readRegistry();
  const existingOwner = reg.users.find((u) => u.role === 'owner');
  if (existingOwner) {
    res.status(409).json({ error: 'An Owner vault already exists on this deployment. Log in normally.' });
    return;
  }

  const owner: UserRecord = {
    id: id && id.trim() ? id.trim() : crypto.randomUUID(),
    fullName: fullName || 'Owner',
    username: username.trim(),
    email: email.trim().toLowerCase(),
    role: 'owner',
    status: 'approved',
    salt,
    authVerifier,
    recoveryKeyHash: recoveryKeyHash || '',
    pinHash: pinHash || '',
    secQ1: secQ1 || 'Restored Owner Vault',
    secA1Hash: secA1Hash || '',
    secQ2: secQ2 || 'Restored Owner Vault',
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

  if (encryptedVault) {
    fs.writeFileSync(path.join(VAULTS_DIR, `${owner.id}.json`), JSON.stringify(encryptedVault), 'utf8');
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

app.post('/api/auth/factory-reset', (req: Request, res: Response) => {
  const session = verifyToken(req);
  if (!session || session.role !== 'owner') {
    res.status(403).json({ error: 'Owner authentication required.' });
    return;
  }

  const { authVerifier } = req.body as { authVerifier?: string };
  if (!authVerifier) {
    res.status(400).json({ error: 'Master Password verification required.' });
    return;
  }

  const reg = readRegistry();
  const owner = reg.users.find((u) => u.id === session.userId && u.role === 'owner');
  if (!owner || owner.authVerifier !== authVerifier) {
    res.status(401).json({ error: 'Incorrect master password.' });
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

app.get('/api/vault/:userId', (req: Request, res: Response) => {
  const session = verifyToken(req);
  if (!session || session.userId !== req.params.userId) {
    res.status(403).json({ error: 'Unauthorized vault access.' });
    return;
  }
  const vaultFile = path.join(VAULTS_DIR, `${session.userId}.json`);
  if (!fs.existsSync(vaultFile)) {
    res.json({ exists: false });
    return;
  }
  try {
    const data = JSON.parse(fs.readFileSync(vaultFile, 'utf8'));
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
  const vaultFile = path.join(VAULTS_DIR, `${session.userId}.json`);
  fs.writeFileSync(vaultFile, JSON.stringify(req.body), 'utf8');
  res.json({ ok: true, savedAt: new Date().toISOString() });
});

// ================== GEMINI AI PROXY ROUTES ==================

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
          .slice(-8)
          .map((m) => `${m.role === 'user' ? 'Harun' : 'Spruce'}: ${m.text}`)
          .join('\n')
      : '';

    const fullPrompt = contextTranscript
      ? `Recent conversation:\n${contextTranscript}\n\nHarun: ${message}`
      : message;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: fullPrompt,
      config: {
        systemInstruction:
          systemInstruction ||
          'You are Harun AI ("Spruce"), Harun’s loyal, high-IQ voice companion, friend, and executive manager in Shashemene, Ethiopia. Keep answers clear, warm, practical, and concise.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
    res.json({ text: response.text || '' });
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
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Correct any spelling errors or expand partial lyrics into the exact song title and artist name for this music search query (supports English, Amharic, Afaan Oromo). Reply ONLY with the clean corrected search string, nothing else: "${query}"`,
      config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
    });
    const corrected = (response.text || query).trim().replace(/^["']|["']$/g, '');
    res.json({ corrected, changed: corrected.toLowerCase() !== query.trim().toLowerCase() });
  } catch {
    res.json({ corrected: query.trim(), changed: false });
  }
});

// ================== MEDIA SEARCH & STREAMING PROXIES ==================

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
  }> = [];

  // 1. Audius Full-Track Discovery Search
  try {
    const nodes = await getAudiusNodes();
    for (const node of nodes.slice(0, 2)) {
      try {
        const url = `${node}/v1/tracks/search?query=${encodeURIComponent(q)}&app_name=HarunPersonalAssistant`;
        const r = await fetchWithTimeout(url, {}, 4000);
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
                streamUrl: `/api/media/audius-stream/${encodeURIComponent(t.id)}`,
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

  // 2. Internet Archive Full Audio Search (great for world/Amharic/Afaan Oromo & public domain full tracks)
  try {
    const iaUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      `(${q}) AND mediatype:audio`
    )}&fl[]=identifier,title,creator&rows=8&output=json`;
    const iaRes = await fetchWithTimeout(iaUrl, {}, 4000);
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

  // 3. Piped Mirror Pool (Audio-only stream)
  const pipedMirrors = [
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.adminforge.de',
    'https://api.piped.private.coffee',
  ];
  for (const mirror of pipedMirrors) {
    try {
      const pRes = await fetchWithTimeout(`${mirror}/search?q=${encodeURIComponent(q)}&filter=music_songs`, {}, 3500);
      if (pRes.ok) {
        const pJson = (await pRes.json()) as {
          items?: Array<{
            url?: string;
            title?: string;
            uploaderName?: string;
            duration?: number;
            thumbnail?: string;
          }>;
        };
        if (Array.isArray(pJson.items) && pJson.items.length > 0) {
          for (const item of pJson.items.slice(0, 8)) {
            const vidId = item.url?.split('v=')[1] || '';
            if (!vidId) continue;
            results.push({
              id: `piped_${vidId}`,
              title: item.title || q,
              artist: item.uploaderName || 'YouTube Music',
              duration: item.duration || 210,
              artwork: item.thumbnail || '',
              streamUrl: `/api/media/piped-audio/${encodeURIComponent(vidId)}`,
              source: 'Piped Full Stream',
            });
          }
          break;
        }
      }
    } catch {
      // try next mirror
    }
  }

  res.json({ tracks: results });
});

app.get('/api/media/audius-stream/:trackId', async (req: Request, res: Response) => {
  const trackId = req.params.trackId;
  const nodes = await getAudiusNodes();
  for (const node of nodes) {
    try {
      const target = `${node}/v1/tracks/${encodeURIComponent(trackId)}/stream?app_name=HarunPersonalAssistant`;
      const headers: Record<string, string> = {};
      if (req.headers.range) headers['Range'] = req.headers.range;
      const upstream = await fetchWithTimeout(target, { headers, redirect: 'follow' }, 8000);
      if (upstream.ok || upstream.status === 206) {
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
    const upstream = await fetchWithTimeout(fileUrl, { headers, redirect: 'follow' }, 10000);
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
  const pipedMirrors = [
    'https://pipedapi.kavin.rocks',
    'https://pipedapi.adminforge.de',
    'https://api.piped.private.coffee',
  ];
  for (const mirror of pipedMirrors) {
    try {
      const r = await fetchWithTimeout(`${mirror}/streams/${encodeURIComponent(videoId)}`, {}, 4500);
      if (r.ok) {
        const json = (await r.json()) as { audioStreams?: Array<{ url: string; bitrate?: number; mimeType?: string }> };
        const best = json.audioStreams?.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
        if (best?.url && isSafeExternalUrl(best.url)) {
          const headers: Record<string, string> = {};
          if (req.headers.range) headers['Range'] = req.headers.range;
          const upstream = await fetchWithTimeout(best.url, { headers }, 8000);
          if (upstream.ok || upstream.status === 206) {
            res.status(upstream.status);
            res.setHeader('Content-Type', best.mimeType || 'audio/mp4');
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
      }
    } catch {
      // try next mirror
    }
  }
  res.status(502).json({ error: 'Piped audio mirrors unavailable.' });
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
    source: string;
  }> = [];

  // 1. Piped Video Search
  const pipedMirrors = ['https://pipedapi.kavin.rocks', 'https://pipedapi.adminforge.de'];
  for (const mirror of pipedMirrors) {
    try {
      const r = await fetchWithTimeout(`${mirror}/search?q=${encodeURIComponent(q)}&filter=videos`, {}, 4000);
      if (r.ok) {
        const j = (await r.json()) as {
          items?: Array<{ url?: string; title?: string; uploaderName?: string; duration?: number; thumbnail?: string }>;
        };
        for (const item of (j.items || []).slice(0, 8)) {
          const vidId = item.url?.split('v=')[1];
          if (!vidId) continue;
          videos.push({
            id: `piped_vid_${vidId}`,
            title: item.title || q,
            channel: item.uploaderName || 'Video Channel',
            duration: item.duration || 300,
            thumbnail: item.thumbnail || '',
            streamUrl: `/api/media/piped-video/${encodeURIComponent(vidId)}`,
            source: 'Piped Cinema',
          });
        }
        if (videos.length > 0) break;
      }
    } catch {
      // continue
    }
  }

  // 2. Internet Archive Public Video Search
  try {
    const iaUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      `(${q}) AND mediatype:movies`
    )}&fl[]=identifier,title,creator&rows=6&output=json`;
    const iaRes = await fetchWithTimeout(iaUrl, {}, 4000);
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
  const pipedMirrors = ['https://pipedapi.kavin.rocks', 'https://pipedapi.adminforge.de'];
  for (const mirror of pipedMirrors) {
    try {
      const r = await fetchWithTimeout(`${mirror}/streams/${encodeURIComponent(videoId)}`, {}, 5000);
      if (r.ok) {
        const json = (await r.json()) as {
          videoStreams?: Array<{ url: string; videoOnly?: boolean; quality?: string; mimeType?: string }>;
        };
        const muxed = json.videoStreams?.find((v) => !v.videoOnly && v.url) || json.videoStreams?.[0];
        if (muxed?.url && isSafeExternalUrl(muxed.url)) {
          const headers: Record<string, string> = {};
          if (req.headers.range) headers['Range'] = req.headers.range;
          const upstream = await fetchWithTimeout(muxed.url, { headers }, 8000);
          res.status(upstream.status);
          res.setHeader('Content-Type', muxed.mimeType || 'video/mp4');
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
      // next mirror
    }
  }
  res.status(502).json({ error: 'Video stream unavailable.' });
});

app.get('/api/media/ia-video/:identifier', async (req: Request, res: Response) => {
  const id = req.params.identifier;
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
    const upstream = await fetchWithTimeout(fileUrl, { headers, redirect: 'follow' }, 10000);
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

app.get('/api/media/stream-proxy', async (req: Request, res: Response) => {
  const rawUrl = String(req.query.url || '');
  if (!isSafeExternalUrl(rawUrl)) {
    res.status(400).json({ error: 'Invalid or unsafe stream URL.' });
    return;
  }
  try {
    const headers: Record<string, string> = {};
    if (req.headers.range) headers['Range'] = req.headers.range;
    const upstream = await fetchWithTimeout(rawUrl, { headers, redirect: 'follow' }, 10000);
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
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
    res.status(502).json({ error: 'Stream proxy error.' });
  }
});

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

