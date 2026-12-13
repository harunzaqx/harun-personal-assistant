import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookMarked,
  CalendarDays,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Flame,
  Heart,
  ImagePlus,
  KeyRound,
  Lock,
  Pin,
  Plus,
  Scale,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Unlock,
  Users,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { useAI } from '../context/AIContext';
import { ethiopianToGregorian, toEthiopianDate } from '../utils/ethiopianDate';
import { sha256Hex } from '../utils/crypto';
import { SoundFX } from '../utils/soundfx';
import { createDefaultFeaturesV7, createDefaultFeaturesV8 } from '../data/seedData';
import { sanitizePlainText } from '../utils/sanitize';
import { FeelingsAndRadarPanel } from '../components/featuresV10/FeelingsAndRadarPanel';
import { SecretStorePanel } from '../components/featuresV10/SecretStorePanel';
import {
  canAutoCloudUpload,
  DEFAULT_CLOUDINARY_FOLDER,
  resolveCloudConnectorConfig,
  uploadToCloudinary,
} from '../utils/cloudStorage';
import { formatBytesCompact } from '../utils/offlineAudioDB';
import { getMediaBlobUrlFromIDB, saveMediaBlobToIDB } from '../utils/offlineMediaCache';
import {
  DecisionOptionV8,
  DistractionLogEntry,
  FamilyCareContactV8,
  HabitChallengeV8,
  LawOfWisdomCategory,
  TrustedCircleContact,
  WeeklyDigestEntry,
  WisdomRuleEntry,
} from '../types/vault';

