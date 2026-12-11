import React, { useRef, useState } from 'react';
import {
  BookMarked,
  CalendarDays,
  Check,
  Copy,
  Eye,
  EyeOff,
  Flame,
  Heart,
  ImagePlus,
  KeyRound,
  Lock,
  ShieldAlert,
  Sparkles,
  Unlock,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { ethiopianToGregorian, toEthiopianDate } from '../utils/ethiopianDate';
import { sha256Hex } from '../utils/crypto';
import { SoundFX } from '../utils/soundfx';

export const LifeMirrorView: React.FC = () => {
  const { vault, updateVault, metrics, incrementUpload, decrementUpload } = useVault();
  const [tab, setTab] = useState<'mirror' | 'diary' | 'skills' | 'family' | 'shadow'>('mirror');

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
    incrementUpload();
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const maxW = 720;
        const scale = Math.min(1, maxW / Math.max(1, img.width));
        canvas.width = Math.max(1, img.width * scale);
        canvas.height = Math.max(1, img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.72);
        updateVault((prev) => ({
          ...prev,
          mirror: {
            ...prev.mirror,
            moments: [
              { id: `mom_${Date.now()}`, title: file.name.replace(/\.[^.]+$/, ''), caption: 'Saved Moment', imageDataUrl: compressed, date: new Date().toISOString().slice(0, 10) },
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
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedNotice(`Copied "${label}" — clipboard will auto-wipe in 15s.`);
    SoundFX.click();
    setTimeout(() => {
      navigator.clipboard.writeText('').catch(() => {});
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
                              xp: p.mirror.xp + 15,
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
            <h3 className="font-display font-bold text-white text-sm">Future-Self Time-Capsule Letters</h3>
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
            <div className="space-y-2">
              {vault.mirror.timeCapsules.map((tc) => {
                const locked = new Date().toISOString().slice(0, 10) < tc.unlockDate;
                return (
                  <div key={tc.id} className="p-3 rounded-xl bg-black/40 border border-white/10 text-xs">
                    <div className="font-semibold text-[#F5B041]">{tc.title} · Unlocks {tc.unlockDate}</div>
                    <p className="text-slate-300 mt-1">{locked ? '🔒 Sealed until unlock date.' : tc.body}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SKILLS, BOOKS & TRILINGUAL VOCAB */}
      {tab === 'skills' && (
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
                      mirror: { ...p.mirror, skills: p.mirror.skills.map((x) => (x.id === sk.id ? { ...x, hoursLogged: x.hoursLogged + 1 } : x)) },
                    }))
                  }
                  className="px-3 py-1 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] text-xs cursor-pointer"
                >
                  +1 Hour Practiced
                </button>
              </div>
            ))}
          </div>

          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
              <BookMarked className="w-4 h-4 text-[#F5B041]" /> Book / PDF Reading Tracker
            </h3>
            {vault.mirror.books.map((bk) => (
              <div key={bk.id} className="p-3 rounded-xl bg-black/40 border border-white/10 space-y-2">
                <div className="text-xs font-bold text-white">{bk.title}</div>
                <div className="text-[11px] text-slate-400">{bk.author} · {bk.pagesRead}/{bk.totalPages} pages</div>
                <button
                  type="button"
                  onClick={() =>
                    updateVault((p) => ({
                      ...p,
                      mirror: { ...p.mirror, books: p.mirror.books.map((x) => (x.id === bk.id ? { ...x, pagesRead: Math.min(x.totalPages, x.pagesRead + 10) } : x)) },
                    }))
                  }
                  className="px-3 py-1 rounded-lg bg-[#F5B041]/20 text-[#F5B041] text-xs cursor-pointer"
                >
                  +10 Pages
                </button>
              </div>
            ))}
          </div>

          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-white text-sm">Trilingual Vocabulary (EN / OM / አማርኛ)</h3>
            <div className="space-y-2">
              {vault.mirror.vocab.map((v) => (
                <div key={v.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 text-xs">
                  <span className="text-[#00F0FF] font-semibold">{v.en}</span> · <span className="text-emerald-300">{v.om}</span> · <span className="text-[#F5B041]">{v.am}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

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

          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-white text-sm">Emergency ICE & Vital Docs Expiry</h3>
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
              {vault.mirror.vitalDocs.map((vd) => (
                <div key={vd.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 flex justify-between text-xs">
                  <span className="text-white font-semibold">{vd.name}</span>
                  <span className="font-mono text-[#F5B041]">Exp: {vd.expiryDate}</span>
                </div>
              ))}
            </div>
          </div>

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
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {vault.mirror.moments.map((mom) => (
                <div key={mom.id} className="rounded-2xl overflow-hidden bg-black/50 border border-white/10">
                  <img src={mom.imageDataUrl} alt={mom.title} className="w-full h-32 object-cover" />
                  <div className="p-2 text-[11px]">
                    <div className="font-semibold text-white truncate">{mom.title}</div>
                    <div className="text-slate-400">{mom.date}</div>
                  </div>
                </div>
              ))}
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
    </div>
  );
};
