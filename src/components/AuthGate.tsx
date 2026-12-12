import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Ban,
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
import { evaluatePasswordStrength } from '../utils/crypto';
import { useVault } from '../context/VaultContext';
import { SoundFX } from '../utils/soundfx';
import { fetchWithTimeout, isJsonResponse, safeStorageGet, safeStorageSet } from '../utils/safeWeb';
import {
  BANNED_DEVICE_ERROR,
  LocalUserCredentialRecord,
  OWNER_INIT_STORAGE_KEY,
  OwnerInitResult,
  SecurityAuthEngine,
  TRUSTED_DEVICE_STORAGE_KEY,
} from '../utils/SecurityAuthEngine';
import { getPublicSupabaseBridge, savePublicSupabaseBridge } from '../utils/cloudStorage';
import {
  BrandProductCatalogItem,
  parseProductShareHash,
  resolveProductBySlug,
} from '../utils/brandProductsV9';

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
  const clipboardNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clipboardWipeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Unified AuthEngine Bootstrap & Device Ban Status
  const [bootstrapChecked, setBootstrapChecked] = useState(false);
  const [hasOwner, setHasOwner] = useState<boolean>(() =>
    Boolean(safeStorageGet(OWNER_INIT_STORAGE_KEY) || SecurityAuthEngine.getLocalOwner())
  );
  const [deviceBanned, setDeviceBanned] = useState(false);
  const [deviceBanReason, setDeviceBanReason] = useState(BANNED_DEVICE_ERROR);
  const [currentDeviceId, setCurrentDeviceId] = useState(() => SecurityAuthEngine.getCurrentDeviceId());

  // 3-Tab Auth Gate ('login' | 'register' | 'status')
  const [tab, setTab] = useState<'login' | 'register' | 'status'>('login');
  const [sharedProductPreview, setSharedProductPreview] = useState<BrandProductCatalogItem | null>(() => {
    if (typeof window === 'undefined') return null;
    const slug = parseProductShareHash(window.location.hash);
    return slug ? resolveProductBySlug(slug) : null;
  });

  useEffect(() => {
    const syncProductHash = () => {
      const slug = parseProductShareHash(window.location.hash);
      setSharedProductPreview(slug ? resolveProductBySlug(slug) : null);
    };
    window.addEventListener('hashchange', syncProductHash);
    return () => window.removeEventListener('hashchange', syncProductHash);
  }, []);

  // Login Tab State (strictly empty defaults, zero hardcoded credentials)
  const [loginMode, setLoginMode] = useState<'email' | 'username'>('email');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [trustedDevice, setTrustedDevice] = useState<boolean>(() => {
    const saved = safeStorageGet(TRUSTED_DEVICE_STORAGE_KEY);
    return saved === null ? true : saved === '1';
  });

  // Gated Owner Initialization & Access Modal State (NEVER auto-opened to public visitors)
  const [ownerWizardUnlocked, setOwnerWizardUnlocked] = useState(false);
  const [ownerAccessModalOpen, setOwnerAccessModalOpen] = useState(false);
  const [claimPasscodeInput, setClaimPasscodeInput] = useState('');
  const [showClaimPasscode, setShowClaimPasscode] = useState(false);
  const [claimError, setClaimError] = useState('');
  const verifiedOwnerClaimRef = useRef<{ claimToken?: string; claimCode?: string } | null>(null);
  const [supabaseRestoreOpen, setSupabaseRestoreOpen] = useState(false);
  const [sbRestoreUrl, setSbRestoreUrl] = useState(() => getPublicSupabaseBridge()?.supabaseUrl || '');
  const [sbRestoreKey, setSbRestoreKey] = useState(() => getPublicSupabaseBridge()?.supabaseAnonKey || '');
  const [sbRestoreLoading, setSbRestoreLoading] = useState(false);

  // First-Time Owner Setup Wizard State (3 steps, zero pre-filled credentials)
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
  const [pendingOwnerSession, setPendingOwnerSession] = useState<OwnerInitResult | null>(null);
  const [savedRecoveryConfirmed, setSavedRecoveryConfirmed] = useState(false);

  // Public Request Account Tab State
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
  } | null>(null);

  // Check Status Tab State
  const [statusQuery, setStatusQuery] = useState('');
  const [statusResult, setStatusResult] = useState<{
    found: boolean;
    status?: string;
    username?: string;
    createdAt?: string;
  } | null>(null);

  // 3-Step Password Recovery Modal State
  const [recoveryModalOpen, setRecoveryModalOpen] = useState(false);
  const [recStep, setRecStep] = useState<1 | 2 | 3>(1);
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
  const [restoreRawJson, setRestoreRawJson] = useState<string | null>(null);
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
    SecurityAuthEngine.bootstrap()
      .then((state) => {
        if (!active) return;
        setHasOwner(state.hasOwner);
        setDeviceBanned(state.isBanned);
        setDeviceBanReason(state.banReason || BANNED_DEVICE_ERROR);
        setCurrentDeviceId(state.currentDeviceId);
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

  useEffect(() => {
    return () => {
      if (clipboardNoticeTimerRef.current) clearTimeout(clipboardNoticeTimerRef.current);
      if (clipboardWipeTimerRef.current) clearTimeout(clipboardWipeTimerRef.current);
    };
  }, []);

  const copyText = (text: string, field: 'words' | 'pin') => {
    SoundFX.click();
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedField(field);
    if (clipboardNoticeTimerRef.current) clearTimeout(clipboardNoticeTimerRef.current);
    if (clipboardWipeTimerRef.current) clearTimeout(clipboardWipeTimerRef.current);
    clipboardNoticeTimerRef.current = setTimeout(() => setCopiedField(null), 1800);
    clipboardWipeTimerRef.current = setTimeout(() => {
      navigator.clipboard?.writeText('').catch(() => {});
    }, 15000);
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

    const verifiedClaim = verifiedOwnerClaimRef.current;
    if (!verifiedClaim?.claimToken && !verifiedClaim?.claimCode) {
      setOwnerWizardUnlocked(false);
      setOwnerStep(1);
      setErrorMsg('Owner Claim authorization expired or missing. Unlock via Owner Access first.');
      return;
    }

    setLoading(true);
    try {
      const result = await SecurityAuthEngine.initializeOwner({
        fullName: ownerName,
        username: ownerUsername,
        email: ownerEmail,
        password: ownerPassword,
        secQ1: ownerSecQ1,
        secA1: ownerSecA1,
        secQ2: ownerSecQ2,
        secA2: ownerSecA2,
        claimToken: verifiedClaim.claimToken,
        claimCode: verifiedClaim.claimCode,
      });

      verifiedOwnerClaimRef.current = null;
      SoundFX.chime();
      setSavedRecoveryConfirmed(false);
      setPendingOwnerSession(result);
      setOwnerStep(3);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to initialize Owner Vault.';
      if (msg.includes('banned')) {
        setDeviceBanned(true);
        setDeviceBanReason(msg);
      } else {
        setErrorMsg(msg);
      }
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

  // ==================== DIRECT .LIFEOS IMPORT -> LOGIN GATE ====================

  const handleDirectLifeOsImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (hasOwner) {
      setRestoreFile(file);
      setRestorePassword('');
      setRestoreError('');
      setRestoreModalOpen(true);
      return;
    }

    SoundFX.click();
    setErrorMsg('');
    setInfoMsg('');
    setLoading(true);

    try {
      const rawText = await file.text();
      const imported = SecurityAuthEngine.importLifeOsBackup(rawText);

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
        })
          .then(async (r) => {
            if (!isJsonResponse(r)) return;
          })
          .catch(() => {});
      }

      SoundFX.chime();
      setHasOwner(true);
      setOwnerWizardUnlocked(false);
      setOwnerAccessModalOpen(false);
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

  // ==================== OWNER ACCESS MODAL (PATH A: RESTORE / PATH B: CLAIM) ====================

  const openOwnerAccessModal = () => {
    SoundFX.click();
    setClaimError('');
    setClaimPasscodeInput('');
    setShowClaimPasscode(false);
    setSupabaseRestoreOpen(false);
    setOwnerAccessModalOpen(true);
  };

  const handleVerifyOwnerClaimSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setClaimError('');
    if (hasOwner) {
      setClaimError('An Owner vault already exists on this deployment. Sign in or use Path A to restore your vault.');
      return;
    }
    setLoading(true);
    try {
      const res = await SecurityAuthEngine.verifyOwnerClaimCode(claimPasscodeInput);
      if (!res.ok) {
        setClaimError(res.error || 'Invalid Owner Claim Passcode. Owner initialization blocked.');
        return;
      }
      verifiedOwnerClaimRef.current = {
        claimToken: res.claimToken,
        claimCode: res.claimCode,
      };
      SoundFX.chime();
      setClaimPasscodeInput('');
      setOwnerAccessModalOpen(false);
      setOwnerStep(1);
      setErrorMsg('');
      setOwnerWizardUnlocked(true);
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : 'Owner Claim verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handlePullSupabaseOwnerBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setClaimError('');
    setSbRestoreLoading(true);
    try {
      const rawJson = await SecurityAuthEngine.pullSupabaseOwnerBackup(sbRestoreUrl, sbRestoreKey);
      savePublicSupabaseBridge(sbRestoreUrl, sbRestoreKey);
      SoundFX.chime();
      setRestoreRawJson(rawJson);
      setRestoreFile(null);
      setRestorePassword('');
      setRestoreError('');
      setOwnerAccessModalOpen(false);
      setRestoreModalOpen(true);
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : 'Could not fetch backup snapshot from Supabase.');
    } finally {
      setSbRestoreLoading(false);
    }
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
      const result = await SecurityAuthEngine.login(identifier, password, trustedDevice);
      SoundFX.chime();
      await unlockSession(result.user, result.token, result.vaultKey, result.preloadedVault);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to unlock vault.';
      if (msg.includes('banned')) {
        setDeviceBanned(true);
        setDeviceBanReason(msg);
      } else {
        setErrorMsg(msg);
      }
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
      const recoveryBundle = await SecurityAuthEngine.requestAccount({
        fullName: regName,
        username: regUsername,
        email: regEmail,
        password: regPassword,
        secQ1: regSecQ1,
        secA1: regSecA1,
        secQ2: regSecQ2,
        secA2: regSecA2,
        noteToHarun: regNote,
      });
      SoundFX.chime();
      setIssuedMemberRecovery(recoveryBundle);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to submit account request.';
      if (msg.includes('banned')) {
        setDeviceBanned(true);
        setDeviceBanReason(msg);
      } else {
        setErrorMsg(msg);
      }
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
      const result = await SecurityAuthEngine.checkApprovalStatus(statusQuery);
      setStatusResult(result);
    } catch {
      setErrorMsg('Unable to check approval status right now.');
    } finally {
      setLoading(false);
    }
  };

  // ==================== 3-STEP PASSWORD RECOVERY MODAL ====================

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
      const qs = await SecurityAuthEngine.lookupRecoveryQuestions(recIdentifier);
      setRecLoadedQuestions(qs);
      setRecStep(2);
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Unable to locate account right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecoveryStep2Continue = (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setRecError('');
    if (recMethod === 'key' && recWords.trim().split(/\s+/).length < 6) {
      setRecError('Please enter your complete 12-Word Master Recovery Key.');
      return;
    }
    if (recMethod === 'pin' && (!recPin.trim() || !recA1.trim() || !recA2.trim())) {
      setRecError('Please enter your 6-Digit Emergency PIN and both security question answers.');
      return;
    }
    setRecStep(3);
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
      await SecurityAuthEngine.resetPasswordWithRecovery({
        identifier: recIdentifier,
        method: recMethod,
        words: recWords,
        pin: recPin,
        ans1: recA1,
        ans2: recA2,
        newPassword: recNewPassword,
      });

      SoundFX.chime();
      setRecoveryModalOpen(false);
      setIdentifier(recIdentifier.trim());
      setPassword('');
      setTab('login');
      setInfoMsg('Master Password reset cleanly! Sign in with your new password.');
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Error while resetting password.');
    } finally {
      setLoading(false);
    }
  };

  // ==================== RESTORE .LIFEOS VAULT MODAL ====================

  const openRestoreModal = () => {
    SoundFX.click();
    setRestoreError('');
    setRestoreFile(null);
    setRestoreRawJson(null);
    setRestorePassword('');
    setRestoreModalOpen(true);
  };

  const handleRestoreBackupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    SoundFX.click();
    setRestoreError('');
    if (!restoreFile && !restoreRawJson) {
      setRestoreError('Please choose your .lifeos backup file.');
      return;
    }
    if (!restorePassword) {
      setRestoreError('Enter the Master Password used to lock this backup.');
      return;
    }

    setLoading(true);
    try {
      const text = restoreFile ? await restoreFile.text() : restoreRawJson || '';
      const restored = await SecurityAuthEngine.restoreOwnerVaultWithPassword(text, restorePassword);
      setHasOwner(true);
      setOwnerWizardUnlocked(false);
      setRestoreRawJson(null);
      setRestoreModalOpen(false);
      SoundFX.chime();
      await unlockSession(restored.user, restored.token, restored.vaultKey, restored.vault);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid or corrupted .lifeos backup file.';
      if (msg.includes('banned')) {
        setRestoreModalOpen(false);
        setDeviceBanned(true);
        setDeviceBanReason(msg);
      } else {
        setRestoreError(msg);
      }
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
            <p className="text-sm text-slate-300">Verifying zero-trust vault &amp; device status...</p>
          </div>
        ) : deviceBanned ? (
          /* ================================================================
             BANNED DEVICE ACCESS BLOCKED SCREEN
             ================================================================ */
          <div className="py-4 space-y-4">
            <div className="p-5 rounded-2xl bg-rose-500/15 border border-rose-400/40 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center mx-auto">
                <Ban className="w-6 h-6 text-rose-400" />
              </div>
              <h1 className="font-display text-lg font-extrabold text-rose-200">
                Access Blocked: This device has been banned by the Administrator
              </h1>
              <p className="text-xs text-slate-300 leading-relaxed">
                {deviceBanReason}
              </p>
              <div className="p-2.5 rounded-xl bg-black/50 border border-white/10 text-[11px] font-mono text-slate-400 break-all">
                Device ID: {currentDeviceId}
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                SoundFX.click();
                setLoading(true);
                const state = await SecurityAuthEngine.bootstrap();
                setDeviceBanned(state.isBanned);
                setDeviceBanReason(state.banReason || BANNED_DEVICE_ERROR);
                setLoading(false);
              }}
              disabled={loading}
              className="auth-btn w-full rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-slate-200 text-xs font-semibold"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              {loading ? 'Checking Device Status...' : 'Re-Check Device Access Status'}
            </button>
          </div>
        ) : ownerWizardUnlocked && !hasOwner ? (
          /* ================================================================
             FIRST-TIME OWNER SETUP WIZARD (GATED BEHIND VERIFIED OWNER CLAIM)
             ================================================================ */
          <div>
            <div className="mb-5 p-4 rounded-2xl bg-gradient-to-br from-[#00F0FF]/12 to-[#F5B041]/10 border border-[#00F0FF]/30">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-xs font-mono uppercase tracking-wider text-[#00F0FF]">
                  Verified Owner Setup
                </span>
                {ownerStep !== 3 && (
                  <button
                    type="button"
                    onClick={() => {
                      SoundFX.click();
                      verifiedOwnerClaimRef.current = null;
                      setOwnerWizardUnlocked(false);
                      setErrorMsg('');
                    }}
                    className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Login Gate
                  </button>
                )}
              </div>
              <h1 className="font-display text-lg font-extrabold text-white leading-snug">
                Initialize Harun&apos;s Vault
              </h1>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                Bind your Supreme Owner vault and register this browser as Device #1 (Primary Owner Device).
              </p>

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
                    Full Name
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
                    Username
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
                    Email Address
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
                    Owner Vault Encrypted &amp; Device #1 Registered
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
              </div>
            )}
          </div>
        ) : (
          /* ================================================================
             RETURNING-USER & PUBLIC AUTH GATE (3 WELL-SPACED TABS)
             ================================================================ */
          <div>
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
                    Your request is strictly <strong>Pending Approval</strong>. Once Harun (Admin) approves your access, you can unlock your isolated vault. Save these recovery keys offline now:
                  </p>
                  {issuedMemberRecovery.supabaseSynced && (
                    <p className="text-[11px] text-emerald-300 mt-2 font-medium">
                      ✓ Synced to Harun&apos;s cloud approval queue automatically.
                    </p>
                  )}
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
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => downloadRecoveryFile({ ...issuedMemberRecovery, roleLabel: 'Approved Member' })}
                      className="auth-btn w-full rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold px-3 text-xs"
                    >
                      <Download className="w-4 h-4 shrink-0" />
                      Recovery Key (.txt)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        SoundFX.click();
                        const payload = SecurityAuthEngine.buildAdminSyncPayload([issuedMemberRecovery.record]);
                        const blob = new Blob([payload], { type: 'application/json' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `request-${issuedMemberRecovery.username.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'user'}.adminsync`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="auth-btn w-full rounded-xl bg-[#00F0FF]/12 hover:bg-[#00F0FF]/20 border border-[#00F0FF]/35 text-[#00F0FF] font-semibold px-3 text-xs"
                    >
                      <Upload className="w-4 h-4 shrink-0" />
                      Request File (.adminsync)
                    </button>
                  </div>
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
              <form onSubmit={handleCheckStatus} autoComplete="off">
                <div className="auth-field">
                  <label htmlFor="status-query" className="auth-label">
                    Username or Email Address
                  </label>
                  <div className="auth-input-row">
                    <input
                      id="status-query"
                      type="text"
                      required
                      autoComplete="off"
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

            {/* DISCREET OWNER ACCESS ENTRY AT BOTTOM OF LOGIN GATE */}
            <div className="mt-5 pt-4 border-t border-white/10 flex flex-col items-center">
              <button
                type="button"
                onClick={openOwnerAccessModal}
                className="auth-btn w-full rounded-xl bg-black/35 hover:bg-[#F5B041]/12 border border-white/10 hover:border-[#F5B041]/40 text-xs text-slate-300 hover:text-[#F5B041] font-medium px-3 transition"
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0 text-[#F5B041]" />
                <span>Owner Access: Claim / Restore Sanctuary</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================
           DEDICATED 3-STEP ZERO-OVERLAP PASSWORD RECOVERY MODAL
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
            <div className="flex items-center justify-between gap-3 mb-4">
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

            {/* 3-Step Recovery Progress Indicator */}
            <div className="grid grid-cols-3 gap-1.5 mb-4">
              {[
                { step: 1, label: '1. Account' },
                { step: 2, label: '2. Verify Key' },
                { step: 3, label: '3. New Pass' },
              ].map((s) => (
                <div
                  key={s.step}
                  className={`py-1.5 px-2 rounded-lg text-center text-[11px] font-semibold border ${
                    recStep === s.step
                      ? 'bg-[#00F0FF]/20 border-[#00F0FF] text-[#00F0FF]'
                      : recStep > s.step
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                      : 'bg-black/35 border-white/10 text-slate-400'
                  }`}
                >
                  {s.label}
                </div>
              ))}
            </div>

            {recError && (
              <div className="mb-4 p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-rose-200 text-sm flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{recError}</span>
              </div>
            )}

            {recStep === 1 && (
              <form onSubmit={handleRecoveryLookup} autoComplete="off">
                <p className="text-xs text-slate-300 mb-4 leading-relaxed">
                  Step 1 of 3: Enter your registered Email or Username to load your cryptographic recovery options.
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
                  {loading ? 'Locating Account...' : 'Continue to Key Verification'}
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </form>
            )}

            {recStep === 2 && (
              <form onSubmit={handleRecoveryStep2Continue} autoComplete="off">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4 p-3 rounded-xl bg-black/45 border border-white/10">
                  <span className="text-xs text-slate-300 truncate">
                    Account: <strong className="text-white">{recIdentifier}</strong>
                  </span>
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

                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      SoundFX.click();
                      setRecStep(1);
                    }}
                    className="auth-btn flex-1 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 font-semibold px-4"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back
                  </button>
                  <button
                    type="submit"
                    className="auth-btn flex-[2] rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950 font-bold px-4"
                  >
                    Continue to New Password
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>
              </form>
            )}

            {recStep === 3 && (
              <form onSubmit={handleRecoverSubmit} autoComplete="off">
                <p className="text-xs text-slate-300 mb-4 leading-relaxed">
                  Step 3 of 3: Choose a strong new Master Password (10+ chars, upper, lower, number, symbol).
                </p>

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

                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      SoundFX.click();
                      setRecStep(2);
                    }}
                    className="auth-btn flex-1 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 font-semibold px-4"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="auth-btn flex-[2] rounded-xl bg-gradient-to-r from-[#F5B041] to-[#D97706] text-slate-950 font-bold px-4"
                  >
                    <KeyRound className="w-4 h-4 shrink-0" />
                    {loading ? 'Re-keying Vault...' : 'Reset Master Password'}
                  </button>
                </div>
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
                <div className="auth-btn w-full rounded-xl bg-black/50 border border-dashed border-[#F5B041]/50 hover:border-[#F5B041] text-[#F5B041] px-4 font-semibold">
                  {restoreRawJson && !restoreFile ? (
                    <span className="truncate">Encrypted Cloud Backup Snapshot Ready</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => restoreFileInputRef.current?.click()}
                      className="w-full flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-4 h-4 shrink-0" />
                      <span className="truncate">{restoreFile ? restoreFile.name : 'Choose .lifeos Backup File'}</span>
                    </button>
                  )}
                </div>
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

      {/* ================================================================
           OWNER ACCESS MODAL (PATH A: RESTORE .LIFEOS / SUPABASE | PATH B: CLAIM CODE)
           ================================================================ */}
      {ownerAccessModalOpen && (
        <div
          id="ownerAccessModal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="owner-access-title"
          className="auth-modal-overlay"
        >
          <div className="auth-card glass-panel rounded-3xl p-5 sm:p-7 shadow-2xl border border-[#F5B041]/30 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldCheck className="w-5 h-5 text-[#F5B041] shrink-0" />
                <h2 id="owner-access-title" className="font-display text-base sm:text-lg font-bold text-white truncate">
                  Owner Access: Claim / Restore Sanctuary
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setOwnerAccessModalOpen(false)}
                aria-label="Close owner access modal"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {claimError && (
              <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-rose-200 text-xs sm:text-sm flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{claimError}</span>
              </div>
            )}

            {/* Path A: Restore Existing Owner Vault */}
            <div className="p-4 rounded-2xl bg-black/50 border border-[#F5B041]/30 space-y-3">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#F5B041]">
                  Path A · Existing Sanctuary
                </div>
                <h3 className="font-display text-sm font-bold text-white mt-0.5">
                  Restore Owner Vault (.lifeos / Supabase)
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Already initialized? Import your encrypted backup file or pull your cloud vault snapshot to unlock immediately.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    SoundFX.click();
                    setOwnerAccessModalOpen(false);
                    openRestoreModal();
                  }}
                  className="auth-btn w-full rounded-xl bg-gradient-to-r from-[#F5B041] to-[#D97706] text-slate-950 font-bold text-xs px-3"
                >
                  <FileKey2 className="w-4 h-4 shrink-0" />
                  Restore .lifeos File
                </button>
                <button
                  type="button"
                  onClick={() => {
                    SoundFX.click();
                    setClaimError('');
                    setSupabaseRestoreOpen((prev) => !prev);
                  }}
                  className="auth-btn w-full rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-xs px-3"
                >
                  <Upload className="w-4 h-4 shrink-0 text-[#00F0FF]" />
                  Supabase Cloud Restore
                </button>
              </div>

              {supabaseRestoreOpen && (
                <form onSubmit={handlePullSupabaseOwnerBackup} className="pt-2 border-t border-white/10 space-y-2.5" autoComplete="off">
                  <div className="auth-field">
                    <label htmlFor="sb-restore-url" className="auth-label">
                      Supabase Project URL
                    </label>
                    <div className="auth-input-row">
                      <input
                        id="sb-restore-url"
                        type="url"
                        required
                        autoComplete="off"
                        value={sbRestoreUrl}
                        onChange={(e) => setSbRestoreUrl(e.target.value)}
                        placeholder="https://xxxxx.supabase.co"
                        className="auth-input text-xs"
                      />
                    </div>
                  </div>
                  <div className="auth-field">
                    <label htmlFor="sb-restore-key" className="auth-label">
                      Supabase Anon Public Key
                    </label>
                    <div className="auth-input-row">
                      <input
                        id="sb-restore-key"
                        type="password"
                        required
                        autoComplete="off"
                        value={sbRestoreKey}
                        onChange={(e) => setSbRestoreKey(e.target.value)}
                        placeholder="eyJhbGci..."
                        className="auth-input text-xs"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={sbRestoreLoading}
                    className="auth-btn w-full rounded-xl bg-[#00F0FF]/15 hover:bg-[#00F0FF]/25 border border-[#00F0FF]/40 text-[#00F0FF] font-semibold text-xs"
                  >
                    {sbRestoreLoading ? 'Fetching Cloud Snapshot...' : 'Pull Encrypted Snapshot from Supabase'}
                  </button>
                </form>
              )}
            </div>

            {/* Path B: Initialize New Owner Vault (Passcode Gated) */}
            <div className="p-4 rounded-2xl bg-black/50 border border-[#00F0FF]/25 space-y-3">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#00F0FF]">
                  Path B · Fresh Deployment Setup
                </div>
                <h3 className="font-display text-sm font-bold text-white mt-0.5">
                  Initialize New Owner Vault
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Enter your private Owner Claim Passcode to unlock first-time Supreme Owner setup.
                </p>
              </div>

              {hasOwner ? (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-xs text-emerald-300">
                  An Owner Vault is already initialized on this environment. Sign in on the Login tab or restore a backup via Path A.
                </div>
              ) : (
                <form onSubmit={handleVerifyOwnerClaimSubmit} autoComplete="off" className="space-y-3">
                  <div className="auth-field mb-0">
                    <label htmlFor="owner-claim-code" className="auth-label">
                      Owner Claim Passcode
                    </label>
                    <div className="auth-input-row">
                      <input
                        id="owner-claim-code"
                        type={showClaimPasscode ? 'text' : 'password'}
                        required
                        autoComplete="off"
                        value={claimPasscodeInput}
                        onChange={(e) => setClaimPasscodeInput(e.target.value)}
                        placeholder="Enter private owner claim passcode"
                        className="auth-input"
                      />
                      <button
                        type="button"
                        onClick={() => setShowClaimPasscode((s) => !s)}
                        aria-label={showClaimPasscode ? 'Hide claim passcode' : 'Show claim passcode'}
                        className="auth-eye-btn"
                      >
                        {showClaimPasscode ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="auth-btn w-full rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950 font-bold text-xs"
                  >
                    <KeyRound className="w-4 h-4 shrink-0" />
                    {loading ? 'Verifying Passcode...' : 'Verify & Unlock Owner Setup'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* READ-ONLY BRAND COLLECTION PRODUCT SHOWCASE PREVIEW (#product=...) */}
      {sharedProductPreview && (
        <div
          id="v9_public_product_preview"
          role="dialog"
          aria-modal="true"
          aria-label="Brand Product Showcase"
          className="auth-modal-overlay"
        >
          <div className="auth-card glass-panel rounded-3xl p-6 shadow-2xl border border-[#00F0FF]/40 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: sharedProductPreview.accentHex }}
                >
                  Harun Brand Collection · {sharedProductPreview.category}
                </div>
                <h2 className="font-display text-xl font-extrabold text-white mt-1">
                  {sharedProductPreview.title}
                </h2>
                <p className="text-xs font-semibold text-[#F5B041] mt-0.5">{sharedProductPreview.tagline}</p>
              </div>
              <button
                type="button"
                onClick={() => setSharedProductPreview(null)}
                aria-label="Close product showcase"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{sharedProductPreview.description}</p>

            <ul className="space-y-1.5 bg-black/40 p-3.5 rounded-2xl border border-white/10">
              {sharedProductPreview.highlights.map((h) => (
                <li key={h} className="text-xs text-slate-200 flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: sharedProductPreview.accentHex }} />
                  <span>{h}</span>
                </li>
              ))}
            </ul>

            <button
              type="button"
              onClick={() => setSharedProductPreview(null)}
              className="auth-btn w-full rounded-xl bg-[#00F0FF] text-slate-950 font-bold"
            >
              <Lock className="w-4 h-4 shrink-0" />
              Sign In to Unlock Full Experience
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
