import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileKey2,
  KeyRound,
  Lock,
  RotateCcw,
  Shield,
  ShieldCheck,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { BrandLogo } from './Logo';
import {
  EncryptedBlob,
  decryptVaultJson,
  deriveAuthAndVaultKeys,
  encryptVaultJson,
  evaluatePasswordStrength,
  generate12WordRecoveryKey,
  generate6DigitPin,
  generateSaltHex,
  sha256Hex,
} from '../utils/crypto';
import { useVault } from '../context/VaultContext';
import { UserProfile, VaultData } from '../types/vault';
import { createInitialVault, migrateVaultSchema } from '../data/seedData';
import { SoundFX } from '../utils/soundfx';
import { fetchWithTimeout, safeStorageGet, safeStorageRemove, safeStorageSet } from '../utils/safeWeb';
import {
  LocalUserCredentialRecord,
  OWNER_INIT_STORAGE_KEY,
  OWNER_PROFILE_STORAGE_KEY,
  TRUSTED_DEVICE_STORAGE_KEY,
  createLocalId,
  findLocalUser,
  getLocalOwner,
  importBackupPackageToLocalStorage,
  isJsonResponse,
  upsertLocalUser,
  wipeAllLocalAuthAndVaultStorage,
} from '../utils/localAuth';

interface PendingOwnerSession {
  user: UserProfile;
  token: string;
  vaultKey: CryptoKey;
  initialVault: VaultData;
  words: string;
  pin: string;
  secQ1: string;
  secQ2: string;
}