export const LifeMirrorView: React.FC = () => {
  const {
    vault,
    updateVault,
    metrics,
    incrementUpload,
    decrementUpload,
    registerBackHandler,
    unregisterBackHandler,
  } = useVault();
  const { sendMessageToSpruce } = useAI();
  const [tab, setTab] = useState<'mirror' | 'diary' | 'skills' | 'family' | 'shadow' | 'wisdom_focus' | 'feelings_radar' | 'secret_store'>('mirror');

  useEffect(() => {
    if (tab !== 'mirror') {
      registerBackHandler('mirror_subtab', () => setTab('mirror'));
    } else {
      unregisterBackHandler('mirror_subtab');
    }
    return () => unregisterBackHandler('mirror_subtab');
  }, [registerBackHandler, tab, unregisterBackHandler]);

  // V8 Features State Hooks
  const [challengeTitle, setChallengeTitle] = useState('');
  const [challengeCat, setChallengeCat] = useState<HabitChallengeV8['category']>('Discipline');
  const [newBookTitle, setNewBookTitle] = useState('');
  const [newBookAuthor, setNewBookAuthor] = useState('');
  const [newBookPages, setNewBookPages] = useState(200);
  const [newBookPace, setNewBookPace] = useState(15);
  const [expandedBookId, setExpandedBookId] = useState<string | null>(null);
  const [familyName, setFamilyName] = useState('');
  const [familyRelation, setFamilyRelation] = useState<FamilyCareContactV8['relation']>('Sibling');
  const [familyBday, setFamilyBday] = useState('01-15');
  const [familyPromises, setFamilyPromises] = useState('');
  const [lawFilter, setLawFilter] = useState<'All' | LawOfWisdomCategory>('All');
  const [lawCategory, setLawCategory] = useState<LawOfWisdomCategory>('Study');
  const [lawText, setLawText] = useState('');
  const [decisionTitle, setDecisionTitle] = useState('');
  const [optAName, setOptAName] = useState('');
  const [optAPros, setOptAPros] = useState('');
  const [optACons, setOptACons] = useState('');
  const [optAImpact, setOptAImpact] = useState(8);
  const [optACost, setOptACost] = useState(7);
  const [optATime, setOptATime] = useState(7);
  const [optAAlign, setOptAAlign] = useState(9);
  const [optBName, setOptBName] = useState('');
  const [optBPros, setOptBPros] = useState('');
  const [optBCons, setOptBCons] = useState('');
  const [optBImpact, setOptBImpact] = useState(6);
  const [optBCost, setOptBCost] = useState(8);
  const [optBTime, setOptBTime] = useState(8);
  const [optBAlign, setOptBAlign] = useState(6);
  const [spruceDecisionLoadingId, setSpruceDecisionLoadingId] = useState<string | null>(null);

  // Feature #4: Wisdom Rules Board
  const [wisdomRuleInput, setWisdomRuleInput] = useState('');

  // Feature #8: Screen-Time & Distraction Firewall Logger
  const [focusStudyMin, setFocusStudyMin] = useState(90);
  const [focusDistractMin, setFocusDistractMin] = useState(25);
  const [focusNote, setFocusNote] = useState('');

  // Feature #9: Network, Mentors & Trusted Circle Directory
  const [circleName, setCircleName] = useState('');
  const [circleRole, setCircleRole] = useState('');
  const [circleMet, setCircleMet] = useState('');
  const [circleAdvice, setCircleAdvice] = useState('');
  const [circleHelp, setCircleHelp] = useState('');
  const [circleFollowUp, setCircleFollowUp] = useState('');
  const [circleContact, setCircleContact] = useState('');

  // Feature #12: Weekly Life Review & Growth Scorecard
  const [digestWin, setDigestWin] = useState('');
  const [digestLesson, setDigestLesson] = useState('');
  const [digestFocus, setDigestFocus] = useState('');

  // Ethiopian Calendar Converter
  const [gregInput, setGregInput] = useState(new Date().toISOString().slice(0, 10));
  const [ethYear, setEthYear] = useState(2019);
  const [ethMonth, setEthMonth] = useState(4);
  const [ethDay, setEthDay] = useState(1);

  // Forms
  const [winInput, setWinInput] = useState('');
  const [promiseInput, setPromiseInput] = useState('');
  const [diaryTitle, setDiaryTitle] = useState('');
  const [diaryBody, setDiaryBody] = useState('');
  const [capsuleTitle, setCapsuleTitle] = useState('');
  const [capsuleBody, setCapsuleBody] = useState('');
  const [capsuleDate, setCapsuleDate] = useState('2027-06-01');
  const [motherNote, setMotherNote] = useState('');
  const [docName, setDocName] = useState('');
  const [docExpiry, setDocExpiry] = useState('2028-01-01');
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Double-Locked Shadow & Password Vault
  const [shadowUnlocked, setShadowUnlocked] = useState(false);
  const [shadowPinInput, setShadowPinInput] = useState('');
  const [shadowErr, setShadowErr] = useState('');
  const [shameTitle, setShameTitle] = useState('');
  const [shameRefl, setShameRefl] = useState('');
  const [pwLabel, setPwLabel] = useState('');
  const [pwUser, setPwUser] = useState('');
  const [pwPass, setPwPass] = useState('');
  const [pwCat, setPwCat] = useState<'Family / Mother' | 'Banking' | 'School / Wi-Fi' | 'Recovery'>('Family / Mother');
  const [revealedPwId, setRevealedPwId] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState('');
  const [photoErr, setPhotoErr] = useState('');
  const [photoStatus, setPhotoStatus] = useState('');
  const [offlinePhotoUrls, setOfflinePhotoUrls] = useState<Record<string, string>>({});
  const clipboardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (tab === 'shadow') {
      document.body.classList.add('lifeos-vault-print-blocked');
    } else {
      document.body.classList.remove('lifeos-vault-print-blocked');
    }
    return () => {
      document.body.classList.remove('lifeos-vault-print-blocked');
    };
  }, [tab]);

  useEffect(() => {
    return () => {
      if (clipboardTimerRef.current) clearTimeout(clipboardTimerRef.current);
    };
  }, []);

  if (!vault) return null;

  const parsedGreg = gregInput ? new Date(`${gregInput}T12:00:00`) : new Date();
  const safeGreg = Number.isNaN(parsedGreg.getTime()) ? new Date() : parsedGreg;
  const ethConverted = toEthiopianDate(safeGreg);
  const safeEthDate = ethiopianToGregorian(
    Math.max(1900, Math.min(2200, Number.isFinite(ethYear) ? ethYear : 2019)),
    Math.max(1, Math.min(13, Number.isFinite(ethMonth) ? ethMonth : 1)),
    Math.max(1, Math.min(30, Number.isFinite(ethDay) ? ethDay : 1))
  );
  const gregFromEth = Number.isNaN(safeEthDate.getTime()) ? '' : safeEthDate.toISOString().slice(0, 10);

  const handlePhotoUpload = (file: File) => {
    setPhotoErr('');
    setPhotoStatus('');
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      setPhotoErr('Unsupported file type. Choose a PNG, JPG, WebP, or GIF image.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setPhotoErr('Image exceeds the 8 MB upload limit.');
      return;
    }
    incrementUpload();
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = async () => {
      const momentId = `mom_${Date.now()}`;
      const cleanTitle = sanitizePlainText(file.name.replace(/\.[^.]+$/, ''), 120) || 'Saved Moment';
      const todayStr = new Date().toISOString().slice(0, 10);
      try {
        const canvas = document.createElement('canvas');
        const maxW = 720;
        const scale = Math.min(1, maxW / Math.max(1, img.width));
        canvas.width = Math.max(1, img.width * scale);
        canvas.height = Math.max(1, img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.72);
        const compressedBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82)
        );
        await saveMediaBlobToIDB(momentId, compressedBlob || file, { kind: 'moment' });

        if (canAutoCloudUpload(vault)) {
          setPhotoStatus('Uploading photo to Cloudinary (25 GB)...');
          const cfg = resolveCloudConnectorConfig(vault.finance.cloudConnectors);
          const cloudRes = await uploadToCloudinary(file, DEFAULT_CLOUDINARY_FOLDER, {
            cloudName: cfg.cloudName,
            uploadPreset: cfg.uploadPreset,
            fileName: file.name,
          });
          if (cloudRes.ok) {
            await saveMediaBlobToIDB(momentId, compressedBlob || file, {
              kind: 'moment',
              cloudUrl: cloudRes.secureUrl,
            });
            updateVault((prev) => ({
              ...prev,
              mirror: {
                ...prev.mirror,
                moments: [
                  {
                    id: momentId,
                    title: cleanTitle,
                    caption: 'Saved Moment',
                    imageDataUrl: cloudRes.secureUrl,
                    cloudUrl: cloudRes.secureUrl,
                    cloudBytes: cloudRes.bytes,
                    cloudPublicId: cloudRes.publicId,
                    date: todayStr,
                  },
                  ...prev.mirror.moments,
                ],
              },
            }));
            setPhotoStatus(`Saved & synced "${cleanTitle}" to Cloudinary (${formatBytesCompact(cloudRes.bytes)}).`);
            SoundFX.chime();
            return;
          }
          setPhotoStatus(`${cloudRes.error || 'Cloud upload skipped'} — stored locally offline.`);
        }

        updateVault((prev) => ({
          ...prev,
          mirror: {
            ...prev.mirror,
            moments: [
              { id: momentId, title: cleanTitle, caption: 'Saved Moment', imageDataUrl: compressed, date: todayStr },
              ...prev.mirror.moments,
            ],
          },
        }));
        SoundFX.chime();
      } finally {
        URL.revokeObjectURL(url);
        decrementUpload();
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      decrementUpload();
      setPhotoErr('Could not decode selected image.');
    };
    img.src = url;
  };

  const unlockShadowVault = async (e: React.FormEvent) => {
    e.preventDefault();
    setShadowErr('');
    if (!shadowPinInput.trim()) return;
    const h = await sha256Hex(shadowPinInput.trim());
    if (!vault.shadowVault.pinHash) {
      // First-time PIN setup
      updateVault((prev) => ({
        ...prev,
        shadowVault: { ...prev.shadowVault, pinHash: h },
      }));
      setShadowUnlocked(true);
      setShadowPinInput('');
      SoundFX.chime();
      return;
    }
    if (h === vault.shadowVault.pinHash) {
      setShadowUnlocked(true);
      setShadowPinInput('');
      SoundFX.chime();
    } else {
      SoundFX.lock();
      setShadowErr('Incorrect Shadow Vault PIN.');
    }
  };

  const copyWithAutoWipe = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedNotice(`Copied "${label}" — clipboard will auto-wipe in 15s.`);
    SoundFX.click();
    if (clipboardTimerRef.current) clearTimeout(clipboardTimerRef.current);
    clipboardTimerRef.current = setTimeout(() => {
      navigator.clipboard?.writeText('').catch(() => {});
      setCopiedNotice('Clipboard wiped for zero-trust safety.');
    }, 15000);
  };

  const generateStrongPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%^&*';
    const arr = new Uint32Array(16);
    crypto.getRandomValues(arr);
    setPwPass(Array.from(arr, (n) => chars[n % chars.length]).join(''));
  };

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Mirror of Myself, Ethiopian Calendar & Vaults</h1>
          <p className="text-sm text-slate-400">
            Level {metrics.lifeLevel} ({vault.mirror.xp} XP) · Self-Trust {metrics.selfTrustPct}% · {ethConverted.formatted}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'mirror', label: 'Mirror, Promises & Heatmap' },
          { id: 'diary', label: 'Diary & Time Capsules' },
          { id: 'skills', label: 'Skills, Books & Vocab' },
          { id: 'family', label: 'Mother Care, Docs & Moments' },
          { id: 'shadow', label: 'Double-Locked Shame & Passwords' },
          { id: 'wisdom_focus', label: 'Wisdom, Firewall, Circle & Review' },
          { id: 'feelings_radar', label: 'Feelings, AI Radar & Legacy' },
          { id: 'secret_store', label: 'Secret Store (PIN)' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => { SoundFX.click(); setTab(t.id as typeof tab); }}
            className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold cursor-pointer ${
              tab === t.id ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: MIRROR OF MYSELF, ETHIOPIAN DUAL CALENDAR, PROMISES & 365-DAY HEATMAP */}
      {tab === 'mirror' && (
        <div className="space-y-5">
          {/* Personal Manifesto */}
          <div className="glass-panel rounded-2xl p-5 space-y-2">
            <div className="text-xs font-semibold text-[#F5B041]">Personal Manifesto</div>
            <textarea
              rows={3}
              value={vault.mirror.manifesto}
              onChange={(e) => updateVault((p) => ({ ...p, mirror: { ...p.mirror, manifesto: e.target.value } }))}
              className="w-full p-3 rounded-xl bg-black/40 border border-white/10 text-sm text-white leading-relaxed"
            />
          </div>

          {/* Gregorian <-> Ethiopian 13-Month Dual Calendar */}
          <div className="glass-panel rounded-2xl p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="space-y-2">
              <div className="font-display font-bold text-white text-sm flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-[#00F0FF]" /> Gregorian → Ethiopian (13 Months incl. Pagume)
              </div>
              <input type="date" value={gregInput} onChange={(e) => setGregInput(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
              <div className="p-3 rounded-xl bg-[#00F0FF]/10 border border-[#00F0FF]/30 text-sm font-bold text-[#00F0FF]">
                {ethConverted.monthName} {ethConverted.day}, {ethConverted.year} E.C.
              </div>
            </div>
            <div className="space-y-2">
              <div className="font-display font-bold text-white text-sm">Ethiopian → Gregorian</div>
              <div className="grid grid-cols-3 gap-2">
                <input type="number" value={ethYear} onChange={(e) => setEthYear(Number(e.target.value))} placeholder="Year" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
                <input type="number" min={1} max={13} value={ethMonth} onChange={(e) => setEthMonth(Number(e.target.value))} placeholder="Month 1-13" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
                <input type="number" min={1} max={30} value={ethDay} onChange={(e) => setEthDay(Number(e.target.value))} placeholder="Day" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
              </div>
              <div className="p-3 rounded-xl bg-[#F5B041]/10 border border-[#F5B041]/30 text-sm font-mono font-bold text-[#F5B041]">
                Gregorian: {gregFromEth}
              </div>
            </div>
          </div>

          {/* Promises to Myself (Self-Trust %) & Wins Jar */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <div className="flex justify-between items-center">
                <h3 className="font-display font-bold text-white text-sm">“Promises to Myself” Contract</h3>
                <span className="font-mono text-sm font-bold text-emerald-400">Self-Trust: {metrics.selfTrustPct}%</span>
              </div>
              <div className="flex gap-2">
                <input type="text" value={promiseInput} onChange={(e) => setPromiseInput(e.target.value)} placeholder="Make a strict promise to yourself..." className="flex-1 min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
                <button
                  type="button"
                  onClick={() => {
                    if (!promiseInput.trim()) return;
                    updateVault((p) => ({
                      ...p,
                      mirror: { ...p.mirror, promises: [{ id: `pr_${Date.now()}`, statement: promiseInput.trim(), keptCount: 1, brokenCount: 0, active: true }, ...p.mirror.promises] },
                    }));
                    setPromiseInput('');
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Bind
                </button>
              </div>
              <div className="space-y-2">
                {vault.mirror.promises.map((pr) => (
                  <div key={pr.id} className="p-3 rounded-xl bg-black/40 border border-white/10 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="text-white font-semibold">{pr.statement}</div>
                      <div className="text-[11px] font-mono text-slate-400">Kept: {pr.keptCount} · Broken: {pr.brokenCount}</div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          SoundFX.chime();
                          updateVault((p) => ({
                            ...p,
                            mirror: {
                              ...p.mirror,
                              xp: p.mirror.xp + 25,
                              promises: p.mirror.promises.map((x) => (x.id === pr.id ? { ...x, keptCount: x.keptCount + 1 } : x)),
                            },
                          }));
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-semibold cursor-pointer"
                      >
                        Kept
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateVault((p) => ({
                            ...p,
                            mirror: {
                              ...p.mirror,
                              promises: p.mirror.promises.map((x) => (x.id === pr.id ? { ...x, brokenCount: x.brokenCount + 1 } : x)),
                            },
                          }))
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 font-semibold cursor-pointer"
                      >
                        Broken
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#F5B041]" /> Wins & Gratitude Jar
              </h3>
              <div className="flex gap-2">
                <input type="text" value={winInput} onChange={(e) => setWinInput(e.target.value)} placeholder="Log a win or Alhamdulillah moment..." className="flex-1 min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
                <button
                  type="button"
                  onClick={() => {
                    if (!winInput.trim()) return;
                    SoundFX.chime();
                    updateVault((p) => ({
                      ...p,
                      mirror: {
                        ...p.mirror,
                        xp: p.mirror.xp + 10,
                        winsGratitude: [{ id: `wg_${Date.now()}`, text: winInput.trim(), date: new Date().toISOString().slice(0, 10) }, ...p.mirror.winsGratitude],
                      },
                    }));
                    setWinInput('');
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Drop In Jar
                </button>
              </div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {vault.mirror.winsGratitude.map((w) => (
                  <div key={w.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-200">
                    <span className="font-mono text-[#F5B041]">{w.date}</span> · {w.text}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 365-Day Habit & Study Consistency Heatmap (last 90-day grid preview + log today) */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-[#00F0FF]" /> Habit & Study Consistency Heatmap
              </h3>
              <button
                type="button"
                onClick={() => {
                  const today = new Date().toISOString().slice(0, 10);
                  updateVault((p) => ({
                    ...p,
                    mirror: {
                      ...p.mirror,
                      heatmapDates: { ...p.mirror.heatmapDates, [today]: Math.min(4, (p.mirror.heatmapDates[today] || 0) + 1) },
                    },
                  }));
                }}
                className="min-h-[36px] px-3 rounded-xl bg-[#00F0FF]/20 text-[#00F0FF] text-xs font-semibold cursor-pointer"
              >
                + Boost Today’s Streak
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {Array.from({ length: 90 }, (_, i) => {
                const d = new Date(Date.now() - (89 - i) * 86400000).toISOString().slice(0, 10);
                const lvl = vault.mirror.heatmapDates[d] || 0;
                const cls =
                  lvl >= 4 ? 'bg-[#00F0FF]' : lvl === 3 ? 'bg-[#00F0FF]/70' : lvl === 2 ? 'bg-[#00F0FF]/40' : lvl === 1 ? 'bg-[#00F0FF]/20' : 'bg-white/5';
                return <div key={d} title={`${d}: Level ${lvl}`} className={`w-3 h-3 rounded-sm ${cls}`} />;
              })}
            </div>
          </div>

          {/* V8: Interactive 30-Day Discipline & Habit Challenge Arena */}
          {(() => {
            const v8 = vault.featuresV8 || createDefaultFeaturesV8();
            const toggleChallengeDay = (challengeId: string, dayNum: number) => {
              SoundFX.chime();
              updateVault((prev) => {
                const curV8 = prev.featuresV8 || createDefaultFeaturesV8();
                let xpGain = 0;
                const nextChallenges = curV8.challenges.map((c) => {
                  if (c.id !== challengeId) return c;
                  const exists = c.checkedDays.includes(dayNum);
                  const nextDays = exists
                    ? c.checkedDays.filter((d) => d !== dayNum)
                    : [...c.checkedDays, dayNum].sort((a, b) => a - b);
                  if (!exists) {
                    xpGain = nextDays.length === 30 ? 60 : 10;
                  }
                  return { ...c, checkedDays: nextDays };
                });
                return {
                  ...prev,
                  mirror: { ...prev.mirror, xp: prev.mirror.xp + xpGain },
                  featuresV8: { ...curV8, challenges: nextChallenges },
                };
              });
            };

            const activateShield = (challengeId: string) => {
              SoundFX.chime();
              updateVault((prev) => {
                const curV8 = prev.featuresV8 || createDefaultFeaturesV8();
                return {
                  ...prev,
                  featuresV8: {
                    ...curV8,
                    challenges: curV8.challenges.map((c) => {
                      if (c.id !== challengeId || !c.streakShieldAvailable) return c;
                      const nextMissing = Array.from({ length: 30 }, (_, i) => i + 1).find(
                        (d) => !c.checkedDays.includes(d)
                      );
                      if (!nextMissing) return c;
                      return {
                        ...c,
                        streakShieldAvailable: false,
                        shieldUsedDay: nextMissing,
                        checkedDays: [...c.checkedDays, nextMissing].sort((a, b) => a - b),
                      };
                    }),
                  },
                };
              });
            };

            const addChallenge = () => {
              const clean = sanitizePlainText(challengeTitle, 80);
              if (!clean) return;
              const entry: HabitChallengeV8 = {
                id: `v8_ch_${Date.now()}`,
                title: clean,
                category: challengeCat,
                startDate: new Date().toISOString().slice(0, 10),
                checkedDays: [],
                shieldUsedDay: null,
                streakShieldAvailable: true,
              };
              updateVault((prev) => {
                const curV8 = prev.featuresV8 || createDefaultFeaturesV8();
                return { ...prev, featuresV8: { ...curV8, challenges: [entry, ...curV8.challenges] } };
              });
              setChallengeTitle('');
              SoundFX.chime();
            };

            return (
              <section id="v8_habit_challenge_arena" className="glass-panel rounded-2xl p-5 space-y-4 border border-[#00F0FF]/25">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                      <Trophy className="w-5 h-5 text-[#F5B041]" /> 30-Day Discipline Challenge Arena
                    </h3>
                    <p className="text-xs text-slate-400">
                      Check off daily bricks (+10 XP/day, +60 XP on Day 30 Champion). Each challenge carries 1 emergency Streak Shield.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={challengeTitle}
                    onChange={(e) => setChallengeTitle(e.target.value)}
                    placeholder="New 30-Day Challenge (e.g. Zero Sugar or 15 Pages Quran/day)"
                    className="flex-1 min-w-[200px] min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                  />
                  <select
                    value={challengeCat}
                    onChange={(e) => setChallengeCat(e.target.value as HabitChallengeV8['category'])}
                    className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-[#00F0FF]"
                  >
                    <option value="Discipline">Discipline</option>
                    <option value="Ibada">Ibada</option>
                    <option value="Study">Study</option>
                    <option value="Finance">Finance</option>
                    <option value="Health">Health</option>
                  </select>
                  <button
                    type="button"
                    onClick={addChallenge}
                    className="min-h-[40px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    + Start 30-Day Quest
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {v8.challenges.map((ch) => {
                    const completed = ch.checkedDays.length;
                    const champion = completed >= 30;
                    return (
                      <div key={ch.id} className="p-4 rounded-2xl bg-black/45 border border-white/10 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                              {ch.title}
                              {champion && (
                                <span className="px-2 py-0.5 rounded bg-[#F5B041] text-slate-950 text-[10px] font-extrabold">
                                  CHAMPION 30/30
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {ch.category} · Started {ch.startDate} · {completed}/30 Days
                            </div>
                          </div>
                          {ch.streakShieldAvailable ? (
                            <button
                              type="button"
                              onClick={() => activateShield(ch.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-500/20 border border-indigo-400/40 text-[10px] font-bold text-indigo-200 flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <Shield className="w-3 h-3" /> Use Streak Shield
                            </button>
                          ) : (
                            <span className="text-[10px] font-mono text-slate-500 shrink-0">
                              {ch.shieldUsedDay ? `Shield used D${ch.shieldUsedDay}` : 'Shield spent'}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-10 gap-1.5">
                          {Array.from({ length: 30 }, (_, idx) => {
                            const dayNum = idx + 1;
                            const done = ch.checkedDays.includes(dayNum);
                            const shielded = ch.shieldUsedDay === dayNum;
                            return (
                              <button
                                key={dayNum}
                                type="button"
                                onClick={() => toggleChallengeDay(ch.id, dayNum)}
                                title={`Day ${dayNum}${shielded ? ' (Streak Shielded)' : ''}`}
                                className={`h-7 rounded-md font-mono text-[10px] font-bold transition cursor-pointer ${
                                  shielded
                                    ? 'bg-indigo-500/40 border border-indigo-300 text-white'
                                    : done
                                    ? 'bg-emerald-500 text-slate-950'
                                    : 'bg-white/5 hover:bg-white/15 text-slate-400'
                                }`}
                              >
                                {dayNum}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })()}
        </div>
      )}

      {/* TAB 2: DIARY & TIME CAPSULES */}
      {tab === 'diary' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-white text-sm">Encrypted Private Diary</h3>
            <input type="text" value={diaryTitle} onChange={(e) => setDiaryTitle(e.target.value)} placeholder="Entry Title" className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <textarea rows={4} value={diaryBody} onChange={(e) => setDiaryBody(e.target.value)} placeholder="Write honestly..." className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <button
              type="button"
              onClick={() => {
                if (!diaryBody.trim()) return;
                SoundFX.chime();
                updateVault((p) => ({
                  ...p,
                  mirror: {
                    ...p.mirror,
                    diaryEntries: [{ id: `d_${Date.now()}`, title: diaryTitle || 'Daily Reflection', body: diaryBody, mood: 'Focused', date: new Date().toISOString().slice(0, 10) }, ...p.mirror.diaryEntries],
                  },
                }));
                setDiaryTitle(''); setDiaryBody('');
              }}
              className="min-h-[42px] px-5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
            >
              Seal Diary Entry
            </button>
            <div className="space-y-2 max-h-52 overflow-y-auto">
              {vault.mirror.diaryEntries.map((d) => (
                <div key={d.id} className="p-3 rounded-xl bg-black/40 border border-white/10 text-xs">
                  <div className="font-semibold text-[#00F0FF]">{d.title} · {d.date}</div>
                  <p className="text-slate-200 mt-1">{d.body}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-bold text-white text-sm">Future-Self Time-Capsule Letters</h3>
              <span className="text-[11px] font-mono text-[#00F0FF]">
                {vault.voiceMemos.length} Voice Memos in Study Studio
              </span>
            </div>
            {(() => {
              const todayStr = new Date().toISOString().slice(0, 10);
              const unlockedCount = vault.mirror.timeCapsules.filter((tc) => todayStr >= tc.unlockDate).length;
              if (unlockedCount === 0) return null;
              return (
                <div
                  id="v8_capsule_unlock_banner"
                  className="p-3 rounded-xl bg-gradient-to-r from-[#F5B041]/25 via-emerald-500/20 to-[#00F0FF]/20 border border-[#F5B041]/50 text-xs text-white flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4 text-[#F5B041] shrink-0" />
                  <span>
                    <strong>Time Capsule Unlocked!</strong> {unlockedCount} letter{unlockedCount > 1 ? 's' : ''} from your past self {unlockedCount > 1 ? 'are' : 'is'} ready to read below.
                  </span>
                </div>
              );
            })()}
            <input type="text" value={capsuleTitle} onChange={(e) => setCapsuleTitle(e.target.value)} placeholder="Letter Subject" className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <input type="date" value={capsuleDate} onChange={(e) => setCapsuleDate(e.target.value)} className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
            <textarea rows={3} value={capsuleBody} onChange={(e) => setCapsuleBody(e.target.value)} placeholder="Message to future Harun..." className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <button
              type="button"
              onClick={() => {
                if (!capsuleBody.trim()) return;
                SoundFX.chime();
                updateVault((p) => ({
                  ...p,
                  mirror: {
                    ...p.mirror,
                    timeCapsules: [{ id: `tc_${Date.now()}`, title: capsuleTitle || 'To Future Self', body: capsuleBody, unlockDate: capsuleDate, createdAt: new Date().toISOString().slice(0, 10) }, ...p.mirror.timeCapsules],
                  },
                }));
                setCapsuleTitle(''); setCapsuleBody('');
              }}
              className="min-h-[42px] px-5 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
            >
              Lock Time Capsule
            </button>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {vault.mirror.timeCapsules.map((tc) => {
                const todayStr = new Date().toISOString().slice(0, 10);
                const locked = todayStr < tc.unlockDate;
                const daysLeft = Math.max(
                  0,
                  Math.ceil((new Date(`${tc.unlockDate}T00:00:00`).getTime() - new Date(`${todayStr}T00:00:00`).getTime()) / 86400000)
                );
                return (
                  <div
                    key={tc.id}
                    className={`p-3 rounded-xl border text-xs ${
                      locked
                        ? 'bg-gradient-to-br from-rose-950/35 to-black/60 border-rose-400/30'
                        : 'bg-emerald-500/10 border-emerald-400/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#F5B041]">{tc.title}</span>
                      <span className={`font-mono text-[10px] px-2 py-0.5 rounded ${locked ? 'bg-rose-500/20 text-rose-200' : 'bg-emerald-500/20 text-emerald-300'}`}>
                        {locked ? `Wax Seal · ${daysLeft}d left` : `Unlocked ${tc.unlockDate}`}
                      </span>
                    </div>
                    <p className="text-slate-300 mt-1.5">
                      {locked ? `🔒 Do Not Open Until ${tc.unlockDate} (Written ${tc.createdAt})` : tc.body}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SKILLS, BOOKS, TRILINGUAL VOCAB & SKILL TREE VISUALIZER */}
      {tab === 'skills' && (() => {
        const v8 = vault.featuresV8 || createDefaultFeaturesV8();

        const handleAddBook = () => {
          const cleanTitle = sanitizePlainText(newBookTitle, 100);
          if (!cleanTitle) return;
          const bookId = `bk_${Date.now()}`;
          const safeTotal = Math.max(10, Number(newBookPages) || 200);
          const safePace = Math.max(1, Number(newBookPace) || 15);
          updateVault((p) => {
            const curV8 = p.featuresV8 || createDefaultFeaturesV8();
            return {
              ...p,
              mirror: {
                ...p.mirror,
                books: [
                  { id: bookId, title: cleanTitle, author: sanitizePlainText(newBookAuthor, 80) || 'Author', pagesRead: 0, totalPages: safeTotal },
                  ...p.mirror.books,
                ],
              },
              featuresV8: {
                ...curV8,
                bookMeta: {
                  ...curV8.bookMeta,
                  [bookId]: { dailyPacePages: safePace, lessons: ['', '', ''] },
                },
              },
            };
          });
          setNewBookTitle('');
          setNewBookAuthor('');
          SoundFX.chime();
        };

        const updateBookMeta = (bookId: string, dailyPacePages: number, lessons: string[]) => {
          updateVault((p) => {
            const curV8 = p.featuresV8 || createDefaultFeaturesV8();
            return {
              ...p,
              featuresV8: {
                ...curV8,
                bookMeta: {
                  ...curV8.bookMeta,
                  [bookId]: { dailyPacePages: Math.max(1, dailyPacePages || 10), lessons },
                },
              },
            };
          });
        };

        const practiceSkillTreeNode = (nodeId: string) => {
          SoundFX.chime();
          updateVault((p) => {
            const curV8 = p.featuresV8 || createDefaultFeaturesV8();
            return {
              ...p,
              mirror: { ...p.mirror, xp: p.mirror.xp + 10 },
              featuresV8: {
                ...curV8,
                skillTree: curV8.skillTree.map((n) => (n.id === nodeId ? { ...n, hoursPracticed: n.hoursPracticed + 1 } : n)),
              },
            };
          });
        };

        const toggleSubSkill = (nodeId: string, subId: string) => {
          SoundFX.click();
          updateVault((p) => {
            const curV8 = p.featuresV8 || createDefaultFeaturesV8();
            return {
              ...p,
              featuresV8: {
                ...curV8,
                skillTree: curV8.skillTree.map((n) =>
                  n.id === nodeId
                    ? {
                        ...n,
                        subSkills: n.subSkills.map((s) => (s.id === subId ? { ...s, unlocked: !s.unlocked } : s)),
                      }
                    : n
                ),
              },
            };
          });
        };

        return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="glass-panel rounded-2xl p-5 space-y-3">
                <h3 className="font-display font-bold text-white text-sm">20-Hour Skill Sprints</h3>
                {vault.mirror.skills.map((sk) => (
                  <div key={sk.id} className="p-3 rounded-xl bg-black/40 border border-white/10 space-y-2">
                    <div className="flex justify-between text-xs font-semibold text-white">
                      <span>{sk.name}</span>
                      <span className="font-mono text-[#00F0FF]">{sk.hoursLogged}/{sk.targetHours}h</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateVault((p) => ({
                          ...p,
                          mirror: { ...p.mirror, xp: p.mirror.xp + 10, skills: p.mirror.skills.map((x) => (x.id === sk.id ? { ...x, hoursLogged: x.hoursLogged + 1 } : x)) },
                        }))
                      }
                      className="px-3 py-1 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] text-xs cursor-pointer"
                    >
                      +1 Hour Practiced (+10 XP)
                    </button>
                  </div>
                ))}
              </div>

              {/* V8 Enhanced Book Tracker */}
              <div id="v8_book_tracker" className="glass-panel rounded-2xl p-5 space-y-3">
                <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                  <BookMarked className="w-4 h-4 text-[#F5B041]" /> Book Tracker &amp; Pace Forecaster
                </h3>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={newBookTitle}
                    onChange={(e) => setNewBookTitle(e.target.value)}
                    placeholder="Book / PDF Title"
                    className="col-span-2 min-h-[36px] px-2.5 rounded-lg bg-black/50 border border-white/15 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={newBookAuthor}
                    onChange={(e) => setNewBookAuthor(e.target.value)}
                    placeholder="Author"
                    className="min-h-[36px] px-2.5 rounded-lg bg-black/50 border border-white/15 text-xs text-white"
                  />
                  <div className="flex gap-1">
                    <input
                      type="number"
                      min={10}
                      value={newBookPages}
                      onChange={(e) => setNewBookPages(Number(e.target.value))}
                      title="Total Pages"
                      className="w-1/2 min-h-[36px] px-2 rounded-lg bg-black/50 border border-white/15 text-xs font-mono text-white"
                    />
                    <input
                      type="number"
                      min={1}
                      value={newBookPace}
                      onChange={(e) => setNewBookPace(Number(e.target.value))}
                      title="Daily Pages Pace"
                      className="w-1/2 min-h-[36px] px-2 rounded-lg bg-black/50 border border-white/15 text-xs font-mono text-[#F5B041]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddBook}
                    className="col-span-2 min-h-[36px] rounded-lg bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    + Add Book to Shelf
                  </button>
                </div>

                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {vault.mirror.books.map((bk) => {
                    const meta = v8.bookMeta[bk.id] || { dailyPacePages: 15, lessons: ['', '', ''] };
                    const remaining = Math.max(0, bk.totalPages - bk.pagesRead);
                    const estDays = Math.ceil(remaining / Math.max(1, meta.dailyPacePages));
                    const finishDate = new Date(Date.now() + estDays * 86400000).toISOString().slice(0, 10);
                    const pct = Math.min(100, Math.round((bk.pagesRead / Math.max(1, bk.totalPages)) * 100));
                    const isOpen = expandedBookId === bk.id;
                    return (
                      <div key={bk.id} className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-2">
                        <div className="flex justify-between items-start gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">{bk.title}</div>
                            <div className="text-[11px] text-slate-400">
                              {bk.author} · {bk.pagesRead}/{bk.totalPages}p ({pct}%)
                            </div>
                          </div>
                          <span className="text-[10px] font-mono text-emerald-300 shrink-0">
                            {remaining === 0 ? 'Finished!' : `Est. ${finishDate}`}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div className="h-full bg-[#F5B041]" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              updateVault((p) => ({
                                ...p,
                                mirror: { ...p.mirror, books: p.mirror.books.map((x) => (x.id === bk.id ? { ...x, pagesRead: Math.min(x.totalPages, x.pagesRead + 10) } : x)) },
                              }))
                            }
                            className="px-2.5 py-1 rounded-lg bg-[#F5B041]/20 text-[#F5B041] text-xs font-semibold cursor-pointer"
                          >
                            +10 Pages
                          </button>
                          <label className="text-[10px] text-slate-400 flex items-center gap-1">
                            Pace/day:
                            <input
                              type="number"
                              min={1}
                              max={200}
                              value={meta.dailyPacePages}
                              onChange={(e) => updateBookMeta(bk.id, Number(e.target.value), meta.lessons)}
                              className="w-12 px-1.5 py-0.5 rounded bg-black/60 border border-white/15 font-mono text-white text-[11px]"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => setExpandedBookId(isOpen ? null : bk.id)}
                            className="text-[11px] text-[#00F0FF] hover:underline cursor-pointer"
                          >
                            {isOpen ? 'Hide Lessons' : 'Top 3 Lessons'}
                          </button>
                        </div>
                        {isOpen && (
                          <div className="space-y-1.5 pt-2 border-t border-white/10">
                            {[0, 1, 2].map((li) => (
                              <input
                                key={li}
                                type="text"
                                value={meta.lessons[li] || ''}
                                onChange={(e) => {
                                  const next = [...(meta.lessons || ['', '', ''])];
                                  next[li] = e.target.value;
                                  updateBookMeta(bk.id, meta.dailyPacePages, next);
                                }}
                                placeholder={`Key Lesson #${li + 1}...`}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-black/60 border border-white/15 text-[11px] text-slate-200"
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-5 space-y-3">
                <h3 className="font-display font-bold text-white text-sm">Trilingual Vocabulary (EN / OM / አማርኛ)</h3>
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {vault.mirror.vocab.map((v) => (
                    <div key={v.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 text-xs">
                      <span className="text-[#00F0FF] font-semibold">{v.en}</span> · <span className="text-emerald-300">{v.om}</span> · <span className="text-[#F5B041]">{v.am}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* V8: Personal Skill Tree & Mastery Roadmap Visualizer */}
            <section id="v8_skill_tree_visualizer" className="glass-panel rounded-2xl p-5 space-y-4 border border-[#00F0FF]/25">
              <div>
                <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-[#00F0FF]" /> Personal Skill Tree &amp; 6-Pillar Mastery Visualizer
                </h3>
                <p className="text-xs text-slate-400">
                  Grow mastery hours across all 6 core pillars, unlock sub-skills (+10 XP per practice hour), and track your next concrete milestone.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {v8.skillTree.map((node) => {
                  const pct = Math.min(100, Math.round((node.hoursPracticed / Math.max(1, node.targetHours)) * 100));
                  const unlockedCount = node.subSkills.filter((s) => s.unlocked).length;
                  return (
                    <div
                      key={node.id}
                      className="p-4 rounded-2xl bg-black/45 border border-white/10 hover:border-[#00F0FF]/40 transition space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#F5B041]">{node.pillar}</div>
                          <div className="font-display font-bold text-sm text-white mt-0.5">{node.name}</div>
                        </div>
                        <span className="font-mono text-xs font-bold text-[#00F0FF] shrink-0">
                          {node.hoursPracticed}/{node.targetHours}h
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-[#00F0FF] to-[#10B981]" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="space-y-1.5">
                        <div className="text-[10px] text-slate-400 font-semibold">
                          Sub-Skills ({unlockedCount}/{node.subSkills.length} Unlocked)
                        </div>
                        {node.subSkills.map((sub) => (
                          <label key={sub.id} className="flex items-center gap-2 text-xs cursor-pointer">
                            <input
                              type="checkbox"
                              checked={sub.unlocked}
                              onChange={() => toggleSubSkill(node.id, sub.id)}
                              className="w-3.5 h-3.5 accent-[#10B981]"
                            />
                            <span className={sub.unlocked ? 'text-emerald-300 font-semibold' : 'text-slate-400'}>{sub.label}</span>
                          </label>
                        ))}
                      </div>
                      <div className="p-2.5 rounded-xl bg-white/5 text-[11px] text-slate-300">
                        <strong className="text-[#00F0FF]">Next Milestone:</strong> {node.nextMilestone}
                      </div>
                      <button
                        type="button"
                        onClick={() => practiceSkillTreeNode(node.id)}
                        className="w-full min-h-[38px] rounded-xl bg-[#00F0FF]/15 hover:bg-[#00F0FF]/25 text-[#00F0FF] font-bold text-xs cursor-pointer"
                      >
                        +1 Hr Deep Practice (+10 XP)
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        );
      })()}

      {/* TAB 4: MOTHER CARE, ICE & VITAL DOCS, SAVED MOMENTS */}
      {tab === 'family' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
              <Heart className="w-4 h-4 text-rose-400" /> Family & Mother Care Log
            </h3>
            <div className="flex gap-2">
              <input type="text" value={motherNote} onChange={(e) => setMotherNote(e.target.value)} placeholder="Errand, health check, gift, or care note..." className="flex-1 min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
              <button
                type="button"
                onClick={() => {
                  if (!motherNote.trim()) return;
                  SoundFX.chime();
                  updateVault((p) => ({
                    ...p,
                    mirror: {
                      ...p.mirror,
                      motherCareLogs: [{ id: `mc_${Date.now()}`, note: motherNote.trim(), category: 'Care', date: new Date().toISOString().slice(0, 10) }, ...p.mirror.motherCareLogs],
                    },
                  }));
                  setMotherNote('');
                }}
                className="min-h-[42px] px-4 rounded-xl bg-rose-500 text-white font-bold text-xs cursor-pointer"
              >
                Log Care
              </button>
            </div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {vault.mirror.motherCareLogs.map((m) => (
                <div key={m.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-200">
                  <span className="font-mono text-rose-300">{m.date}</span> · {m.note}
                </div>
              ))}
            </div>
          </div>

          {/* V8: Upgraded Emergency ICE Medical Profile + Vital Docs Expiry Countdown */}
          <div id="v8_ice_medical_card" className="glass-panel rounded-2xl p-5 space-y-4">
            <h3 className="font-display font-bold text-white text-sm">Emergency ICE Medical &amp; Vital Docs Expiry</h3>
            {(() => {
              const v8 = vault.featuresV8 || createDefaultFeaturesV8();
              const todayStr = new Date().toISOString().slice(0, 10);
              const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
              const updateMedical = (patch: Partial<typeof v8.iceMedical>) => {
                updateVault((p) => {
                  const curV8 = p.featuresV8 || createDefaultFeaturesV8();
                  return { ...p, featuresV8: { ...curV8, iceMedical: { ...curV8.iceMedical, ...patch } } };
                });
              };
              return (
                <>
                  <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-400/25">
                    <label className="text-[10px] text-rose-200">
                      Blood Type
                      <input
                        type="text"
                        value={v8.iceMedical.bloodType}
                        onChange={(e) => updateMedical({ bloodType: e.target.value })}
                        className="w-full mt-0.5 px-2 py-1.5 rounded-lg bg-black/55 border border-white/15 text-xs font-mono text-white"
                      />
                    </label>
                    <label className="text-[10px] text-rose-200">
                      Doctor / Clinic Phone
                      <input
                        type="text"
                        value={v8.iceMedical.doctorPhone}
                        onChange={(e) => updateMedical({ doctorPhone: e.target.value })}
                        className="w-full mt-0.5 px-2 py-1.5 rounded-lg bg-black/55 border border-white/15 text-xs font-mono text-white"
                      />
                    </label>
                    <label className="text-[10px] text-rose-200">
                      Preferred Hospital
                      <input
                        type="text"
                        value={v8.iceMedical.emergencyHospital}
                        onChange={(e) => updateMedical({ emergencyHospital: e.target.value })}
                        className="w-full mt-0.5 px-2 py-1.5 rounded-lg bg-black/55 border border-white/15 text-xs text-white"
                      />
                    </label>
                    <label className="text-[10px] text-rose-200">
                      Allergies
                      <input
                        type="text"
                        value={v8.iceMedical.allergies}
                        onChange={(e) => updateMedical({ allergies: e.target.value })}
                        className="w-full mt-0.5 px-2 py-1.5 rounded-lg bg-black/55 border border-white/15 text-xs text-white"
                      />
                    </label>
                  </div>

                  <div className="flex gap-2">
                    <input type="text" value={docName} onChange={(e) => setDocName(e.target.value)} placeholder="ID / Passport / Certificate" className="flex-1 min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
                    <input type="date" value={docExpiry} onChange={(e) => setDocExpiry(e.target.value)} className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
                    <button
                      type="button"
                      onClick={() => {
                        if (!docName.trim()) return;
                        updateVault((p) => ({
                          ...p,
                          mirror: { ...p.mirror, vitalDocs: [{ id: `vd_${Date.now()}`, name: docName.trim(), docNumber: 'VERIFIED', expiryDate: docExpiry }, ...p.mirror.vitalDocs] },
                        }));
                        setDocName('');
                      }}
                      className="min-h-[42px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {vault.mirror.vitalDocs.map((vd) => {
                      const expMs = vd.expiryDate ? new Date(`${vd.expiryDate}T00:00:00`).getTime() : NaN;
                      const daysLeft = Number.isNaN(expMs) ? null : Math.ceil((expMs - todayMs) / 86400000);
                      const badgeCls =
                        daysLeft === null
                          ? 'text-[#F5B041]'
                          : daysLeft <= 0
                          ? 'bg-rose-500/20 text-rose-300 px-2 py-0.5 rounded'
                          : daysLeft <= 30
                          ? 'bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded'
                          : 'bg-emerald-500/15 text-emerald-300 px-2 py-0.5 rounded';
                      return (
                        <div key={vd.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 flex justify-between items-center gap-2 text-xs">
                          <span className="text-white font-semibold">{vd.name}</span>
                          <div className="flex items-center gap-2 font-mono text-[11px]">
                            <span className="text-slate-400">{vd.expiryDate}</span>
                            {daysLeft !== null && (
                              <span className={badgeCls}>
                                {daysLeft <= 0 ? 'Expired' : `${daysLeft}d left`}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>

          {/* V8: Family & Loved Ones "Honor & Connect" Care Log */}
          {(() => {
            const v8 = vault.featuresV8 || createDefaultFeaturesV8();
            const todayStr = new Date().toISOString().slice(0, 10);
            const todayMs = new Date(`${todayStr}T00:00:00`).getTime();

            const addFamilyContact = () => {
              const clean = sanitizePlainText(familyName, 70);
              if (!clean) return;
              const entry: FamilyCareContactV8 = {
                id: `v8_fam_${Date.now()}`,
                name: clean,
                relation: familyRelation,
                birthday: familyBday || '01-01',
                promisesMade: sanitizePlainText(familyPromises, 180) || 'Call & encourage warmly.',
                lastCheckedInDate: todayStr,
                notes: '',
              };
              updateVault((p) => {
                const curV8 = p.featuresV8 || createDefaultFeaturesV8();
                return { ...p, featuresV8: { ...curV8, familyContacts: [entry, ...curV8.familyContacts] } };
              });
              setFamilyName('');
              setFamilyPromises('');
              SoundFX.chime();
            };

            const checkInContact = (contactId: string) => {
              SoundFX.chime();
              updateVault((p) => {
                const curV8 = p.featuresV8 || createDefaultFeaturesV8();
                return {
                  ...p,
                  mirror: { ...p.mirror, xp: p.mirror.xp + 15 },
                  featuresV8: {
                    ...curV8,
                    familyContacts: curV8.familyContacts.map((fc) =>
                      fc.id === contactId ? { ...fc, lastCheckedInDate: todayStr } : fc
                    ),
                  },
                };
              });
            };

            return (
              <div id="v8_honor_connect_tracker" className="lg:col-span-2 glass-panel rounded-2xl p-5 space-y-4 border border-rose-400/25">
                <div>
                  <h3 className="font-display font-bold text-white text-sm flex items-center gap-2">
                    <Heart className="w-4 h-4 text-rose-400" /> Family &amp; Loved Ones “Honor &amp; Connect” Log
                  </h3>
                  <p className="text-xs text-slate-400">
                    Track birthdays, promises made to Mother &amp; loved ones, and live days since your last check-in (+15 XP per check-in).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={familyName}
                    onChange={(e) => setFamilyName(e.target.value)}
                    placeholder="Name *"
                    className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                  />
                  <select
                    value={familyRelation}
                    onChange={(e) => setFamilyRelation(e.target.value as FamilyCareContactV8['relation'])}
                    className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-[#00F0FF]"
                  >
                    <option value="Mother">Mother</option>
                    <option value="Father">Father</option>
                    <option value="Sibling">Sibling</option>
                    <option value="Friend">Friend</option>
                    <option value="Mentor">Mentor</option>
                  </select>
                  <input
                    type="text"
                    value={familyBday}
                    onChange={(e) => setFamilyBday(e.target.value)}
                    placeholder="Birthday MM-DD"
                    className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                  />
                  <button
                    type="button"
                    onClick={addFamilyContact}
                    className="min-h-[40px] px-4 rounded-xl bg-rose-500 text-white font-bold text-xs cursor-pointer"
                  >
                    + Add Loved One
                  </button>
                  <input
                    type="text"
                    value={familyPromises}
                    onChange={(e) => setFamilyPromises(e.target.value)}
                    placeholder="Promise / Care commitment made..."
                    className="sm:col-span-4 min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {v8.familyContacts.map((fc) => {
                    const lastMs = fc.lastCheckedInDate ? new Date(`${fc.lastCheckedInDate}T00:00:00`).getTime() : todayMs;
                    const daysSince = Math.max(0, Math.floor((todayMs - lastMs) / 86400000));
                    return (
                      <div key={fc.id} className="p-3.5 rounded-xl bg-black/45 border border-white/10 space-y-2 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-white">{fc.name} <span className="text-rose-300 font-normal">({fc.relation})</span></div>
                            <div className="text-[11px] font-mono text-slate-400">
                              Bday: {fc.birthday} · Checked in {daysSince === 0 ? 'Today' : `${daysSince}d ago`}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => checkInContact(fc.id)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-bold text-[11px] cursor-pointer shrink-0"
                          >
                            Checked In Today (+15 XP)
                          </button>
                        </div>
                        <div className="text-slate-300"><strong className="text-[#F5B041]">Promise:</strong> {fc.promisesMade}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* Saved Moments Photo Gallery */}
          <div className="lg:col-span-2 glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-white text-sm">Saved Moments Photo Gallery (Auto-Compressed)</h3>
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="min-h-[40px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <ImagePlus className="w-4 h-4" /> Upload Photo
              </button>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handlePhotoUpload(f);
                }}
              />
            </div>
            {photoErr && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-200">
                {photoErr}
              </div>
            )}
            {photoStatus && (
              <div className="p-2.5 rounded-xl bg-[#00F0FF]/12 border border-[#00F0FF]/30 text-xs text-[#00F0FF]">
                {photoStatus}
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {vault.mirror.moments.map((mom) => {
                const imgSrc = offlinePhotoUrls[mom.id] || mom.cloudUrl || mom.imageDataUrl;
                return (
                  <div key={mom.id} className="rounded-2xl overflow-hidden bg-black/50 border border-white/10">
                    <img
                      src={imgSrc}
                      alt={mom.title}
                      className="w-full h-32 object-cover"
                      onError={async () => {
                        if (offlinePhotoUrls[mom.id]) return;
                        const cachedUrl = await getMediaBlobUrlFromIDB(mom.id);
                        if (cachedUrl) {
                          setOfflinePhotoUrls((prev) => ({ ...prev, [mom.id]: cachedUrl }));
                        }
                      }}
                    />
                    <div className="p-2 text-[11px]">
                      <div className="font-semibold text-white truncate">{mom.title}</div>
                      <div className="flex items-center justify-between gap-1 text-slate-400">
                        <span>{mom.date}</span>
                        {mom.cloudUrl && (
                          <span className="text-[10px] font-mono text-emerald-300">
                            Cloud{mom.cloudBytes ? ` · ${formatBytesCompact(mom.cloudBytes)}` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: DOUBLE-LOCKED SHAME & PASSWORD VAULT (PRINT BLOCKED) */}
      {tab === 'shadow' && (
        <div className="block-print-vault space-y-5">
          {!shadowUnlocked ? (
            <form onSubmit={unlockShadowVault} className="glass-panel rounded-3xl p-8 max-w-md mx-auto text-center space-y-4 border border-rose-400/30">
              <Lock className="w-10 h-10 text-rose-400 mx-auto" />
              <h3 className="font-display text-lg font-bold text-white">Double-Locked Shadow & Password Vault</h3>
              <p className="text-xs text-slate-400">
                {vault.shadowVault.pinHash
                  ? 'Enter your Secondary Vault PIN to unlock Shame Logs & Family Passwords.'
                  : 'Create your Secondary Vault PIN for double-locked protection.'}
              </p>
              {shadowErr && <div className="text-xs text-rose-400">{shadowErr}</div>}
              <input
                type="password"
                value={shadowPinInput}
                onChange={(e) => setShadowPinInput(e.target.value)}
                placeholder="Secondary Vault PIN"
                className="w-full min-h-[44px] px-4 rounded-xl bg-black/60 border border-white/15 text-center font-mono text-white"
              />
              <button type="submit" className="w-full min-h-[46px] rounded-xl bg-rose-500 text-white font-bold text-sm cursor-pointer">
                {vault.shadowVault.pinHash ? 'Unlock Secondary Vault' : 'Set Secondary PIN & Enter'}
              </button>
            </form>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div className="text-xs text-emerald-400 font-semibold flex items-center gap-1.5">
                  <Unlock className="w-4 h-4" /> Secondary Vault Unlocked · Printing Strictly Blocked
                </div>
                <button type="button" onClick={() => setShadowUnlocked(false)} className="min-h-[38px] px-3 rounded-xl bg-white/10 text-xs text-white cursor-pointer">
                  Relock Vault
                </button>
              </div>
              {copiedNotice && <div className="p-3 rounded-xl bg-[#00F0FF]/15 text-xs text-[#00F0FF]">{copiedNotice}</div>}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Shame & Shadow Log */}
                <div className="glass-panel rounded-2xl p-5 space-y-3">
                  <h4 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-rose-400" /> Shame & Shadow Reflection Log
                  </h4>
                  <input type="text" value={shameTitle} onChange={(e) => setShameTitle(e.target.value)} placeholder="Private flaw or mistake to confront..." className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
                  <textarea rows={2} value={shameRefl} onChange={(e) => setShameRefl(e.target.value)} placeholder="Honest root cause & lesson..." className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
                  <button
                    type="button"
                    onClick={() => {
                      if (!shameTitle.trim()) return;
                      updateVault((p) => ({
                        ...p,
                        shadowVault: {
                          ...p.shadowVault,
                          shameLogs: [{ id: `sh_${Date.now()}`, title: shameTitle.trim(), reflection: shameRefl, lessonMastered: false, date: new Date().toISOString().slice(0, 10) }, ...p.shadowVault.shameLogs],
                        },
                      }));
                      setShameTitle(''); setShameRefl('');
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-rose-500 text-white font-bold text-xs cursor-pointer"
                  >
                    Save to Shadow Log
                  </button>
                  <div className="space-y-2">
                    {vault.shadowVault.shameLogs.map((s) => (
                      <div key={s.id} className="p-3 rounded-xl bg-black/40 border border-white/10 text-xs flex justify-between gap-2">
                        <div>
                          <div className="font-semibold text-white">{s.title}</div>
                          <div className="text-slate-400 mt-0.5">{s.reflection}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            updateVault((p) => ({
                              ...p,
                              shadowVault: {
                                ...p.shadowVault,
                                shameLogs: p.shadowVault.shameLogs.map((x) => (x.id === s.id ? { ...x, lessonMastered: !x.lessonMastered } : x)),
                              },
                            }))
                          }
                          className={`px-2.5 py-1 h-8 rounded-lg font-semibold cursor-pointer shrink-0 ${
                            s.lessonMastered ? 'bg-emerald-500 text-slate-950' : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {s.lessonMastered ? <><Check className="w-3 h-3 inline" /> Mastered</> : 'Lesson Mastered'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Encrypted Family & Personal Password Vault */}
                <div className="glass-panel rounded-2xl p-5 space-y-3">
                  <div className="flex justify-between items-center">
                    <h4 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-[#F5B041]" /> Encrypted Password Vault
                    </h4>
                    <button type="button" onClick={generateStrongPassword} className="text-xs text-[#00F0FF] hover:underline cursor-pointer">
                      Generate 16-char Password
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select value={pwCat} onChange={(e) => setPwCat(e.target.value as typeof pwCat)} className="min-h-[40px] px-2.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white">
                      <option>Family / Mother</option>
                      <option>Banking</option>
                      <option>School / Wi-Fi</option>
                      <option>Recovery</option>
                    </select>
                    <input type="text" value={pwLabel} onChange={(e) => setPwLabel(e.target.value)} placeholder="Account Label (e.g. CBE)" className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
                    <input type="text" value={pwUser} onChange={(e) => setPwUser(e.target.value)} placeholder="Username / Email" className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
                    <input type="text" value={pwPass} onChange={(e) => setPwPass(e.target.value)} placeholder="Password / Code" className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!pwLabel.trim() || !pwPass.trim()) return;
                      updateVault((p) => ({
                        ...p,
                        shadowVault: {
                          ...p.shadowVault,
                          passwords: [{ id: `pw_${Date.now()}`, label: pwLabel, username: pwUser, password: pwPass, category: pwCat, updatedAt: new Date().toISOString().slice(0, 10) }, ...p.shadowVault.passwords],
                        },
                      }));
                      setPwLabel(''); setPwUser(''); setPwPass('');
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Encrypt & Store Credential
                  </button>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {vault.shadowVault.passwords.map((pw) => (
                      <div key={pw.id} className="p-3 rounded-xl bg-black/40 border border-white/10 text-xs flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-white">{pw.label} <span className="text-slate-400">({pw.category})</span></div>
                          <div className="font-mono text-slate-300 truncate">{pw.username} · {revealedPwId === pw.id ? pw.password : '••••••••••••'}</div>
                        </div>
                        <div className="flex gap-1 shrink-0">
                          <button type="button" onClick={() => setRevealedPwId(revealedPwId === pw.id ? null : pw.id)} className="p-2 rounded-lg bg-white/10 text-slate-200 cursor-pointer">
                            {revealedPwId === pw.id ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button type="button" onClick={() => copyWithAutoWipe(pw.password, pw.label)} className="p-2 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] cursor-pointer">
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 6: WISDOM RULES (#4), DISTRACTION FIREWALL (#8), TRUSTED CIRCLE (#9) & WEEKLY LIFE REVIEW (#12) */}
      {tab === 'wisdom_focus' && (() => {
        const v7 = vault.featuresV7 || createDefaultFeaturesV7();
        const todayStr = new Date().toISOString().slice(0, 10);

        // Safe public wisdom surfaced ONLY from mastered shadow lessons + non-secret reflections
        const masteredShadowLessons = (vault.shadowVault.shameLogs || []).filter((s) => s.lessonMastered === true);
        const warningReflections = (vault.whatTheySay || []).filter(
          (w) => w.impactTag === 'Hurtful / Lesson Learned' || w.impactTag === 'Warning / Red Flag'
        );

        const totalDeepStudyMin = v7.distractionLogs.reduce((a, l) => a + l.deepStudyMin, 0);
        const totalDistractMin = v7.distractionLogs.reduce((a, l) => a + l.distractionMin, 0);
        const focusRatio =
          totalDeepStudyMin + totalDistractMin > 0
            ? Math.round((totalDeepStudyMin / (totalDeepStudyMin + totalDistractMin)) * 100)
            : 100;
        const todayDistractionMin = v7.distractionLogs
          .filter((l) => l.date === todayStr)
          .reduce((a, l) => a + l.distractionMin, 0);
        const limitExceeded = todayDistractionMin > v7.dailyDistractionLimitMin;

        // 7-day earned income from Hustles
        const weekAgoMs = Date.now() - 7 * 86400000;
        const weeklyEarnedEtb = Math.round(
          v7.sideHustles
            .filter((h) => h.status === 'Completed' && new Date(h.date).getTime() >= weekAgoMs)
            .reduce((sum, h) => sum + (h.currency === 'USD' ? h.amount * 125 : h.amount), 0)
        );
        const weeklyDeepHours = Math.round(
          (v7.distractionLogs
            .filter((l) => new Date(l.date).getTime() >= weekAgoMs)
            .reduce((s, l) => s + l.deepStudyMin, 0) /
            60) *
            10
        ) / 10;

        const addWisdomRule = (ruleText: string, source: WisdomRuleEntry['source']) => {
          const clean = sanitizePlainText(ruleText, 240);
          if (!clean) return;
          const entry: WisdomRuleEntry = {
            id: `v7_wis_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            rule: clean,
            source,
            pinned: true,
            date: todayStr,
          };
          updateVault((prev) => {
            const cur = prev.featuresV7 || createDefaultFeaturesV7();
            return {
              ...prev,
              featuresV7: {
                ...cur,
                wisdomRules: [entry, ...cur.wisdomRules],
              },
            };
          });
          SoundFX.chime();
        };

        const togglePinRule = (id: string) => {
          SoundFX.click();
          updateVault((prev) => {
            const cur = prev.featuresV7 || createDefaultFeaturesV7();
            return {
              ...prev,
              featuresV7: {
                ...cur,
                wisdomRules: cur.wisdomRules.map((r) => (r.id === id ? { ...r, pinned: !r.pinned } : r)),
              },
            };
          });
        };

        const deleteRule = (id: string) => {
          SoundFX.click();
          updateVault((prev) => {
            const cur = prev.featuresV7 || createDefaultFeaturesV7();
            return {
              ...prev,
              featuresV7: {
                ...cur,
                wisdomRules: cur.wisdomRules.filter((r) => r.id !== id),
              },
            };
          });
        };

        const addFocusLog = () => {
          const entry: DistractionLogEntry = {
            id: `v7_foc_${Date.now()}`,
            date: todayStr,
            deepStudyMin: Math.max(0, Math.round(Number(focusStudyMin) || 0)),
            distractionMin: Math.max(0, Math.round(Number(focusDistractMin) || 0)),
            note: sanitizePlainText(focusNote, 120) || 'Daily Focus Audit',
          };
          updateVault((prev) => {
            const cur = prev.featuresV7 || createDefaultFeaturesV7();
            return {
              ...prev,
              mirror: { ...prev.mirror, xp: prev.mirror.xp + (entry.distractionMin <= cur.dailyDistractionLimitMin ? 15 : 5) },
              featuresV7: {
                ...cur,
                distractionLogs: [entry, ...cur.distractionLogs].slice(0, 60),
              },
            };
          });
          setFocusNote('');
          SoundFX.chime();
        };

        const addTrustedContact = () => {
          const cleanName = sanitizePlainText(circleName, 70);
          if (!cleanName) return;
          const contact: TrustedCircleContact = {
            id: `v7_circ_${Date.now()}`,
            name: cleanName,
            roleOrTitle: sanitizePlainText(circleRole, 60) || 'Mentor / Ally',
            howWeMet: sanitizePlainText(circleMet, 100),
            keyAdvice: sanitizePlainText(circleAdvice, 220),
            howICanHelp: sanitizePlainText(circleHelp, 160),
            nextFollowUp: circleFollowUp || '',
            contact: sanitizePlainText(circleContact, 80),
          };
          updateVault((prev) => {
            const cur = prev.featuresV7 || createDefaultFeaturesV7();
            return {
              ...prev,
              featuresV7: {
                ...cur,
                trustedCircle: [contact, ...cur.trustedCircle],
              },
            };
          });
          setCircleName('');
          setCircleRole('');
          setCircleMet('');
          setCircleAdvice('');
          setCircleHelp('');
          setCircleFollowUp('');
          setCircleContact('');
          SoundFX.chime();
        };

        const saveWeeklyDigest = () => {
          const win = sanitizePlainText(digestWin, 220);
          const lesson = sanitizePlainText(digestLesson, 220);
          const focus = sanitizePlainText(digestFocus, 220);
          if (!win && !lesson && !focus) return;
          const summary = `Salah ${metrics.salahConsistencyPct}% · Avg ${metrics.semesterAvgPct}% · Deep Study ${weeklyDeepHours}h · Earned ${weeklyEarnedEtb} ETB`;
          const digest: WeeklyDigestEntry = {
            id: `v7_wk_${Date.now()}`,
            weekLabel: `${ethConverted.monthName} ${ethConverted.day}, ${ethConverted.year} E.C.`,
            topWin: win || 'Stayed disciplined.',
            biggestLesson: lesson || 'Protected focus.',
            nextWeekFocus: focus || '100% Semester Mastery.',
            scoreSummary: summary,
            createdAt: todayStr,
          };
          updateVault((prev) => {
            const cur = prev.featuresV7 || createDefaultFeaturesV7();
            return {
              ...prev,
              mirror: { ...prev.mirror, xp: prev.mirror.xp + 35 },
              featuresV7: {
                ...cur,
                weeklyDigests: [digest, ...cur.weeklyDigests].slice(0, 30),
              },
            };
          });
          setDigestWin('');
          setDigestLesson('');
          setDigestFocus('');
          SoundFX.chime();
        };

        return (
          <div className="space-y-6">
            {/* FEATURE #12: WEEKLY LIFE REVIEW & GROWTH SCORECARD */}
            <section id="v7_weekly_review" className="glass-panel rounded-2xl p-5 space-y-4 border border-[#F5B041]/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                    <Award className="w-5 h-5 text-[#F5B041]" /> Weekly Life Review &amp; Growth Scorecard
                  </h3>
                  <p className="text-xs text-slate-400">
                    Auto-compiles your past 7 days across Salah, Study Focus, Semester Avg, and Skill Income (+35 XP per digest).
                  </p>
                </div>
                <span className="text-xs font-mono text-[#00F0FF]">{ethConverted.formatted}</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-xl bg-black/45 border border-white/10">
                  <div className="text-[11px] text-slate-400">7-Day Salah</div>
                  <div className="font-mono text-lg font-bold text-emerald-400">{metrics.salahConsistencyPct}%</div>
                </div>
                <div className="p-3 rounded-xl bg-black/45 border border-white/10">
                  <div className="text-[11px] text-slate-400">7-Day Deep Study</div>
                  <div className="font-mono text-lg font-bold text-[#00F0FF]">{weeklyDeepHours}h</div>
                </div>
                <div className="p-3 rounded-xl bg-black/45 border border-white/10">
                  <div className="text-[11px] text-slate-400">Semester Avg</div>
                  <div className="font-mono text-lg font-bold text-white">{metrics.semesterAvgPct}%</div>
                </div>
                <div className="p-3 rounded-xl bg-black/45 border border-white/10">
                  <div className="text-[11px] text-slate-400">7-Day Earned Skill</div>
                  <div className="font-mono text-lg font-bold text-[#F5B041]">{weeklyEarnedEtb.toLocaleString()} ETB</div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={digestWin}
                  onChange={(e) => setDigestWin(e.target.value)}
                  placeholder="Biggest win this week..."
                  className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <input
                  type="text"
                  value={digestLesson}
                  onChange={(e) => setDigestLesson(e.target.value)}
                  placeholder="Biggest lesson learned..."
                  className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <input
                  type="text"
                  value={digestFocus}
                  onChange={(e) => setDigestFocus(e.target.value)}
                  placeholder="Next week's #1 non-negotiable..."
                  className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
              </div>
              <button
                type="button"
                onClick={saveWeeklyDigest}
                className="min-h-[42px] px-5 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
              >
                Save Weekly Digest (+35 XP)
              </button>

              {v7.weeklyDigests.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto">
                  {v7.weeklyDigests.map((wd) => (
                    <div key={wd.id} className="p-3.5 rounded-xl bg-black/45 border border-white/10 text-xs space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[#F5B041]">{wd.weekLabel}</span>
                        <span className="font-mono text-[11px] text-slate-400">{wd.createdAt}</span>
                      </div>
                      <div className="text-[11px] font-mono text-[#00F0FF]">{wd.scoreSummary}</div>
                      <div className="text-slate-200"><strong className="text-emerald-300">Win:</strong> {wd.topWin}</div>
                      <div className="text-slate-300"><strong className="text-[#F5B041]">Lesson:</strong> {wd.biggestLesson}</div>
                      <div className="text-slate-300"><strong className="text-[#00F0FF]">Next Focus:</strong> {wd.nextWeekFocus}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* FEATURE #8: SMART SCREEN-TIME & DISTRACTION FIREWALL LOGGER */}
            <section id="v7_distraction_firewall" className="glass-panel rounded-2xl p-5 space-y-4 border border-[#00F0FF]/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                    <Clock className="w-5 h-5 text-[#00F0FF]" /> Screen-Time &amp; Distraction Firewall
                  </h3>
                  <p className="text-xs text-slate-400">
                    Compare daily deep study vs. phone/social time. Exceeding your limit triggers a Notification Center warning.
                  </p>
                </div>
                <div className="text-right">
                  <span className={`font-mono text-sm font-bold ${focusRatio >= 75 ? 'text-emerald-400' : 'text-[#F5B041]'}`}>
                    Focus Ratio: {focusRatio}%
                  </span>
                </div>
              </div>

              {limitExceeded && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-300" />
                  Distraction Firewall Alert: Today&apos;s {todayDistractionMin}m social/phone usage exceeded your {v7.dailyDistractionLimitMin}m limit. Activate No-Zero-Day focus mode!
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="flex flex-col text-[11px] text-slate-400">
                  Daily Limit (min)
                  <input
                    type="number"
                    min={10}
                    max={300}
                    value={v7.dailyDistractionLimitMin}
                    onChange={(e) => {
                      const val = Math.max(10, Math.min(300, Number(e.target.value) || 45));
                      updateVault((prev) => {
                        const cur = prev.featuresV7 || createDefaultFeaturesV7();
                        return { ...prev, featuresV7: { ...cur, dailyDistractionLimitMin: val } };
                      });
                    }}
                    className="min-h-[40px] mt-1 px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-[#F5B041]"
                  />
                </label>
                <label className="flex flex-col text-[11px] text-slate-400">
                  Deep Study (min)
                  <input
                    type="number"
                    min={0}
                    value={focusStudyMin}
                    onChange={(e) => setFocusStudyMin(Number(e.target.value))}
                    className="min-h-[40px] mt-1 px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-[#00F0FF]"
                  />
                </label>
                <label className="flex flex-col text-[11px] text-slate-400">
                  Phone / Distraction (min)
                  <input
                    type="number"
                    min={0}
                    value={focusDistractMin}
                    onChange={(e) => setFocusDistractMin(Number(e.target.value))}
                    className="min-h-[40px] mt-1 px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-rose-300"
                  />
                </label>
                <label className="flex flex-col text-[11px] text-slate-400">
                  Trigger / Note
                  <input
                    type="text"
                    value={focusNote}
                    onChange={(e) => setFocusNote(e.target.value)}
                    placeholder="e.g. Locked phone away"
                    className="min-h-[40px] mt-1 px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={addFocusLog}
                className="min-h-[42px] px-5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
              >
                Log Daily Study vs. Distraction
              </button>

              {v7.distractionLogs.length > 0 && (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {v7.distractionLogs.slice(0, 10).map((dl) => (
                    <div key={dl.id} className="p-3 rounded-xl bg-black/45 border border-white/10 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-white">{dl.note}</span>
                        <span className="text-[11px] font-mono text-slate-400 ml-2">{dl.date}</span>
                      </div>
                      <div className="flex items-center gap-3 font-mono">
                        <span className="text-[#00F0FF]">Deep: {dl.deepStudyMin}m</span>
                        <span className={dl.distractionMin > v7.dailyDistractionLimitMin ? 'text-rose-300 font-bold' : 'text-slate-300'}>
                          Distraction: {dl.distractionMin}m
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* FEATURE #4: PERSONAL "MISTAKES I WILL NEVER REPEAT" WISDOM RULES BOARD */}
            <section id="v7_wisdom_board" className="glass-panel rounded-2xl p-5 space-y-4 border border-emerald-400/25">
              <div>
                <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-400" /> “Mistakes I Will Never Repeat” Wisdom Rules Board
                </h3>
                <p className="text-xs text-slate-400">
                  Turn hard lessons into permanent personal commandments. Unmastered Shadow Vault secrets remain hidden behind your PIN.
                </p>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={wisdomRuleInput}
                  onChange={(e) => setWisdomRuleInput(e.target.value)}
                  placeholder="Write an ironclad rule (e.g. Never skip Fajr for late-night scrolling)..."
                  className="flex-1 min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!wisdomRuleInput.trim()) return;
                    addWisdomRule(wisdomRuleInput, 'Personal Rule');
                    setWisdomRuleInput('');
                  }}
                  className="min-h-[42px] px-4 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" /> Pin Rule
                </button>
              </div>

              {(masteredShadowLessons.length > 0 || warningReflections.length > 0) && (
                <div className="p-3.5 rounded-xl bg-black/40 border border-white/10 space-y-2">
                  <div className="text-[11px] font-semibold text-[#F5B041]">
                    Auto-Surfaced Mastered Lessons &amp; Red-Flag Reflections (Click to Promote to Iron Rule):
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {masteredShadowLessons.slice(0, 4).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => addWisdomRule(s.reflection || s.title, 'Shadow Vault')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-[11px] text-emerald-200 hover:bg-emerald-500/25 cursor-pointer text-left"
                      >
                        + {s.title}
                      </button>
                    ))}
                    {warningReflections.slice(0, 4).map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => addWisdomRule(w.reflection || `${w.personName}: ${w.content}`, 'What They Say')}
                        className="px-3 py-1.5 rounded-lg bg-[#F5B041]/15 border border-[#F5B041]/30 text-[11px] text-[#F5B041] hover:bg-[#F5B041]/25 cursor-pointer text-left"
                      >
                        + {w.personName}: {(w.reflection || w.content).slice(0, 44)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {v7.wisdomRules.length === 0 ? (
                  <div className="md:col-span-2 p-4 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-400 text-center">
                    No pinned rules yet. Add your first life rule above or promote a mastered lesson.
                  </div>
                ) : (
                  v7.wisdomRules.map((r) => (
                    <div
                      key={r.id}
                      className={`p-3.5 rounded-xl bg-black/45 border flex items-start justify-between gap-2 text-xs ${
                        r.pinned ? 'border-emerald-400/40' : 'border-white/10'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white leading-relaxed">{r.rule}</div>
                        <div className="text-[10px] font-mono text-slate-400 mt-1">
                          Source: {r.source} · {r.date}
                        </div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => togglePinRule(r.id)}
                          aria-label="Pin rule"
                          className={`p-1.5 rounded-lg cursor-pointer ${
                            r.pinned ? 'bg-emerald-400/20 text-emerald-300' : 'bg-white/5 text-slate-400'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteRule(r.id)}
                          aria-label="Delete rule"
                          className="p-1.5 rounded-lg bg-white/5 text-slate-400 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* FEATURE #9: PERSONAL NETWORK, MENTORS & TRUSTED CIRCLE DIRECTORY */}
            <section id="v7_trusted_circle" className="glass-panel rounded-2xl p-5 space-y-4 border border-white/10">
              <div>
                <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                  <Users className="w-5 h-5 text-[#00F0FF]" /> Mentors &amp; Trusted Circle Directory
                </h3>
                <p className="text-xs text-slate-400">
                  Keep teachers, mentors, study partners, and loyal allies close — track advice given and how you can add value back.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={circleName}
                  onChange={(e) => setCircleName(e.target.value)}
                  placeholder="Full Name *"
                  className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <input
                  type="text"
                  value={circleRole}
                  onChange={(e) => setCircleRole(e.target.value)}
                  placeholder="Role (e.g. Physics Teacher, Mentor)"
                  className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <input
                  type="text"
                  value={circleContact}
                  onChange={(e) => setCircleContact(e.target.value)}
                  placeholder="Phone / Handle"
                  className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <input
                  type="text"
                  value={circleMet}
                  onChange={(e) => setCircleMet(e.target.value)}
                  placeholder="How we met / context"
                  className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <input
                  type="text"
                  value={circleAdvice}
                  onChange={(e) => setCircleAdvice(e.target.value)}
                  placeholder="Best advice they shared"
                  className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <input
                  type="text"
                  value={circleHelp}
                  onChange={(e) => setCircleHelp(e.target.value)}
                  placeholder="How I can help / thank them"
                  className="min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <label className="flex items-center gap-2 text-[11px] text-slate-400 sm:col-span-2">
                  <span>Next Follow-Up:</span>
                  <input
                    type="date"
                    value={circleFollowUp}
                    onChange={(e) => setCircleFollowUp(e.target.value)}
                    className="min-h-[38px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                  />
                </label>
                <button
                  type="button"
                  onClick={addTrustedContact}
                  className="min-h-[40px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Save to Circle
                </button>
              </div>

              {v7.trustedCircle.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {v7.trustedCircle.map((c) => (
                    <div key={c.id} className="p-4 rounded-xl bg-black/45 border border-white/10 text-xs space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-display font-bold text-sm text-white">{c.name}</div>
                          <div className="text-[11px] text-[#00F0FF]">{c.roleOrTitle}{c.contact ? ` · ${c.contact}` : ''}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            updateVault((prev) => {
                              const cur = prev.featuresV7 || createDefaultFeaturesV7();
                              return {
                                ...prev,
                                featuresV7: {
                                  ...cur,
                                  trustedCircle: cur.trustedCircle.filter((x) => x.id !== c.id),
                                },
                              };
                            })
                          }
                          aria-label="Remove contact"
                          className="p-1.5 rounded-lg bg-white/5 text-slate-400 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {c.howWeMet && <div className="text-slate-400">Context: {c.howWeMet}</div>}
                      {c.keyAdvice && <div className="text-slate-200"><strong className="text-[#F5B041]">Advice:</strong> {c.keyAdvice}</div>}
                      {c.howICanHelp && <div className="text-emerald-300">Value Back: {c.howICanHelp}</div>}
                      {c.nextFollowUp && <div className="text-[11px] font-mono text-slate-400">Follow-Up: {c.nextFollowUp}</div>}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* V8: Categorized Laws of Wisdom Board & Smart Decision Matrix */}
            {(() => {
              const v8 = vault.featuresV8 || createDefaultFeaturesV8();

              const addLaw = () => {
                const clean = sanitizePlainText(lawText, 240);
                if (!clean) return;
                updateVault((prev) => {
                  const curV8 = prev.featuresV8 || createDefaultFeaturesV8();
                  return {
                    ...prev,
                    featuresV8: {
                      ...curV8,
                      lawsOfWisdom: [
                        { id: `v8_law_${Date.now()}`, category: lawCategory, rule: clean, pinned: true, date: todayStr },
                        ...curV8.lawsOfWisdom,
                      ],
                    },
                  };
                });
                setLawText('');
                SoundFX.chime();
              };

              const scoreOption = (opt: DecisionOptionV8) =>
                Math.round(((opt.impactScore * 0.35 + opt.alignmentScore * 0.3 + opt.timeScore * 0.2 + opt.costScore * 0.15) / 10) * 100);

              const createDecision = () => {
                const cleanTitle = sanitizePlainText(decisionTitle, 120);
                const cleanA = sanitizePlainText(optAName, 60);
                const cleanB = sanitizePlainText(optBName, 60);
                if (!cleanTitle || !cleanA || !cleanB) return;
                const entryId = `v8_dec_${Date.now()}`;
                const optA: DecisionOptionV8 = {
                  id: `${entryId}_a`,
                  name: cleanA,
                  pros: sanitizePlainText(optAPros, 180) || 'Strong upside',
                  cons: sanitizePlainText(optACons, 180) || 'Requires focus',
                  impactScore: optAImpact,
                  costScore: optACost,
                  timeScore: optATime,
                  alignmentScore: optAAlign,
                };
                const optB: DecisionOptionV8 = {
                  id: `${entryId}_b`,
                  name: cleanB,
                  pros: sanitizePlainText(optBPros, 180) || 'Lower friction',
                  cons: sanitizePlainText(optBCons, 180) || 'Smaller upside',
                  impactScore: optBImpact,
                  costScore: optBCost,
                  timeScore: optBTime,
                  alignmentScore: optBAlign,
                };
                updateVault((prev) => {
                  const curV8 = prev.featuresV8 || createDefaultFeaturesV8();
                  return {
                    ...prev,
                    featuresV8: {
                      ...curV8,
                      decisions: [{ id: entryId, title: cleanTitle, options: [optA, optB], createdAt: todayStr }, ...curV8.decisions],
                    },
                  };
                });
                setDecisionTitle('');
                setOptAName('');
                setOptAPros('');
                setOptACons('');
                setOptBName('');
                setOptBPros('');
                setOptBCons('');
                SoundFX.chime();
              };

              const askSpruceDecision = async (decId: string) => {
                const dec = v8.decisions.find((d) => d.id === decId);
                if (!dec) return;
                setSpruceDecisionLoadingId(decId);
                try {
                  const summary = dec.options
                    .map((o) => `${o.name} (Clarity ${scoreOption(o)}%, Pros: ${o.pros}; Cons: ${o.cons})`)
                    .join(' VS ');
                  const reply = await sendMessageToSpruce(
                    `Decision Matrix second opinion for "${dec.title}". Options: ${summary}. Give a concise, sharp verdict considering Harun's 100% Semester Goal, Shashemene student priorities, and self-discipline.`
                  );
                  updateVault((prev) => {
                    const curV8 = prev.featuresV8 || createDefaultFeaturesV8();
                    return {
                      ...prev,
                      featuresV8: {
                        ...curV8,
                        decisions: curV8.decisions.map((x) => (x.id === decId ? { ...x, spruceOpinion: reply } : x)),
                      },
                    };
                  });
                } finally {
                  setSpruceDecisionLoadingId(null);
                }
              };

              const filteredLaws = v8.lawsOfWisdom.filter((l) => lawFilter === 'All' || l.category === lawFilter);

              return (
                <>
                  {/* V8: Categorized Laws of Wisdom */}
                  <section id="v8_laws_of_wisdom" className="glass-panel rounded-2xl p-5 space-y-4 border border-[#F5B041]/25">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                          <ShieldCheck className="w-5 h-5 text-[#F5B041]" /> Categorized Laws of Wisdom (Ctrl+K Indexed)
                        </h3>
                        <p className="text-xs text-slate-400">
                          Organize non-negotiable personal laws across Study, Money, Self-Control, and Trust. Searchable anytime via Ctrl+K.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(['All', 'Study', 'Money', 'Self-Control', 'Trust'] as const).map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setLawFilter(cat)}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                              lawFilter === cat ? 'bg-[#F5B041] text-slate-950' : 'bg-white/5 text-slate-300'
                            }`}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <select
                        value={lawCategory}
                        onChange={(e) => setLawCategory(e.target.value as LawOfWisdomCategory)}
                        className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-[#F5B041]"
                      >
                        <option value="Study">Study</option>
                        <option value="Money">Money</option>
                        <option value="Self-Control">Self-Control</option>
                        <option value="Trust">Trust</option>
                      </select>
                      <input
                        type="text"
                        value={lawText}
                        onChange={(e) => setLawText(e.target.value)}
                        placeholder="Add a permanent Law of Wisdom..."
                        className="flex-1 min-w-[200px] min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={addLaw}
                        className="min-h-[42px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
                      >
                        + Pin Law
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {filteredLaws.map((law) => (
                        <div
                          key={law.id}
                          className={`p-3.5 rounded-xl bg-black/45 border flex items-start justify-between gap-2 text-xs ${
                            law.pinned ? 'border-[#F5B041]/45' : 'border-white/10'
                          }`}
                        >
                          <div>
                            <span className="inline-block px-2 py-0.5 rounded bg-[#F5B041]/15 text-[#F5B041] font-bold text-[10px] mb-1">
                              {law.category}
                            </span>
                            <div className="text-white font-semibold leading-relaxed">{law.rule}</div>
                          </div>
                          <div className="flex gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                updateVault((p) => {
                                  const cur = p.featuresV8 || createDefaultFeaturesV8();
                                  return {
                                    ...p,
                                    featuresV8: {
                                      ...cur,
                                      lawsOfWisdom: cur.lawsOfWisdom.map((x) => (x.id === law.id ? { ...x, pinned: !x.pinned } : x)),
                                    },
                                  };
                                })
                              }
                              aria-label="Pin Law"
                              className={`p-1.5 rounded-lg cursor-pointer ${law.pinned ? 'bg-[#F5B041]/25 text-[#F5B041]' : 'bg-white/5 text-slate-400'}`}
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateVault((p) => {
                                  const cur = p.featuresV8 || createDefaultFeaturesV8();
                                  return {
                                    ...p,
                                    featuresV8: { ...cur, lawsOfWisdom: cur.lawsOfWisdom.filter((x) => x.id !== law.id) },
                                  };
                                })
                              }
                              aria-label="Delete Law"
                              className="p-1.5 rounded-lg bg-white/5 text-slate-400 hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* V8: Smart Decision Matrix & Pros/Cons Weigher */}
                  <section id="v8_decision_matrix" className="glass-panel rounded-2xl p-5 space-y-4 border border-[#00F0FF]/25">
                    <div>
                      <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                        <Scale className="w-5 h-5 text-[#00F0FF]" /> Smart Decision Matrix &amp; Clarity Weigher
                      </h3>
                      <p className="text-xs text-slate-400">
                        Score big choices across Impact (35%), Goal Alignment (30%), Time ROI (20%), and Affordability (15%) — then ask Spruce AI for a second opinion.
                      </p>
                    </div>

                    <input
                      type="text"
                      value={decisionTitle}
                      onChange={(e) => setDecisionTitle(e.target.value)}
                      placeholder="Decision Question (e.g. Buy Study Laptop SSD now vs. save for Semester Vacation project)"
                      className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    />

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-xl bg-black/45 border border-white/10 space-y-2">
                        <div className="text-xs font-bold text-[#00F0FF]">Option A</div>
                        <input type="text" value={optAName} onChange={(e) => setOptAName(e.target.value)} placeholder="Option A Name *" className="w-full min-h-[36px] px-2.5 rounded-lg bg-black/60 border border-white/15 text-xs text-white" />
                        <input type="text" value={optAPros} onChange={(e) => setOptAPros(e.target.value)} placeholder="Pros..." className="w-full min-h-[34px] px-2.5 rounded-lg bg-black/60 border border-white/15 text-xs text-emerald-200" />
                        <input type="text" value={optACons} onChange={(e) => setOptACons(e.target.value)} placeholder="Cons..." className="w-full min-h-[34px] px-2.5 rounded-lg bg-black/60 border border-white/15 text-xs text-rose-200" />
                        <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-400">
                          <label>Impact ({optAImpact}/10)<input type="range" min={1} max={10} value={optAImpact} onChange={(e) => setOptAImpact(Number(e.target.value))} className="w-full accent-[#00F0FF]" /></label>
                          <label>Align ({optAAlign}/10)<input type="range" min={1} max={10} value={optAAlign} onChange={(e) => setOptAAlign(Number(e.target.value))} className="w-full accent-emerald-400" /></label>
                          <label>Time ROI ({optATime}/10)<input type="range" min={1} max={10} value={optATime} onChange={(e) => setOptATime(Number(e.target.value))} className="w-full accent-[#F5B041]" /></label>
                          <label>Cost Value ({optACost}/10)<input type="range" min={1} max={10} value={optACost} onChange={(e) => setOptACost(Number(e.target.value))} className="w-full accent-white" /></label>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl bg-black/45 border border-white/10 space-y-2">
                        <div className="text-xs font-bold text-[#F5B041]">Option B</div>
                        <input type="text" value={optBName} onChange={(e) => setOptBName(e.target.value)} placeholder="Option B Name *" className="w-full min-h-[36px] px-2.5 rounded-lg bg-black/60 border border-white/15 text-xs text-white" />
                        <input type="text" value={optBPros} onChange={(e) => setOptBPros(e.target.value)} placeholder="Pros..." className="w-full min-h-[34px] px-2.5 rounded-lg bg-black/60 border border-white/15 text-xs text-emerald-200" />
                        <input type="text" value={optBCons} onChange={(e) => setOptBCons(e.target.value)} placeholder="Cons..." className="w-full min-h-[34px] px-2.5 rounded-lg bg-black/60 border border-white/15 text-xs text-rose-200" />
                        <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-400">
                          <label>Impact ({optBImpact}/10)<input type="range" min={1} max={10} value={optBImpact} onChange={(e) => setOptBImpact(Number(e.target.value))} className="w-full accent-[#00F0FF]" /></label>
                          <label>Align ({optBAlign}/10)<input type="range" min={1} max={10} value={optBAlign} onChange={(e) => setOptBAlign(Number(e.target.value))} className="w-full accent-emerald-400" /></label>
                          <label>Time ROI ({optBTime}/10)<input type="range" min={1} max={10} value={optBTime} onChange={(e) => setOptBTime(Number(e.target.value))} className="w-full accent-[#F5B041]" /></label>
                          <label>Cost Value ({optBCost}/10)<input type="range" min={1} max={10} value={optBCost} onChange={(e) => setOptBCost(Number(e.target.value))} className="w-full accent-white" /></label>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={createDecision}
                      className="min-h-[42px] px-5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      Calculate Clarity Winner
                    </button>

                    {v8.decisions.length > 0 && (
                      <div className="space-y-3">
                        {v8.decisions.map((dec) => {
                          const scored = dec.options.map((o) => ({ opt: o, clarity: scoreOption(o) }));
                          const topScore = Math.max(...scored.map((s) => s.clarity));
                          return (
                            <div key={dec.id} className="p-4 rounded-2xl bg-black/45 border border-white/10 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <div className="font-display font-bold text-white text-sm">{dec.title}</div>
                                  <div className="text-[11px] font-mono text-slate-400">{dec.createdAt}</div>
                                </div>
                                <button
                                  type="button"
                                  disabled={spruceDecisionLoadingId === dec.id}
                                  onClick={() => askSpruceDecision(dec.id)}
                                  className="px-3 py-1.5 rounded-lg bg-[#F5B041]/20 border border-[#F5B041]/40 text-[#F5B041] text-xs font-bold cursor-pointer"
                                >
                                  {spruceDecisionLoadingId === dec.id ? 'Asking Spruce...' : 'Ask Spruce AI Second Opinion'}
                                </button>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                {scored.map(({ opt, clarity }) => {
                                  const isWinner = clarity === topScore;
                                  return (
                                    <div
                                      key={opt.id}
                                      className={`p-3 rounded-xl border text-xs ${
                                        isWinner ? 'bg-emerald-500/10 border-emerald-400/45' : 'bg-black/40 border-white/10'
                                      }`}
                                    >
                                      <div className="flex justify-between font-bold text-white">
                                        <span>{opt.name} {isWinner && <span className="text-emerald-300">(Winner)</span>}</span>
                                        <span className="font-mono text-[#00F0FF]">{clarity}% Clarity</span>
                                      </div>
                                      <div className="text-emerald-300 mt-1">+ {opt.pros}</div>
                                      <div className="text-rose-300">- {opt.cons}</div>
                                    </div>
                                  );
                                })}
                              </div>
                              {dec.spruceOpinion && (
                                <div className="p-3 rounded-xl bg-[#00F0FF]/10 border border-[#00F0FF]/30 text-xs text-slate-200">
                                  <strong className="text-[#00F0FF]">Spruce AI Second Opinion:</strong> {dec.spruceOpinion}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </>
              );
            })()}
          </div>
        );
      })()}

      {tab === 'feelings_radar' && <FeelingsAndRadarPanel />}
      {tab === 'secret_store' && <SecretStorePanel />}
    </div>
  );
};