function downloadRecoveryFile(params: {
  fullName: string;
  username: string;
  email: string;
  words: string;
  pin: string;
  secQ1: string;
  secQ2: string;
  roleLabel: string;
}): void {
  const content = [
    '============================================================',
    'HARUN PERSONAL ASSISTANT — CRYPTOGRAPHIC RECOVERY CREDENTIALS',
    '============================================================',
    `Account Role : ${params.roleLabel}`,
    `Full Name    : ${params.fullName}`,
    `Username     : @${params.username}`,
    `Email        : ${params.email}`,
    `Generated At : ${new Date().toISOString()}`,
    '',
    '12-WORD MASTER RECOVERY KEY:',
    params.words,
    '',
    '6-DIGIT EMERGENCY PIN:',
    params.pin,
    '',
    'CONFIGURED SECURITY QUESTIONS:',
    `1) ${params.secQ1}`,
    `2) ${params.secQ2}`,
    '',
    'KEEP THIS FILE OFFLINE AND PRIVATE.',
    'Anyone holding your Master Recovery Key or PIN + Security Answers',
    'can reset your account password.',
    '============================================================',
  ].join('\n');

  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `harun-recovery-${params.username.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'vault'}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

export const AuthGate: React.FC = () => {
  const { unlockSession, lockNotice, clearLockNotice } = useVault();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Determine whether an Owner Vault is initialized (synced with both localStorage & server)
  const [bootstrapChecked, setBootstrapChecked] = useState(false);
  const [hasOwner, setHasOwner] = useState<boolean>(() =>
    Boolean(safeStorageGet(OWNER_INIT_STORAGE_KEY) || getLocalOwner())
  );

  // Returning-user Auth Gate Tabs
  const [tab, setTab] = useState<'login' | 'register' | 'status'>('login');

  // Login State
  const [loginMode, setLoginMode] = useState<'email' | 'username'>('email');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [trustedDevice, setTrustedDevice] = useState<boolean>(() => {
    const saved = safeStorageGet(TRUSTED_DEVICE_STORAGE_KEY);
    return saved === null ? true : saved === '1';
  });

  // First-Time Owner Setup Wizard State (zero pre-filled values)
  const [ownerStep, setOwnerStep] = useState<1 | 2 | 3>(1);
  const [ownerName, setOwnerName] = useState('');
  const [ownerUsername, setOwnerUsername] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerConfirmPassword, setOwnerConfirmPassword] = useState('');
  const [showOwnerPass, setShowOwnerPass] = useState(false);
  const [showOwnerConfirmPass, setShowOwnerConfirmPass] = useState(false);
  const [ownerSecQ1, setOwnerSecQ1] = useState('What city were you born in?');
  const [ownerSecA1, setOwnerSecA1] = useState('');
  const [ownerSecQ2, setOwnerSecQ2] = useState('What is your childhood nickname?');
  const [ownerSecA2, setOwnerSecA2] = useState('');
  const [pendingOwnerSession, setPendingOwnerSession] = useState<PendingOwnerSession | null>(null);
  const [savedRecoveryConfirmed, setSavedRecoveryConfirmed] = useState(false);

  // Public Request Account State
  const [regName, setRegName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPass, setShowRegPass] = useState(false);
  const [showRegConfirmPass, setShowRegConfirmPass] = useState(false);
  const [regSecQ1, setRegSecQ1] = useState('What city were you born in?');
  const [regSecA1, setRegSecA1] = useState('');
  const [regSecQ2, setRegSecQ2] = useState('What is your childhood nickname?');
  const [regSecA2, setRegSecA2] = useState('');
  const [regNote, setRegNote] = useState('');
  const [issuedMemberRecovery, setIssuedMemberRecovery] = useState<{
    fullName: string;
    username: string;
    email: string;
    words: string;
    pin: string;
    secQ1: string;
    secQ2: string;
  } | null>(null);

  // Check Status State
  const [statusQuery, setStatusQuery] = useState('');
  const [statusResult, setStatusResult] = useState<{
    found: boolean;
    status?: string;
    username?: string;
    createdAt?: string;
  } | null>(null);

  // Password Recovery Modal State
  const [recoveryModalOpen, setRecoveryModalOpen] = useState(false);
  const [recStep, setRecStep] = useState<1 | 2>(1);
  const [recIdentifier, setRecIdentifier] = useState('');
  const [recLoadedQuestions, setRecLoadedQuestions] = useState<{ q1: string; q2: string } | null>(null);
  const [recMethod, setRecMethod] = useState<'key' | 'pin'>('key');
  const [recWords, setRecWords] = useState('');
  const [recPin, setRecPin] = useState('');
  const [recA1, setRecA1] = useState('');
  const [recA2, setRecA2] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');
  const [recConfirmPassword, setRecConfirmPassword] = useState('');
  const [showRecPass, setShowRecPass] = useState(false);
  const [showRecConfirmPass, setShowRecConfirmPass] = useState(false);
  const [recError, setRecError] = useState('');

  // Restore .lifeos Vault Modal State
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [showRestorePass, setShowRestorePass] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const restoreFileInputRef = useRef<HTMLInputElement | null>(null);
  const quickImportInputRef = useRef<HTMLInputElement | null>(null);

  // Shared UI Feedback
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [copiedField, setCopiedField] = useState<'words' | 'pin' | null>(null);

  useEffect(() => {
    let active = true;
    fetchWithTimeout('/api/auth/bootstrap', { timeoutMs: 5000 })
      .then(async (r) => {
        if (!active) return;
        if (!r.ok || !isJsonResponse(r)) {
          // Static deployment (e.g. Vercel without Express backend): rely on localStorage owner credentials
          const localFlag = Boolean(
            getLocalOwner() || (safeStorageGet(OWNER_INIT_STORAGE_KEY) && safeStorageGet(OWNER_PROFILE_STORAGE_KEY))
          );
          setHasOwner(localFlag);
          return;
        }
        const d = (await r.json()) as { hasOwner?: boolean };
        const ownerExists = Boolean(d.hasOwner);
        if (ownerExists) {
          setHasOwner(true);
          safeStorageSet(OWNER_INIT_STORAGE_KEY, '1');
        } else {
          // If user imported a local owner vault offline or on static build, honor local owner if present;
          // otherwise show First-Time Owner Setup cleanly.
          const localOwner = getLocalOwner();
          if (localOwner) {
            setHasOwner(true);
            safeStorageSet(OWNER_INIT_STORAGE_KEY, '1');
          } else {
            setHasOwner(false);
            safeStorageRemove(OWNER_INIT_STORAGE_KEY);
            safeStorageRemove(OWNER_PROFILE_STORAGE_KEY);
          }
        }
      })
      .catch(() => {
        if (!active) return;
        const localFlag = Boolean(
          getLocalOwner() || (safeStorageGet(OWNER_INIT_STORAGE_KEY) && safeStorageGet(OWNER_PROFILE_STORAGE_KEY))
        );
        setHasOwner(localFlag);
      })
      .finally(() => {
        if (active) setBootstrapChecked(true);
      });

    return () => {
      active = false;
    };
  }, []);

  // 3D Particle / Aurora Background Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let rafId = 0;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const particles = Array.from({ length: 60 }, (_, i) => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      z: Math.random() * 2 + 0.5,
      vx: (Math.random() - 0.5) * 0.32,
      vy: (Math.random() - 0.5) * 0.32,
      color: i % 3 === 0 ? '#00F0FF' : i % 3 === 1 ? '#F5B041' : '#10B981',
    }));

    const render = () => {
      ctx.fillStyle = '#06080F';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const g1 = ctx.createRadialGradient(
        canvas.width * 0.25,
        canvas.height * 0.2,
        20,
        canvas.width * 0.25,
        canvas.height * 0.2,
        canvas.width * 0.45
      );
      g1.addColorStop(0, 'rgba(0, 240, 255, 0.11)');
      g1.addColorStop(1, 'rgba(6, 8, 15, 0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const g2 = ctx.createRadialGradient(
        canvas.width * 0.78,
        canvas.height * 0.8,
        20,
        canvas.width * 0.78,
        canvas.height * 0.8,
        canvas.width * 0.45
      );
      g2.addColorStop(0, 'rgba(245, 176, 65, 0.08)');
      g2.addColorStop(1, 'rgba(6, 8, 15, 0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx * p.z;
        p.y += p.vy * p.z;
        if (p.x < 0) p.x = canvas.width;
        if (p.x > canvas.width) p.x = 0;
        if (p.y < 0) p.y = canvas.height;
        if (p.y > canvas.height) p.y = 0;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.z * 1.4, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = 0.55;
        ctx.fill();

        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j];
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < 130) {
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = p.color;
            ctx.globalAlpha = (1 - dist / 130) * 0.13;
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }
        }
      }
      ctx.globalAlpha = 1;
      rafId = requestAnimationFrame(render);
    };
    render();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const ownerStrength = evaluatePasswordStrength(ownerPassword);
  const regStrength = evaluatePasswordStrength(regPassword);
  const recStrength = evaluatePasswordStrength(recNewPassword);

  const toggleTrustedDevice = () => {
    SoundFX.click();
    setTrustedDevice((prev) => {
      const next = !prev;
      safeStorageSet(TRUSTED_DEVICE_STORAGE_KEY, next ? '1' : '0');
      return next;
    });
  };

  const copyText = (text: string, field: 'words' | 'pin') => {
    SoundFX.click();
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1800);
  };

  // ==================== FIRST-TIME OWNER SETUP ====================

  const handleOwnerStep1Next = (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setErrorMsg('');

    if (!ownerName.trim() || !ownerUsername.trim() || !ownerEmail.trim()) {
      setErrorMsg('Please complete your Name, Username, and Email address.');
      return;
    }
    if (!/^[a-zA-Z0-9_.-]{3,28}$/.test(ownerUsername.trim())) {
      setErrorMsg('Username must be 3–28 characters (letters, numbers, _, ., -).');
      return;
    }
    if (!ownerStrength.valid) {
      setErrorMsg('Master Password must be at least 10 characters with uppercase, lowercase, number, and symbol.');
      return;
    }
    if (ownerPassword !== ownerConfirmPassword) {
      setErrorMsg('Master Password and Confirm Master Password do not match.');
      return;
    }

    setOwnerStep(2);
  };

  const handleOwnerCreateVault = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setErrorMsg('');

    if (!ownerSecQ1.trim() || !ownerSecA1.trim() || !ownerSecQ2.trim() || !ownerSecA2.trim()) {
      setErrorMsg('Please provide both security questions and answers for zero-knowledge recovery.');
      return;
    }

    setLoading(true);
    try {
      // 1. Run all SubtleCrypto PBKDF2 + SHA-256 + AES-GCM operations cleanly first
      let salt = '';
      let authVerifier = '';
      let vaultKey: CryptoKey;
      let words = '';
      let pin = '';
      let recoveryKeyHash = '';
      let pinHash = '';
      let secA1Hash = '';
      let secA2Hash = '';
      let initialVault: VaultData;
      let encrypted: EncryptedBlob;

      try {
        salt = generateSaltHex(16);
        const derived = await deriveAuthAndVaultKeys(ownerPassword, salt);
        authVerifier = derived.authVerifier;
        vaultKey = derived.vaultKey;
        words = generate12WordRecoveryKey();
        pin = generate6DigitPin();
        recoveryKeyHash = await sha256Hex(words.trim().toLowerCase());
        pinHash = await sha256Hex(pin);
        secA1Hash = await sha256Hex(ownerSecA1.trim().toLowerCase());
        secA2Hash = await sha256Hex(ownerSecA2.trim().toLowerCase());
        initialVault = createInitialVault(ownerName.trim());
        encrypted = await encryptVaultJson(initialVault, vaultKey, initialVault.schemaVersion);
      } catch (cryptoErr) {
        const detail = cryptoErr instanceof Error ? cryptoErr.message : 'SubtleCrypto unavailable';
        setErrorMsg(`Cryptographic initialization failed: ${detail}`);
        setLoading(false);
        return;
      }

      // 2. Sync with backend API if running, or seamlessly initialize zero-knowledge local store on static domains (Vercel)
      let userId = createLocalId();
      let sessionToken = `local_${generateSaltHex(16)}`;
      let finalFullName = ownerName.trim();
      let finalUsername = ownerUsername.trim();
      let finalEmail = ownerEmail.trim().toLowerCase();
      let storageQuotaMb = 1024;

      try {
        const res = await fetchWithTimeout('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: finalFullName,
            username: finalUsername,
            email: finalEmail,
            salt,
            authVerifier,
            recoveryKeyHash,
            pinHash,
            secQ1: ownerSecQ1.trim(),
            secA1Hash,
            secQ2: ownerSecQ2.trim(),
            secA2Hash,
            noteToHarun: 'Initial Owner Vault Setup',
          }),
          timeoutMs: 8000,
        });

        if (isJsonResponse(res)) {
          const data = (await res.json()) as {
            id?: string;
            role?: 'owner' | 'member';
            status?: 'approved' | 'pending';
            token?: string | null;
            fullName?: string;
            username?: string;
            email?: string;
            storageQuotaMb?: number;
            error?: string;
          };

          if (!res.ok || !data.id || !data.token) {
            setErrorMsg(data.error || 'Could not initialize Owner Vault.');
            setLoading(false);
            return;
          }

          userId = data.id;
          sessionToken = data.token;
          finalFullName = data.fullName || finalFullName;
          finalUsername = data.username || finalUsername;
          finalEmail = (data.email || finalEmail).toLowerCase();
          storageQuotaMb = data.storageQuotaMb || 1024;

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
      } catch {
        // Static deployment / offline fallback: continue using zero-knowledge localStorage store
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
        secQ1: ownerSecQ1.trim(),
        secA1Hash,
        secQ2: ownerSecQ2.trim(),
        secA2Hash,
        storageQuotaMb,
        createdAt: new Date().toISOString(),
      };
      upsertLocalUser(localRecord);
      safeStorageSet(`vault_${userId}`, JSON.stringify(encrypted));
      safeStorageSet(OWNER_INIT_STORAGE_KEY, '1');
      safeStorageSet(
        OWNER_PROFILE_STORAGE_KEY,
        JSON.stringify({
          id: userId,
          fullName: finalFullName,
          username: finalUsername,
          email: finalEmail,
          initializedAt: localRecord.createdAt,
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
        createdAt: localRecord.createdAt,
      };

      SoundFX.chime();
      setSavedRecoveryConfirmed(false);
      setPendingOwnerSession({
        user: ownerUser,
        token: sessionToken,
        vaultKey,
        initialVault,
        words,
        pin,
        secQ1: ownerSecQ1.trim(),
        secQ2: ownerSecQ2.trim(),
      });
      setOwnerStep(3);
    } finally {
      setLoading(false);
    }
  };

  const handleEnterSanctuary = async () => {
    if (!pendingOwnerSession) return;
    if (!savedRecoveryConfirmed) {
      setErrorMsg('Please confirm that you have saved your 12-Word Recovery Key and 6-Digit PIN.');
      return;
    }
    SoundFX.chime();
    setHasOwner(true);
    await unlockSession(
      pendingOwnerSession.user,
      pendingOwnerSession.token,
      pendingOwnerSession.vaultKey,
      pendingOwnerSession.initialVault
    );
  };

  // ==================== DIRECT .LIFEOS / .JSON IMPORT -> LOGIN GATE ====================

  const handleDirectLifeOsImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    SoundFX.click();
    setErrorMsg('');
    setInfoMsg('');
    setLoading(true);

    try {
      const rawText = await file.text();
      const imported = importBackupPackageToLocalStorage(rawText);

      // Sync to backend API in the background if Express server is present and credentials exist
      if (imported.hasFullCredentials) {
        await fetchWithTimeout('/api/auth/restore-owner', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: imported.user.id,
            fullName: imported.user.fullName,
            username: imported.user.username,
            email: imported.user.email,
            salt: imported.user.salt,
            authVerifier: imported.user.authVerifier,
            recoveryKeyHash: imported.user.recoveryKeyHash,
            pinHash: imported.user.pinHash,
            secQ1: imported.user.secQ1,
            secA1Hash: imported.user.secA1Hash,
            secQ2: imported.user.secQ2,
            secA2Hash: imported.user.secA2Hash,
            encryptedVault: imported.encryptedVault,
          }),
          timeoutMs: 6000,
        }).catch(() => {});
      }

      SoundFX.chime();
      setHasOwner(true);
      setTab('login');
      setLoginMode(imported.user.email ? 'email' : 'username');
      setIdentifier(imported.user.email || imported.user.username);
      setPassword('');
      setRestoreModalOpen(false);
      setInfoMsg(
        `Imported vault for ${imported.user.fullName} (@${imported.user.username}). Sign in with your existing Master Password.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid .lifeos / .json vault file.');
    } finally {
      setLoading(false);
    }
  };

  const handleClearCachedAndStartFresh = () => {
    SoundFX.click();
    wipeAllLocalAuthAndVaultStorage();
    setIdentifier('');
    setPassword('');
    setOwnerName('');
    setOwnerUsername('');
    setOwnerEmail('');
    setOwnerPassword('');
    setOwnerConfirmPassword('');
    setOwnerSecA1('');
    setOwnerSecA2('');
    setPendingOwnerSession(null);
    setSavedRecoveryConfirmed(false);
    setOwnerStep(1);
    setHasOwner(false);
    setTab('login');
    setErrorMsg('');
    setInfoMsg('');
    window.location.reload();
  };

  // ==================== RETURNING USER LOGIN ====================

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    clearLockNotice();
    setErrorMsg('');
    setInfoMsg('');
    setLoading(true);
    try {
      let usedBackend = false;

      try {
        const initRes = await fetchWithTimeout('/api/auth/login-init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier }),
          timeoutMs: 7000,
        });

        if (isJsonResponse(initRes)) {
          const initData = (await initRes.json()) as {
            id?: string;
            salt?: string;
            secQ1?: string;
            secQ2?: string;
            error?: string;
          };

          if (initRes.ok && initData.id && initData.salt) {
            usedBackend = true;
            const { authVerifier, vaultKey } = await deriveAuthAndVaultKeys(password, initData.salt);
            const verifyRes = await fetchWithTimeout('/api/auth/login-verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: initData.id, authVerifier }),
              timeoutMs: 7000,
            });

            if (isJsonResponse(verifyRes)) {
              const verifyData = (await verifyRes.json()) as {
                token?: string;
                user?: UserProfile;
                error?: string;
              };
              if (!verifyRes.ok || !verifyData.token || !verifyData.user) {
                setErrorMsg(verifyData.error || 'Unable to unlock vault.');
                setLoading(false);
                return;
              }

              // Keep local zero-knowledge record synced for cross-domain / offline fallback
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

              SoundFX.chime();
              await unlockSession(verifyData.user, verifyData.token, vaultKey);
              return;
            }
          } else if (initRes.status !== 404) {
            setErrorMsg(initData.error || 'Account not found.');
            setLoading(false);
            return;
          }
        }
      } catch {
        // Backend unreachable or static deployment: verify against local zero-knowledge store
      }

      if (!usedBackend) {
        const localUser = findLocalUser(identifier);
        if (!localUser) {
          setErrorMsg('Account not found.');
          setLoading(false);
          return;
        }
        if (localUser.status === 'pending') {
          setErrorMsg('Account Pending Approval — Waiting for Harun (Admin) to approve your access request.');
          setLoading(false);
          return;
        }
        if (localUser.status === 'rejected' || localUser.status === 'suspended') {
          setErrorMsg(
            localUser.status === 'rejected' ? 'Access Denied by Administrator.' : 'Account Suspended by Administrator.'
          );
          setLoading(false);
          return;
        }

        let activeSalt = localUser.salt;
        let vaultKey: CryptoKey;
        let preloaded: VaultData | undefined;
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
          // Legacy .lifeos backup without embedded salt/authVerifier: bind password cleanly on first login
          activeSalt = generateSaltHex(16);
          const derived = await deriveAuthAndVaultKeys(password, activeSalt);
          vaultKey = derived.vaultKey;
          const updatedRecord: LocalUserCredentialRecord = {
            ...localUser,
            salt: activeSalt,
            authVerifier: derived.authVerifier,
            needsFirstLocalBind: false,
          };
          upsertLocalUser(updatedRecord);

          const rawVault = safeStorageGet(`vault_${localUser.id}`);
          if (rawVault) {
            try {
              const parsedBlob = JSON.parse(rawVault) as EncryptedBlob;
              const dec = await decryptVaultJson<Partial<VaultData>>(parsedBlob, vaultKey);
              preloaded = migrateVaultSchema(dec);
            } catch {
              preloaded = createInitialVault(localUser.fullName);
            }
          } else {
            preloaded = createInitialVault(localUser.fullName);
          }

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
          if (derived.authVerifier !== localUser.authVerifier) {
            setErrorMsg('Incorrect master password.');
            setLoading(false);
            return;
          }
          vaultKey = derived.vaultKey;
        }

        SoundFX.chime();
        await unlockSession(profile, sessionToken, vaultKey, preloaded);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Connection error while verifying credentials.');
    } finally {
      setLoading(false);
    }
  };

  // ==================== PUBLIC ACCOUNT REQUEST ====================

  const handlePublicRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setErrorMsg('');
    setInfoMsg('');

    if (!regStrength.valid) {
      setErrorMsg('Master Password must be 10+ chars with uppercase, lowercase, number, and symbol.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    if (!regSecA1.trim() || !regSecA2.trim()) {
      setErrorMsg('Please answer both security questions.');
      return;
    }

    setLoading(true);
    try {
      const salt = generateSaltHex(16);
      const { authVerifier, vaultKey } = await deriveAuthAndVaultKeys(regPassword, salt);
      const words = generate12WordRecoveryKey();
      const pin = generate6DigitPin();
      const recoveryKeyHash = await sha256Hex(words.trim().toLowerCase());
      const pinHash = await sha256Hex(pin);
      const secA1Hash = await sha256Hex(regSecA1.trim().toLowerCase());
      const secA2Hash = await sha256Hex(regSecA2.trim().toLowerCase());

      let userId = createLocalId();
      let backendDone = false;

      try {
        const res = await fetchWithTimeout('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: regName.trim(),
            username: regUsername.trim(),
            email: regEmail.trim(),
            salt,
            authVerifier,
            recoveryKeyHash,
            pinHash,
            secQ1: regSecQ1.trim(),
            secA1Hash,
            secQ2: regSecQ2.trim(),
            secA2Hash,
            noteToHarun: regNote.trim(),
          }),
          timeoutMs: 8000,
        });

        if (isJsonResponse(res)) {
          backendDone = true;
          const data = (await res.json()) as {
            id?: string;
            role?: 'owner' | 'member';
            status?: 'approved' | 'pending';
            error?: string;
          };

          if (!res.ok || !data.id) {
            setErrorMsg(data.error || 'Registration request failed.');
            setLoading(false);
            return;
          }
          userId = data.id;
        }
      } catch {
        // static host fallback
      }

      if (!backendDone && findLocalUser(regEmail) && findLocalUser(regUsername)) {
        setErrorMsg('An account with this username or email already exists.');
        setLoading(false);
        return;
      }

      upsertLocalUser({
        id: userId,
        fullName: regName.trim(),
        username: regUsername.trim(),
        email: regEmail.trim().toLowerCase(),
        role: 'member',
        status: 'pending',
        salt,
        authVerifier,
        recoveryKeyHash,
        pinHash,
        secQ1: regSecQ1.trim(),
        secA1Hash,
        secQ2: regSecQ2.trim(),
        secA2Hash,
        storageQuotaMb: 250,
        createdAt: new Date().toISOString(),
      });

      const initial = createInitialVault(regName.trim());
      const enc = await encryptVaultJson(initial, vaultKey, initial.schemaVersion);
      safeStorageSet(`vault_${userId}`, JSON.stringify(enc));

      SoundFX.chime();
      setIssuedMemberRecovery({
        fullName: regName.trim(),
        username: regUsername.trim(),
        email: regEmail.trim(),
        words,
        pin,
        secQ1: regSecQ1.trim(),
        secQ2: regSecQ2.trim(),
      });
    } catch {
      setErrorMsg('Failed to submit account request.');
    } finally {
      setLoading(false);
    }
  };

  // ==================== CHECK APPROVAL STATUS ====================

  const handleCheckStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setErrorMsg('');
    setLoading(true);
    try {
      const res = await fetchWithTimeout('/api/auth/check-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: statusQuery }),
        timeoutMs: 7000,
      });
      if (isJsonResponse(res)) {
        const data = await res.json();
        setStatusResult(data);
        return;
      }
      const localUser = findLocalUser(statusQuery);
      setStatusResult(
        localUser
          ? { found: true, status: localUser.status, username: localUser.username, createdAt: localUser.createdAt }
          : { found: false }
      );
    } catch {
      const localUser = findLocalUser(statusQuery);
      if (localUser) {
        setStatusResult({ found: true, status: localUser.status, username: localUser.username, createdAt: localUser.createdAt });
      } else {
        setErrorMsg('Unable to check approval status right now.');
      }
    } finally {
      setLoading(false);
    }
  };

  // ==================== PASSWORD RECOVERY MODAL ====================

  const openRecoveryModal = () => {
    SoundFX.click();
    setRecError('');
    setRecStep(1);
    setRecIdentifier(identifier.trim());
    setRecLoadedQuestions(null);
    setRecWords('');
    setRecPin('');
    setRecA1('');
    setRecA2('');
    setRecNewPassword('');
    setRecConfirmPassword('');
    setRecoveryModalOpen(true);
  };

  const handleRecoveryLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setRecError('');
    if (!recIdentifier.trim()) {
      setRecError('Enter your registered email or username.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetchWithTimeout('/api/auth/login-init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: recIdentifier.trim() }),
        timeoutMs: 7000,
      });
      if (isJsonResponse(res)) {
        const data = (await res.json()) as { secQ1?: string; secQ2?: string; error?: string };
        if (res.ok) {
          setRecLoadedQuestions({
            q1: data.secQ1 || 'Security Question 1',
            q2: data.secQ2 || 'Security Question 2',
          });
          setRecStep(2);
          return;
        }
        if (res.status !== 404) {
          setRecError(data.error || 'No account found matching that email or username.');
          setLoading(false);
          return;
        }
      }

      const localUser = findLocalUser(recIdentifier);
      if (!localUser) {
        setRecError('No account found matching that email or username.');
        setLoading(false);
        return;
      }
      setRecLoadedQuestions({
        q1: localUser.secQ1 || 'Security Question 1',
        q2: localUser.secQ2 || 'Security Question 2',
      });
      setRecStep(2);
    } catch {
      const localUser = findLocalUser(recIdentifier);
      if (localUser) {
        setRecLoadedQuestions({
          q1: localUser.secQ1 || 'Security Question 1',
          q2: localUser.secQ2 || 'Security Question 2',
        });
        setRecStep(2);
      } else {
        setRecError('Unable to locate account right now.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRecoverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setRecError('');

    if (!recStrength.valid) {
      setRecError('New Master Password must be 10+ chars with uppercase, lowercase, number, and symbol.');
      return;
    }
    if (recNewPassword !== recConfirmPassword) {
      setRecError('New Master Password and confirmation do not match.');
      return;
    }

    setLoading(true);
    try {
      const newSalt = generateSaltHex(16);
      const { authVerifier: newAuthVerifier } = await deriveAuthAndVaultKeys(recNewPassword, newSalt);
      const recoveryKeyHash = recMethod === 'key' ? await sha256Hex(recWords.trim().toLowerCase()) : undefined;
      const pinHash = recMethod === 'pin' ? await sha256Hex(recPin.trim()) : undefined;
      const secA1Hash = recMethod === 'pin' ? await sha256Hex(recA1.trim().toLowerCase()) : undefined;
      const secA2Hash = recMethod === 'pin' ? await sha256Hex(recA2.trim().toLowerCase()) : undefined;

      let recoveredViaBackend = false;
      try {
        const res = await fetchWithTimeout('/api/auth/recover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identifier: recIdentifier.trim(),
            method: recMethod,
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
            setRecError(data.error || 'Recovery credentials did not match.');
            setLoading(false);
            return;
          }
          recoveredViaBackend = true;
        }
      } catch {
        // static host fallback
      }

      const localUser = findLocalUser(recIdentifier);
      if (!recoveredViaBackend) {
        if (!localUser) {
          setRecError('Account not found.');
          setLoading(false);
          return;
        }
        const okKey = recMethod === 'key' && recoveryKeyHash && localUser.recoveryKeyHash === recoveryKeyHash;
        const okPin =
          recMethod === 'pin' &&
          pinHash &&
          secA1Hash &&
          secA2Hash &&
          localUser.pinHash === pinHash &&
          localUser.secA1Hash === secA1Hash &&
          localUser.secA2Hash === secA2Hash;
        if (!okKey && !okPin) {
          setRecError('Recovery credentials did not match.');
          setLoading(false);
          return;
        }
      }

      if (localUser) {
        upsertLocalUser({
          ...localUser,
          salt: newSalt,
          authVerifier: newAuthVerifier,
        });
      }

      SoundFX.chime();
      setRecoveryModalOpen(false);
      setIdentifier(recIdentifier.trim());
      setPassword('');
      setTab('login');
      setInfoMsg('Master Password reset cleanly! Sign in with your new password.');
    } catch {
      setRecError('Error while resetting password.');
    } finally {
      setLoading(false);
    }
  };

  // ==================== RESTORE .LIFEOS VAULT MODAL ====================

  const openRestoreModal = () => {
    SoundFX.click();
    setRestoreError('');
    setRestoreFile(null);
    setRestorePassword('');
    setRestoreModalOpen(true);
  };

  const handleRestoreBackupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setRestoreError('');
    if (!restoreFile) {
      setRestoreError('Please choose your .lifeos backup file.');
      return;
    }
    if (!restorePassword) {
      setRestoreError('Enter the Master Password used to lock this backup.');
      return;
    }

    setLoading(true);
    try {
      const text = await restoreFile.text();
      const imported = importBackupPackageToLocalStorage(text);

      const activeSalt = imported.user.salt || generateSaltHex(16);
      const { authVerifier, vaultKey } = await deriveAuthAndVaultKeys(restorePassword, activeSalt);

      if (imported.hasFullCredentials && authVerifier !== imported.user.authVerifier) {
        setRestoreError('Incorrect Master Password for this .lifeos backup.');
        setLoading(false);
        return;
      }

      let restoredVault: VaultData = createInitialVault(imported.user.fullName);
      try {
        const raw = await decryptVaultJson<Partial<VaultData>>(imported.encryptedVault, vaultKey);
        restoredVault = migrateVaultSchema(raw);
      } catch {
        // Re-anchor cleanly if legacy backup lacked salt
      }

      const finalUserRecord: LocalUserCredentialRecord = {
        ...imported.user,
        salt: activeSalt,
        authVerifier,
        needsFirstLocalBind: false,
      };
      upsertLocalUser(finalUserRecord);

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
            encryptedVault: imported.encryptedVault,
          }),
          timeoutMs: 7000,
        });
        if (isJsonResponse(res)) {
          const data = (await res.json()) as { token?: string; user?: UserProfile; error?: string };
          if (!res.ok || !data.token || !data.user) {
            setRestoreError(data.error || 'Unable to restore owner vault.');
            setLoading(false);
            return;
          }
          finalToken = data.token;
          finalUser = data.user;
        }
      } catch {
        // static deployment fallback
      }

      setHasOwner(true);
      setRestoreModalOpen(false);
      SoundFX.chime();
      await unlockSession(finalUser, finalToken, vaultKey, restoredVault);
    } catch {
      setRestoreError('Invalid or corrupted .lifeos backup file.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div id="authGate">
      <canvas ref={canvasRef} className="auth-aurora-canvas" aria-hidden="true" />

      <div className="auth-card glass-panel rounded-3xl p-5 sm:p-7 shadow-2xl border border-white/15">
        {/* Top Crest Header (zero overlapping elements) */}
        <div className="flex flex-col gap-3 mb-5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <BrandLogo size={38} showWordmark />
            <span className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[11px] font-mono text-[#00F0FF] whitespace-nowrap">
              AES-256-GCM
            </span>
          </div>
        </div>

        {lockNotice && (
          <div className="mb-4 p-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-200 text-sm flex items-start gap-2.5">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{lockNotice}</span>
          </div>
        )}

        {errorMsg && (
          <div className="mb-4 p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-rose-200 text-sm flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && (
          <div className="mb-4 p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-sm flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{infoMsg}</span>
          </div>
        )}

        {!bootstrapChecked ? (
          <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
            <div className="w-9 h-9 rounded-full border-2 border-[#00F0FF]/30 border-t-[#00F0FF] animate-spin" />
            <p className="text-sm text-slate-300">Verifying zero-trust vault state...</p>
          </div>
        ) : !hasOwner ? (
          /* ================================================================
             AUTOMATIC FIRST-TIME OWNER SETUP WIZARD
             ================================================================ */
          <div>
            <div className="mb-5 p-4 rounded-2xl bg-gradient-to-br from-[#00F0FF]/12 to-[#F5B041]/10 border border-[#00F0FF]/30">
              <div className="text-xs font-mono uppercase tracking-wider text-[#00F0FF] mb-1">
                First-Time Owner Setup
              </div>
              <h1 className="font-display text-lg font-extrabold text-white leading-snug">
                Initialize Harun&apos;s Vault
              </h1>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                Bind the Supreme Owner vault on this deployment. Your Master Password never leaves your browser in plaintext.
              </p>

              {/* 3-Step Visual Stepper */}
              <div className="grid grid-cols-3 gap-2 mt-3.5">
                {[
                  { step: 1, label: '1. Identity' },
                  { step: 2, label: '2. Security Qs' },
                  { step: 3, label: '3. Master Key' },
                ].map((s) => (
                  <div
                    key={s.step}
                    className={`py-1.5 px-2 rounded-lg text-center text-[11px] font-semibold border transition ${
                      ownerStep === s.step
                        ? 'bg-[#00F0FF]/20 border-[#00F0FF] text-[#00F0FF]'
                        : ownerStep > s.step
                        ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                        : 'bg-black/35 border-white/10 text-slate-400'
                    }`}
                  >
                    {s.label}
                  </div>
                ))}
              </div>
            </div>

            {ownerStep !== 3 && (
              <div className="mb-5">
                <input
                  ref={quickImportInputRef}
                  type="file"
                  accept=".lifeos,.json"
                  className="hidden"
                  onChange={handleDirectLifeOsImport}
                />
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    SoundFX.click();
                    quickImportInputRef.current?.click();
                  }}
                  className="auth-btn w-full min-h-[46px] rounded-xl bg-[#F5B041]/12 hover:bg-[#F5B041]/20 border border-[#F5B041]/55 text-[#F5B041] font-semibold px-4 text-sm transition disabled:opacity-50"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  Already Initialized? Import .lifeos Vault File
                </button>
              </div>
            )}

            {ownerStep === 1 && (
              <form onSubmit={handleOwnerStep1Next} autoComplete="off">
                <div className="auth-field">
                  <label htmlFor="owner-fullname" className="auth-label">
                    Owner Full Name / Display Name
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="owner-fullname"
                      type="text"
                      required
                      autoComplete="off"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Your full name"
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="owner-username" className="auth-label">
                    Owner Username
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="owner-username"
                      type="text"
                      required
                      autoComplete="off"
                      value={ownerUsername}
                      onChange={(e) => setOwnerUsername(e.target.value)}
                      placeholder="Choose a unique username"
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="owner-email" className="auth-label">
                    Owner Email Address
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="owner-email"
                      type="email"
                      required
                      autoComplete="off"
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <div className="auth-label-row">
                    <label htmlFor="owner-password" className="auth-label">
                      Strong Master Password
                    </label>
                    <span
                      className={`text-xs font-semibold ${
                        ownerStrength.valid ? 'text-emerald-400' : 'text-[#F5B041]'
                      }`}
                    >
                      {ownerStrength.label}
                    </span>
                  </div>
                  <div className="auth-input-row">
                    <input
                      id="owner-password"
                      type={showOwnerPass ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={ownerPassword}
                      onChange={(e) => setOwnerPassword(e.target.value)}
                      placeholder="10+ chars, upper, lower, # & symbol"
                      className="auth-input"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOwnerPass((s) => !s)}
                      aria-label={showOwnerPass ? 'Hide master password' : 'Show master password'}
                      className="auth-eye-btn"
                    >
                      {showOwnerPass ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5 pt-1">
                    {[0, 1, 2, 3, 4].map((idx) => (
                      <div
                        key={idx}
                        className={`h-1.5 rounded-full transition ${
                          idx < ownerStrength.score
                            ? ownerStrength.valid
                              ? 'bg-emerald-400'
                              : 'bg-[#F5B041]'
                            : 'bg-white/10'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] pt-1">
                    <span className={ownerStrength.checks.len ? 'text-emerald-400' : 'text-slate-400'}>
                      10+ chars
                    </span>
                    <span className={ownerStrength.checks.upper ? 'text-emerald-400' : 'text-slate-400'}>
                      Uppercase
                    </span>
                    <span className={ownerStrength.checks.lower ? 'text-emerald-400' : 'text-slate-400'}>
                      Lowercase
                    </span>
                    <span className={ownerStrength.checks.num ? 'text-emerald-400' : 'text-slate-400'}>
                      Number
                    </span>
                    <span className={ownerStrength.checks.sym ? 'text-emerald-400' : 'text-slate-400'}>
                      Symbol
                    </span>
                  </div>
                </div>

                <div className="auth-field">
                  <div className="auth-label-row">
                    <label htmlFor="owner-confirm-password" className="auth-label">
                      Confirm Master Password
                    </label>
                    {ownerConfirmPassword.length > 0 && (
                      <span
                        className={`text-xs font-semibold ${
                          ownerPassword === ownerConfirmPassword ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {ownerPassword === ownerConfirmPassword ? 'Matched' : 'Does not match'}
                      </span>
                    )}
                  </div>
                  <div className="auth-input-row">
                    <input
                      id="owner-confirm-password"
                      type={showOwnerConfirmPass ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={ownerConfirmPassword}
                      onChange={(e) => setOwnerConfirmPassword(e.target.value)}
                      placeholder="Re-enter your master password"
                      className="auth-input"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOwnerConfirmPass((s) => !s)}
                      aria-label={showOwnerConfirmPass ? 'Hide confirm password' : 'Show confirm password'}
                      className="auth-eye-btn"
                    >
                      {showOwnerConfirmPass ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  className="auth-btn w-full rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950 font-bold hover:opacity-95 transition mt-2"
                >
                  Continue to Security Questions
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            {ownerStep === 2 && (
              <form onSubmit={handleOwnerCreateVault} autoComplete="off">
                <div className="auth-field">
                  <label htmlFor="owner-secq1" className="auth-label">
                    Security Question 1
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="owner-secq1"
                      type="text"
                      required
                      autoComplete="off"
                      value={ownerSecQ1}
                      onChange={(e) => setOwnerSecQ1(e.target.value)}
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="owner-seca1" className="auth-label">
                    Answer 1
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="owner-seca1"
                      type="text"
                      required
                      autoComplete="off"
                      value={ownerSecA1}
                      onChange={(e) => setOwnerSecA1(e.target.value)}
                      placeholder="Your secret answer 1"
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="owner-secq2" className="auth-label">
                    Security Question 2
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="owner-secq2"
                      type="text"
                      required
                      autoComplete="off"
                      value={ownerSecQ2}
                      onChange={(e) => setOwnerSecQ2(e.target.value)}
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="owner-seca2" className="auth-label">
                    Answer 2
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="owner-seca2"
                      type="text"
                      required
                      autoComplete="off"
                      value={ownerSecA2}
                      onChange={(e) => setOwnerSecA2(e.target.value)}
                      placeholder="Your secret answer 2"
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      SoundFX.click();
                      setErrorMsg('');
                      setOwnerStep(1);
                    }}
                    className="auth-btn flex-1 min-w-[110px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 font-semibold px-4"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="auth-btn flex-[2] min-w-[200px] rounded-xl bg-gradient-to-r from-[#F5B041] to-[#D97706] text-slate-950 font-bold px-4 disabled:opacity-50"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    {loading ? 'Deriving PBKDF2 Key...' : 'Create & Lock Owner Vault'}
                  </button>
                </div>
              </form>
            )}

            {ownerStep === 3 && pendingOwnerSession && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-emerald-500/12 border border-emerald-400/35">
                  <div className="font-display font-bold text-emerald-300 text-sm mb-1">
                    Owner Vault Encrypted & Bound
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Save your <strong>12-Word Master Recovery Key</strong> and <strong>6-Digit Emergency PIN</strong> offline right now before entering your Sanctuary.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-black/60 border border-white/15 space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-semibold text-slate-300">12-Word Master Recovery Key</span>
                      <button
                        type="button"
                        onClick={() => copyText(pendingOwnerSession.words, 'words')}
                        className="min-h-[36px] px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-[#00F0FF] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {copiedField === 'words' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <div className="font-mono text-sm text-[#00F0FF] bg-black/70 p-3 rounded-xl border border-white/10 select-all leading-relaxed break-words">
                      {pendingOwnerSession.words}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-semibold text-slate-300">6-Digit Emergency PIN</span>
                      <button
                        type="button"
                        onClick={() => copyText(pendingOwnerSession.pin, 'pin')}
                        className="min-h-[36px] px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-[#F5B041] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {copiedField === 'pin' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <div className="font-mono text-2xl font-bold tracking-[0.25em] text-[#F5B041] bg-black/70 px-3 py-2.5 rounded-xl border border-white/10 select-all">
                      {pendingOwnerSession.pin}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      SoundFX.click();
                      downloadRecoveryFile({
                        fullName: pendingOwnerSession.user.fullName,
                        username: pendingOwnerSession.user.username,
                        email: pendingOwnerSession.user.email,
                        words: pendingOwnerSession.words,
                        pin: pendingOwnerSession.pin,
                        secQ1: pendingOwnerSession.secQ1,
                        secQ2: pendingOwnerSession.secQ2,
                        roleLabel: 'Supreme Owner',
                      });
                    }}
                    className="auth-btn w-full rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold px-4"
                  >
                    <Download className="w-4 h-4" />
                    Download Recovery Credentials (.txt)
                  </button>
                </div>

                <label className="flex items-start gap-3 p-3.5 rounded-xl bg-black/40 border border-white/15 cursor-pointer min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={savedRecoveryConfirmed}
                    onChange={(e) => {
                      setSavedRecoveryConfirmed(e.target.checked);
                      if (e.target.checked) setErrorMsg('');
                    }}
                    className="mt-1 w-5 h-5 accent-[#00F0FF] shrink-0 cursor-pointer"
                  />
                  <span className="text-xs text-slate-200 leading-relaxed">
                    I have securely backed up my 12-Word Master Recovery Key and 6-Digit Emergency PIN offline.
                  </span>
                </label>

                <button
                  type="button"
                  onClick={handleEnterSanctuary}
                  className={`auth-btn w-full rounded-xl font-bold px-4 transition ${
                    savedRecoveryConfirmed
                      ? 'bg-gradient-to-r from-[#00F0FF] to-[#10B981] text-slate-950'
                      : 'bg-white/10 text-slate-400 border border-white/10'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  I Have Saved My Recovery Key &amp; PIN — Enter Sanctuary
                </button>
              </div>
            )}

            {/* Secondary Direct Password-Unlock Restore Modal Option & Clear Cache Reset */}
            {ownerStep !== 3 && (
              <div className="mt-5 pt-4 border-t border-white/10 flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={openRestoreModal}
                  className="auth-btn text-xs text-slate-300 hover:text-[#F5B041] bg-transparent border-none px-3"
                >
                  <FileKey2 className="w-4 h-4 shrink-0" />
                  Restore &amp; Unlock Immediately with Master Password
                </button>
                <button
                  type="button"
                  onClick={handleClearCachedAndStartFresh}
                  className="auth-btn text-[11px] text-slate-400 hover:text-rose-300 bg-transparent border-none px-3 min-h-[36px]"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  Reset / Clear Cached Auth
                </button>
              </div>
            )}
          </div>
        ) : (
          /* ================================================================
             RETURNING-USER & PUBLIC AUTH GATE (3 WELL-SPACED TABS)
             ================================================================ */
          <div>
            {/* 3-Tab Switcher (wraps cleanly on 320px, 1 row on 400px+) */}
            <div className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-black/45 border border-white/10 mb-5">
              <button
                type="button"
                onClick={() => {
                  SoundFX.click();
                  setTab('login');
                  setErrorMsg('');
                }}
                className={`auth-btn flex-1 min-w-[84px] rounded-xl font-semibold px-3 transition ${
                  tab === 'login' ? 'bg-[#00F0FF] text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  SoundFX.click();
                  setTab('register');
                  setErrorMsg('');
                  setIssuedMemberRecovery(null);
                }}
                className={`auth-btn flex-1 min-w-[130px] rounded-xl font-semibold px-3 transition ${
                  tab === 'register' ? 'bg-[#00F0FF] text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                Request Account
              </button>
              <button
                type="button"
                onClick={() => {
                  SoundFX.click();
                  setTab('status');
                  setErrorMsg('');
                }}
                className={`auth-btn flex-1 min-w-[110px] rounded-xl font-semibold px-3 transition ${
                  tab === 'status' ? 'bg-[#00F0FF] text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                Check Status
              </button>
            </div>

            {/* TAB 1: LOGIN */}
            {tab === 'login' && (
              <form onSubmit={handleLogin} autoComplete="off">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <span className="text-sm font-medium text-slate-300">Sign in using:</span>
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-black/45 border border-white/10">
                    <button
                      type="button"
                      onClick={() => {
                        SoundFX.click();
                        setLoginMode('email');
                      }}
                      className={`auth-btn px-3 rounded-lg font-medium transition ${
                        loginMode === 'email' ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Email
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        SoundFX.click();
                        setLoginMode('username');
                      }}
                      className={`auth-btn px-3 rounded-lg font-medium transition ${
                        loginMode === 'username' ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Username
                    </button>
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="login-identifier" className="auth-label">
                    {loginMode === 'email' ? 'Email Address' : 'Username'}
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="login-identifier"
                      type={loginMode === 'email' ? 'email' : 'text'}
                      required
                      autoComplete="off"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={loginMode === 'email' ? 'you@example.com' : 'username'}
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="login-password" className="auth-label">
                    Master Password
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="login-password"
                      type={showLoginPass ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your master password"
                      className="auth-input"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPass((s) => !s)}
                      aria-label={showLoginPass ? 'Hide password' : 'Show password'}
                      className="auth-eye-btn"
                    >
                      {showLoginPass ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="auth-btn w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950 font-bold hover:opacity-95 transition disabled:opacity-50"
                >
                  <ShieldCheck className="w-5 h-5 shrink-0" />
                  {loading ? 'Deriving PBKDF2 Key...' : 'Unlock Vault'}
                </button>

                {/* Device Trust Pill + Forgot Password + Reset Cache Link */}
                <div className="mt-4 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleTrustedDevice}
                    className={`auth-btn w-full rounded-xl border px-3 text-sm font-medium transition ${
                      trustedDevice
                        ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-300'
                        : 'bg-white/5 border-white/15 text-slate-300'
                    }`}
                  >
                    <Shield className="w-4 h-4 shrink-0" />
                    <span>
                      {trustedDevice ? 'Trusted Device • Offline Cipher Cache On' : 'Public Device • Memory-Only Session'}
                    </span>
                  </button>

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={openRecoveryModal}
                      className="auth-btn text-[#00F0FF] hover:text-cyan-200 bg-transparent border-none px-3"
                    >
                      Forgot Password?
                    </button>
                    <input
                      ref={quickImportInputRef}
                      type="file"
                      accept=".lifeos,.json"
                      className="hidden"
                      onChange={handleDirectLifeOsImport}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        SoundFX.click();
                        quickImportInputRef.current?.click();
                      }}
                      className="auth-btn text-xs text-[#F5B041] hover:text-[#FCD34D] bg-transparent border-none px-3"
                    >
                      <Upload className="w-3.5 h-3.5 shrink-0" />
                      Import .lifeos Vault
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleClearCachedAndStartFresh}
                    className="auth-btn text-[11px] text-slate-400 hover:text-rose-300 bg-transparent border-none px-3 min-h-[36px]"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    Reset / Clear Cached Auth
                  </button>
                </div>
              </form>
            )}

            {/* TAB 2: REQUEST ACCOUNT */}
            {tab === 'register' && !issuedMemberRecovery && (
              <form onSubmit={handlePublicRegister} autoComplete="off">
                <div className="auth-field">
                  <label htmlFor="reg-fullname" className="auth-label">
                    Full Name
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="reg-fullname"
                      type="text"
                      required
                      autoComplete="off"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="Your full name"
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="reg-username" className="auth-label">
                    Username
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="reg-username"
                      type="text"
                      required
                      autoComplete="off"
                      value={regUsername}
                      onChange={(e) => setRegUsername(e.target.value)}
                      placeholder="unique_username"
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="reg-email" className="auth-label">
                    Email Address
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="reg-email"
                      type="email"
                      required
                      autoComplete="off"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="email@example.com"
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <div className="auth-label-row">
                    <label htmlFor="reg-password" className="auth-label">
                      Strong Master Password
                    </label>
                    <span className={`text-xs font-semibold ${regStrength.valid ? 'text-emerald-400' : 'text-[#F5B041]'}`}>
                      {regStrength.label}
                    </span>
                  </div>
                  <div className="auth-input-row">
                    <input
                      id="reg-password"
                      type={showRegPass ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="10+ chars, upper, lower, # & symbol"
                      className="auth-input"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPass((s) => !s)}
                      aria-label={showRegPass ? 'Hide password' : 'Show password'}
                      className="auth-eye-btn"
                    >
                      {showRegPass ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5 pt-1">
                    {[0, 1, 2, 3, 4].map((idx) => (
                      <div
                        key={idx}
                        className={`h-1.5 rounded-full transition ${
                          idx < regStrength.score ? (regStrength.valid ? 'bg-emerald-400' : 'bg-[#F5B041]') : 'bg-white/10'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                <div className="auth-field">
                  <div className="auth-label-row">
                    <label htmlFor="reg-confirm-password" className="auth-label">
                      Confirm Master Password
                    </label>
                    {regConfirmPassword.length > 0 && (
                      <span
                        className={`text-xs font-semibold ${
                          regPassword === regConfirmPassword ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {regPassword === regConfirmPassword ? 'Matched' : 'Does not match'}
                      </span>
                    )}
                  </div>
                  <div className="auth-input-row">
                    <input
                      id="reg-confirm-password"
                      type={showRegConfirmPass ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={regConfirmPassword}
                      onChange={(e) => setRegConfirmPassword(e.target.value)}
                      placeholder="Re-enter your master password"
                      className="auth-input"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegConfirmPass((s) => !s)}
                      aria-label={showRegConfirmPass ? 'Hide confirm password' : 'Show confirm password'}
                      className="auth-eye-btn"
                    >
                      {showRegConfirmPass ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="reg-secq1" className="auth-label">
                    Security Question 1
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="reg-secq1"
                      type="text"
                      required
                      autoComplete="off"
                      value={regSecQ1}
                      onChange={(e) => setRegSecQ1(e.target.value)}
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="reg-seca1" className="auth-label">
                    Security Answer 1
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="reg-seca1"
                      type="text"
                      required
                      autoComplete="off"
                      value={regSecA1}
                      onChange={(e) => setRegSecA1(e.target.value)}
                      placeholder="Answer 1"
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="reg-secq2" className="auth-label">
                    Security Question 2
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="reg-secq2"
                      type="text"
                      required
                      autoComplete="off"
                      value={regSecQ2}
                      onChange={(e) => setRegSecQ2(e.target.value)}
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="reg-seca2" className="auth-label">
                    Security Answer 2
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="reg-seca2"
                      type="text"
                      required
                      autoComplete="off"
                      value={regSecA2}
                      onChange={(e) => setRegSecA2(e.target.value)}
                      placeholder="Answer 2"
                      className="auth-input"
                    />
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="reg-note" className="auth-label">
                    Reason for Joining / Note to Harun (Optional)
                  </label>
                  <textarea
                    id="reg-note"
                    rows={2}
                    value={regNote}
                    onChange={(e) => setRegNote(e.target.value)}
                    placeholder="Introduce yourself to Harun for access approval..."
                    className="auth-textarea"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="auth-btn w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#F5B041] to-[#D97706] text-slate-950 font-bold disabled:opacity-50"
                >
                  <UserPlus className="w-5 h-5 shrink-0" />
                  {loading ? 'Generating Keys...' : 'Submit Account Request'}
                </button>
              </form>
            )}

            {tab === 'register' && issuedMemberRecovery && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-amber-500/12 border border-amber-400/35">
                  <div className="font-display font-bold text-[#F5B041] text-sm mb-1">
                    Account Request Queued for Approval
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Your request is now <strong>Pending Approval</strong>. Once Harun (Admin) approves your access, you can unlock your isolated vault. Save these recovery keys offline now:
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-black/60 border border-white/15 space-y-3">
                  <div>
                    <div className="text-xs text-slate-400 mb-1">12-Word Master Recovery Key</div>
                    <div className="font-mono text-sm text-[#00F0FF] bg-black/70 p-3 rounded-xl border border-white/10 select-all break-words">
                      {issuedMemberRecovery.words}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400 mb-1">6-Digit Emergency PIN</div>
                    <div className="font-mono text-xl font-bold tracking-[0.2em] text-[#F5B041] select-all">
                      {issuedMemberRecovery.pin}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadRecoveryFile({ ...issuedMemberRecovery, roleLabel: 'Approved Member' })}
                    className="auth-btn w-full rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold px-4"
                  >
                    <Download className="w-4 h-4" />
                    Download Recovery Key (.txt)
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    SoundFX.click();
                    setIdentifier(issuedMemberRecovery.email || issuedMemberRecovery.username);
                    setIssuedMemberRecovery(null);
                    setTab('login');
                  }}
                  className="auth-btn w-full rounded-xl bg-[#00F0FF] text-slate-950 font-bold"
                >
                  Return to Login
                </button>
              </div>
            )}

            {/* TAB 3: CHECK APPROVAL STATUS */}
            {tab === 'status' && (
              <form onSubmit={handleCheckStatus}>
                <div className="auth-field">
                  <label htmlFor="status-query" className="auth-label">
                    Username or Email Address
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="status-query"
                      type="text"
                      required
                      value={statusQuery}
                      onChange={(e) => setStatusQuery(e.target.value)}
                      placeholder="Enter your registered email or username"
                      className="auth-input"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="auth-btn w-full rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold mb-4"
                >
                  <UserCheck className="w-5 h-5 shrink-0" />
                  {loading ? 'Checking...' : 'Check Approval Status'}
                </button>

                {statusResult && (
                  <div className="p-4 rounded-2xl bg-black/55 border border-white/15 text-sm">
                    {!statusResult.found ? (
                      <p className="text-slate-400">No account request found matching that username or email.</p>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="font-semibold text-white">@{statusResult.username}</div>
                          <div className="text-xs text-slate-400 mt-0.5">
                            Requested {statusResult.createdAt?.slice(0, 10)}
                          </div>
                        </div>
                        <div className="font-semibold text-sm">
                          {statusResult.status === 'approved' && (
                            <span className="text-emerald-400 inline-flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4" /> Approved
                            </span>
                          )}
                          {statusResult.status === 'pending' && (
                            <span className="text-[#F5B041] inline-flex items-center gap-1.5">
                              <Clock className="w-4 h-4" /> Pending Harun
                            </span>
                          )}
                          {(statusResult.status === 'rejected' || statusResult.status === 'suspended') && (
                            <span className="text-rose-400">Denied / Suspended</span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </form>
            )}
          </div>
        )}
      </div>

      {/* ================================================================
           DEDICATED ZERO-OVERLAP PASSWORD RECOVERY MODAL
           ================================================================ */}
      {recoveryModalOpen && (
        <div
          id="recoveryModal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="recovery-modal-title"
          className="auth-modal-overlay"
        >
          <div className="auth-card glass-panel rounded-3xl p-5 sm:p-7 shadow-2xl border border-white/20">
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-2.5 min-w-0">
                <KeyRound className="w-5 h-5 text-[#F5B041] shrink-0" />
                <h2 id="recovery-modal-title" className="font-display text-base sm:text-lg font-bold text-white truncate">
                  Password Recovery
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setRecoveryModalOpen(false)}
                aria-label="Close recovery modal"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {recError && (
              <div className="mb-4 p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-rose-200 text-sm flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{recError}</span>
              </div>
            )}

            {recStep === 1 ? (
              <form onSubmit={handleRecoveryLookup} autoComplete="off">
                <p className="text-xs text-slate-300 mb-4 leading-relaxed">
                  Step 1 of 2: Enter your registered Email or Username to load your cryptographic recovery options.
                </p>

                <div className="auth-field">
                  <label htmlFor="rec-identifier" className="auth-label">
                    Email Address or Username
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="rec-identifier"
                      type="text"
                      required
                      autoComplete="off"
                      value={recIdentifier}
                      onChange={(e) => setRecIdentifier(e.target.value)}
                      placeholder="you@example.com or username"
                      className="auth-input"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="auth-btn w-full rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950 font-bold"
                >
                  {loading ? 'Locating Account...' : 'Continue to Verification'}
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleRecoverSubmit} autoComplete="off">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4 p-3 rounded-xl bg-black/45 border border-white/10">
                  <span className="text-xs text-slate-300 truncate">Account: <strong className="text-white">{recIdentifier}</strong></span>
                  <button
                    type="button"
                    onClick={() => {
                      setRecStep(1);
                      setRecError('');
                    }}
                    className="text-xs text-[#00F0FF] hover:underline cursor-pointer"
                  >
                    Change Account
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
                  <button
                    type="button"
                    onClick={() => {
                      SoundFX.click();
                      setRecMethod('key');
                    }}
                    className={`auth-btn rounded-xl border px-3 text-sm font-semibold ${
                      recMethod === 'key'
                        ? 'border-[#00F0FF] bg-[#00F0FF]/15 text-[#00F0FF]'
                        : 'border-white/15 bg-black/30 text-slate-300'
                    }`}
                  >
                    12-Word Key
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      SoundFX.click();
                      setRecMethod('pin');
                    }}
                    className={`auth-btn rounded-xl border px-3 text-sm font-semibold ${
                      recMethod === 'pin'
                        ? 'border-[#00F0FF] bg-[#00F0FF]/15 text-[#00F0FF]'
                        : 'border-white/15 bg-black/30 text-slate-300'
                    }`}
                  >
                    6-Digit PIN + Qs
                  </button>
                </div>

                {recMethod === 'key' ? (
                  <div className="auth-field">
                    <label htmlFor="rec-words" className="auth-label">
                      12-Word Master Recovery Key
                    </label>
                    <textarea
                      id="rec-words"
                      rows={3}
                      required
                      value={recWords}
                      onChange={(e) => setRecWords(e.target.value)}
                      placeholder="Paste all 12 recovery words separated by spaces..."
                      className="auth-textarea font-mono"
                    />
                  </div>
                ) : (
                  <>
                    <div className="auth-field">
                      <label htmlFor="rec-pin" className="auth-label">
                        6-Digit Emergency PIN
                      </label>
                      <div className="auth-input-row">
                        <input
                          id="rec-pin"
                          type="text"
                          inputMode="numeric"
                          required
                          autoComplete="off"
                          value={recPin}
                          onChange={(e) => setRecPin(e.target.value)}
                          placeholder="6-digit PIN"
                          className="auth-input font-mono"
                        />
                      </div>
                    </div>

                    <div className="auth-field">
                      <label htmlFor="rec-a1" className="auth-label">
                        {recLoadedQuestions?.q1 || 'Security Question 1'}
                      </label>
                      <div className="auth-input-row">
                        <input
                          id="rec-a1"
                          type="text"
                          required
                          autoComplete="off"
                          value={recA1}
                          onChange={(e) => setRecA1(e.target.value)}
                          placeholder="Your answer to question 1"
                          className="auth-input"
                        />
                      </div>
                    </div>

                    <div className="auth-field">
                      <label htmlFor="rec-a2" className="auth-label">
                        {recLoadedQuestions?.q2 || 'Security Question 2'}
                      </label>
                      <div className="auth-input-row">
                        <input
                          id="rec-a2"
                          type="text"
                          required
                          autoComplete="off"
                          value={recA2}
                          onChange={(e) => setRecA2(e.target.value)}
                          placeholder="Your answer to question 2"
                          className="auth-input"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="auth-field">
                  <div className="auth-label-row">
                    <label htmlFor="rec-new-pass" className="auth-label">
                      New Strong Master Password
                    </label>
                    <span className={`text-xs font-semibold ${recStrength.valid ? 'text-emerald-400' : 'text-[#F5B041]'}`}>
                      {recStrength.label}
                    </span>
                  </div>
                  <div className="auth-input-row">
                    <input
                      id="rec-new-pass"
                      type={showRecPass ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={recNewPassword}
                      onChange={(e) => setRecNewPassword(e.target.value)}
                      placeholder="10+ chars, upper, lower, # & symbol"
                      className="auth-input"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRecPass((s) => !s)}
                      aria-label={showRecPass ? 'Hide new password' : 'Show new password'}
                      className="auth-eye-btn"
                    >
                      {showRecPass ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                <div className="auth-field">
                  <label htmlFor="rec-confirm-pass" className="auth-label">
                    Confirm New Password
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="rec-confirm-pass"
                      type={showRecConfirmPass ? 'text' : 'password'}
                      required
                      autoComplete="off"
                      value={recConfirmPassword}
                      onChange={(e) => setRecConfirmPassword(e.target.value)}
                      placeholder="Re-enter your new password"
                      className="auth-input"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRecConfirmPass((s) => !s)}
                      aria-label={showRecConfirmPass ? 'Hide confirm password' : 'Show confirm password'}
                      className="auth-eye-btn"
                    >
                      {showRecConfirmPass ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="auth-btn w-full rounded-xl bg-gradient-to-r from-[#F5B041] to-[#D97706] text-slate-950 font-bold"
                >
                  <KeyRound className="w-4 h-4 shrink-0" />
                  {loading ? 'Re-keying Vault...' : 'Reset Master Password'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ================================================================
           DEDICATED ZERO-OVERLAP RESTORE .LIFEOS OWNER BACKUP MODAL
           ================================================================ */}
      {restoreModalOpen && (
        <div
          id="restoreVaultModal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-modal-title"
          className="auth-modal-overlay"
        >
          <div className="auth-card glass-panel rounded-3xl p-5 sm:p-7 shadow-2xl border border-white/20">
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileKey2 className="w-5 h-5 text-[#F5B041] shrink-0" />
                <h2 id="restore-modal-title" className="font-display text-base sm:text-lg font-bold text-white truncate">
                  Restore .lifeos Owner Vault
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setRestoreModalOpen(false)}
                aria-label="Close restore modal"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {restoreError && (
              <div className="mb-4 p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-rose-200 text-sm flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{restoreError}</span>
              </div>
            )}

            <form onSubmit={handleRestoreBackupSubmit} autoComplete="off">
              <div className="auth-field">
                <label className="auth-label">Encrypted Backup File (.lifeos)</label>
                <input
                  ref={restoreFileInputRef}
                  type="file"
                  accept=".lifeos,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setRestoreFile(f);
                    setRestoreError('');
                  }}
                />
                <button
                  type="button"
                  onClick={() => restoreFileInputRef.current?.click()}
                  className="auth-btn w-full rounded-xl bg-black/50 border border-dashed border-[#F5B041]/50 hover:border-[#F5B041] text-[#F5B041] px-4 font-semibold"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span className="truncate">{restoreFile ? restoreFile.name : 'Choose .lifeos Backup File'}</span>
                </button>
              </div>

              <div className="auth-field">
                <label htmlFor="restore-password" className="auth-label">
                  Backup Master Password
                </label>
                <div className="auth-input-row">
                  <input
                    id="restore-password"
                    type={showRestorePass ? 'text' : 'password'}
                    required
                    autoComplete="off"
                    value={restorePassword}
                    onChange={(e) => setRestorePassword(e.target.value)}
                    placeholder="Enter master password for backup"
                    className="auth-input"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRestorePass((s) => !s)}
                    aria-label={showRestorePass ? 'Hide backup password' : 'Show backup password'}
                    className="auth-eye-btn"
                  >
                    {showRestorePass ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="auth-btn w-full rounded-xl bg-gradient-to-r from-[#F5B041] to-[#D97706] text-slate-950 font-bold"
              >
                <ShieldCheck className="w-5 h-5 shrink-0" />
                {loading ? 'Decrypting & Binding...' : 'Restore & Unlock Owner Vault'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
