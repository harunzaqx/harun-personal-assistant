import React, { useEffect, useRef, useState } from 'react';
import { Award, Calculator, Calendar, History, Plus, Printer, Sparkles, TrendingUp, X } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { AssessmentCategory, SubjectRecord } from '../types/vault';
import { StudySuite } from '../components/StudySuite';
import { SoundFX } from '../utils/soundfx';

const ASSESSMENT_CATEGORIES: Array<{ value: AssessmentCategory; short: string }> = [
  { value: 'Quiz / Class Test', short: 'Quiz / Test' },
  { value: 'Midterm Exam', short: 'Mid Exam' },
  { value: 'Assignment / Project', short: 'Assignment' },
  { value: 'Class Work', short: 'Class Work' },
  { value: 'Exercise Book Mark', short: 'Exercise Book' },
  { value: 'Make-Up / Participation Mark', short: 'Make-Up / Part.' },
  { value: 'Final Exam', short: 'Final Exam' },
  { value: 'Custom / Other', short: 'Other' },
];

const CATEGORY_SHORT_MAP: Record<AssessmentCategory, string> = ASSESSMENT_CATEGORIES.reduce(
  (acc, item) => ({ ...acc, [item.value]: item.short }),
  {} as Record<AssessmentCategory, string>
);

function evaluateScoreExpression(raw: string): { ok: boolean; value: number } {
  const cleaned = raw
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\s+/g, '');
  if (!cleaned) return { ok: false, value: 0 };

  let pos = 0;
  const peek = () => cleaned[pos];
  const consume = () => cleaned[pos++];

  const parseExpr = (): number => {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  };

  const parseTerm = (): number => {
    let val = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const rhs = parseFactor();
      if (op === '/') {
        if (rhs === 0) throw new Error('Division by zero');
        val = val / rhs;
      } else {
        val = val * rhs;
      }
    }
    return val;
  };

  const parseFactor = (): number => {
    if (peek() === '+') {
      consume();
      return parseFactor();
    }
    if (peek() === '-') {
      consume();
      return -parseFactor();
    }
    if (peek() === '(') {
      consume();
      const inner = parseExpr();
      if (peek() !== ')') throw new Error('Unmatched paren');
      consume();
      return inner;
    }
    const start = pos;
    let sawDot = false;
    while (pos < cleaned.length) {
      const ch = cleaned[pos];
      if (ch >= '0' && ch <= '9') {
        pos++;
      } else if (ch === '.' && !sawDot) {
        sawDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (pos === start) throw new Error('Expected number');
    const num = Number(cleaned.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Invalid number');
    return num;
  };

  try {
    const res = parseExpr();
    if (pos !== cleaned.length || !Number.isFinite(res)) return { ok: false, value: 0 };
    return { ok: true, value: Math.round(res * 100) / 100 };
  } catch {
    return { ok: false, value: 0 };
  }
}

export const SchoolView: React.FC = () => {
  const { vault, updateVault, metrics } = useVault();
  const [tab, setTab] = useState<'this' | 'next' | 'history' | 'suite' | 'timetable'>('this');
  const [selectedSubject, setSelectedSubject] = useState<SubjectRecord | null>(null);
  const [isNextMode, setIsNextMode] = useState(false);

  // Add Subject modal
  const [showAddSubj, setShowAddSubj] = useState(false);
  const [newSubjName, setNewSubjName] = useState('');

  // Quick Update Points inside Subject Drawer
  const [earnedInput, setEarnedInput] = useState(0);
  const [possibleInput, setPossibleInput] = useState(0);
  const [assessLabel, setAssessLabel] = useState('');
  const [assessCategory, setAssessCategory] = useState<AssessmentCategory>('Quiz / Class Test');
  const [historyFilter, setHistoryFilter] = useState<'All' | AssessmentCategory>('All');
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcExpr, setCalcExpr] = useState('');

  // Past Year Form
  const [pyLabel, setPyLabel] = useState('');
  const [pyYear, setPyYear] = useState('2025/2026');
  const [pyReflection, setPyReflection] = useState('');
  const [pySubjName, setPySubjName] = useState('Mathematics');
  const [pyScore, setPyScore] = useState(90);
  const [pyLessons, setPyLessons] = useState('');

  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trendCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pastCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeSubjects = tab === 'next' ? vault?.nextSemesterSubjects || [] : vault?.subjects || [];

  // All-8-Subjects Bar/Radar Comparison Canvas
  useEffect(() => {
    if ((tab !== 'this' && tab !== 'next') || !vault) return;
    const c = radarCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);

    const list = tab === 'next' ? vault.nextSemesterSubjects : vault.subjects;
    const barW = (c.width - 40) / Math.max(1, list.length);
    list.forEach((s, idx) => {
      const pct = s.possiblePointsSoFar > 0 ? (s.earnedPoints / s.possiblePointsSoFar) * 100 : s.targetScore;
      const h = (pct / 100) * (c.height - 44);
      const x = 24 + idx * barW;
      const y = c.height - 26 - h;
      const grad = ctx.createLinearGradient(0, y, 0, c.height - 26);
      grad.addColorStop(0, pct >= 85 ? '#00F0FF' : '#F5B041');
      grad.addColorStop(1, 'rgba(0, 240, 255, 0.15)');
      ctx.fillStyle = grad;
      ctx.fillRect(x + 6, y, Math.max(14, barW - 14), h);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '10px Plus Jakarta Sans';
      ctx.textAlign = 'center';
      ctx.fillText(s.name.slice(0, 6), x + barW / 2, c.height - 8);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(`${Math.round(pct)}%`, x + barW / 2, y - 5);
    });
  }, [tab, vault]);

  // Subject Deep-Dive Canvas Trend
  useEffect(() => {
    if (!selectedSubject) return;
    const c = trendCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);

    const pts = selectedSubject.history.map((h) => (h.possible > 0 ? (h.earned / h.possible) * 100 : 0));
    if (pts.length === 0) return;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const x = 24 + (idx / Math.max(1, pts.length - 1)) * (c.width - 48);
      const y = c.height - 20 - (p / 100) * (c.height - 40);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#00F0FF';
    ctx.lineWidth = 3;
    ctx.stroke();

    pts.forEach((p, idx) => {
      const x = 24 + (idx / Math.max(1, pts.length - 1)) * (c.width - 48);
      const y = c.height - 20 - (p / 100) * (c.height - 40);
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#F5B041';
      ctx.fill();
    });
  }, [selectedSubject]);

  // Past-Year Multi-Year Progression Graph
  useEffect(() => {
    if (tab !== 'history' || !vault) return;
    const c = pastCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);

    const avgs = vault.pastYears.map((py) => {
      const sum = py.subjects.reduce((a, s) => a + s.finalScore, 0);
      return { label: py.label.slice(0, 12), avg: py.subjects.length ? sum / py.subjects.length : 0 };
    });
    avgs.forEach((item, idx) => {
      const x = 40 + idx * 120;
      const h = (item.avg / 100) * (c.height - 48);
      ctx.fillStyle = '#F5B041';
      ctx.fillRect(x, c.height - 26 - h, 50, h);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 11px JetBrains Mono';
      ctx.fillText(`${Math.round(item.avg)}%`, x + 8, c.height - 32 - h);
      ctx.fillStyle = '#94A3B8';
      ctx.font = '10px Plus Jakarta Sans';
      ctx.fillText(item.label, x - 4, c.height - 8);
    });
  }, [tab, vault]);

  if (!vault) return null;

  const openSubjectModal = (subj: SubjectRecord, nextSem: boolean) => {
    SoundFX.click();
    setSelectedSubject(subj);
    setIsNextMode(nextSem);
    setEarnedInput(subj.earnedPoints);
    setPossibleInput(subj.possiblePointsSoFar);
    setAssessCategory('Quiz / Class Test');
    setHistoryFilter('All');
    setCalcOpen(false);
    setCalcExpr('');
  };

  const calcEval = evaluateScoreExpression(calcExpr);

  const saveSubjectPoints = () => {
    if (!selectedSubject) return;
    SoundFX.chime();
    const safePossible = Math.min(100, Math.max(earnedInput, possibleInput));
    const safeEarned = Math.min(safePossible, Math.max(0, earnedInput));

    const shouldAddHistory =
      Boolean(assessLabel.trim()) ||
      safeEarned !== selectedSubject.earnedPoints ||
      safePossible !== selectedSubject.possiblePointsSoFar;

    const newLogEntry = shouldAddHistory
      ? {
          id: `log_${Date.now()}`,
          label: assessLabel.trim() || assessCategory,
          category: assessCategory,
          earned: safeEarned,
          possible: safePossible,
          date: new Date().toISOString().slice(0, 10),
        }
      : null;

    const updatedHistory = newLogEntry ? [...selectedSubject.history, newLogEntry] : selectedSubject.history;

    const updater = (list: SubjectRecord[]) =>
      list.map((s) =>
        s.id === selectedSubject.id
          ? {
              ...s,
              earnedPoints: safeEarned,
              possiblePointsSoFar: safePossible,
              history: newLogEntry ? [...s.history, newLogEntry] : s.history,
            }
          : s
      );

    updateVault((prev) => ({
      ...prev,
      subjects: isNextMode ? prev.subjects : updater(prev.subjects),
      nextSemesterSubjects: isNextMode ? updater(prev.nextSemesterSubjects) : prev.nextSemesterSubjects,
    }));
    setAssessLabel('');
    setSelectedSubject((prev) =>
      prev
        ? {
            ...prev,
            earnedPoints: safeEarned,
            possiblePointsSoFar: safePossible,
            history: updatedHistory,
          }
        : null
    );
  };

  const totalNextTarget = vault.nextSemesterSubjects.reduce((a, s) => a + s.targetScore, 0);
  const nextAvgTarget = Math.round((totalNextTarget / Math.max(1, vault.nextSemesterSubjects.length)) * 10) / 10;

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">School Performance Tracker & Study Suite</h1>
          <p className="text-sm text-slate-400">
            “Earned Out of How Many” 100% Semester Engine · 8 Core Subjects · Past-Year Archive
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#00F0FF]" /> Print / Save PDF Report
          </button>
          <button
            type="button"
            onClick={() => setShowAddSubj(true)}
            className="min-h-[42px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Subject
          </button>
        </div>
      </div>

      {/* Semester Summary & Gold Class Rank Card */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Semester Total Earned</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">
            {metrics.semesterEarned} <span className="text-sm text-slate-400">/ {metrics.semesterPossibleSoFar}</span>
          </div>
          <div className="text-[11px] text-[#00F0FF] mt-1">Max Ceiling: {metrics.maxPossibleTotal} / {vault.subjects.length * 100}</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Semester Average %</div>
          <div className="font-mono text-2xl font-bold text-[#00F0FF] mt-1 tabular-nums">{metrics.semesterAvgPct}%</div>
          <div className="text-[11px] text-slate-400 mt-1">Study Target: {metrics.requiredDailyStudyHours}h / day</div>
        </div>
        <div className="glass-panel rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-400">Estimated Class Rank</div>
            <div className="flex items-center gap-1.5 mt-1">
              <span className="font-mono text-2xl font-bold text-[#F5B041]">#{vault.estimatedClassRank}</span>
              <span className="text-xs text-slate-400">of</span>
              <input
                type="number"
                value={vault.classSize}
                onChange={(e) => updateVault((p) => ({ ...p, classSize: Math.max(1, Number(e.target.value)) }))}
                className="w-12 bg-black/40 border border-white/15 rounded px-1.5 py-0.5 text-xs font-mono text-white"
              />
            </div>
          </div>
          <Award className="w-8 h-8 text-[#F5B041]" />
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Next Semester Target</div>
          <div className="font-mono text-2xl font-bold text-emerald-400 mt-1 tabular-nums">{nextAvgTarget}%</div>
          <div className="text-[11px] text-slate-400 mt-1">Goal Total: {totalNextTarget} / {vault.nextSemesterSubjects.length * 100}</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 no-print">
        {[
          { id: 'this', label: 'This Semester (8 Subjects)' },
          { id: 'next', label: 'Next Semester Simulator' },
          { id: 'history', label: 'Past-Year Archive' },
          { id: 'suite', label: 'Study Suite & AI Viva' },
          { id: 'timetable', label: 'Weekly Timetable' },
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

      {/* THIS SEMESTER OR NEXT SEMESTER */}
      {(tab === 'this' || tab === 'next') && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {activeSubjects.map((s) => {
              const pct = s.possiblePointsSoFar > 0 ? Math.round((s.earnedPoints / s.possiblePointsSoFar) * 1000) / 10 : s.targetScore;
              const lost = Math.max(0, s.possiblePointsSoFar - s.earnedPoints);
              const remaining = Math.max(0, 100 - s.possiblePointsSoFar);
              const ceiling = s.earnedPoints + remaining;
              const ringOffset = 157 - (157 * Math.min(100, pct)) / 100;

              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => openSubjectModal(s, tab === 'next')}
                  className="glass-panel rounded-2xl p-4 text-left tactile-card space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-display font-bold text-white text-sm">{s.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {s.earnedPoints} / {s.possiblePointsSoFar} pts
                      </div>
                    </div>
                    <svg width="56" height="56" viewBox="0 0 60 60">
                      <circle cx="30" cy="30" r="25" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="5" />
                      <circle
                        cx="30"
                        cy="30"
                        r="25"
                        fill="none"
                        stroke={pct >= 88 ? '#00F0FF' : '#F5B041'}
                        strokeWidth="5"
                        strokeDasharray="157"
                        strokeDashoffset={ringOffset}
                        strokeLinecap="round"
                        transform="rotate(-90 30 30)"
                      />
                      <text x="30" y="34" textAnchor="middle" fill="#FFF" fontSize="11" fontWeight="700" fontFamily="JetBrains Mono">
                        {Math.round(pct)}%
                      </text>
                    </svg>
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-[10px] font-mono text-slate-400 border-t border-white/10 pt-2">
                    <span>Lost: <strong className="text-rose-300">{lost}</strong></span>
                    <span>Left: <strong className="text-[#00F0FF]">{remaining}</strong></span>
                    <span>Max: <strong className="text-emerald-300">{ceiling}</strong></span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Chapters: {s.chaptersCompleted}/{s.totalChapters} · Tap to update
                  </div>
                </button>
              );
            })}
          </div>

          <div className="glass-panel rounded-2xl p-5">
            <h3 className="font-display font-bold text-white text-sm mb-3 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#00F0FF]" /> All-Subjects Comparison Chart
            </h3>
            <canvas ref={radarCanvasRef} width={720} height={210} className="w-full h-48 rounded-xl bg-black/40 border border-white/10" />
          </div>
        </div>
      )}

      {/* PAST-YEAR ACADEMIC HISTORY ARCHIVE */}
      {tab === 'history' && (
        <div className="space-y-5">
          <div className="glass-panel rounded-2xl p-5">
            <h3 className="font-display font-bold text-white text-sm mb-3 flex items-center gap-2">
              <History className="w-4 h-4 text-[#F5B041]" /> Multi-Year Academic Progression
            </h3>
            <canvas ref={pastCanvasRef} width={640} height={180} className="w-full h-44 rounded-xl bg-black/40 border border-white/10" />
          </div>

          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h4 className="font-display font-bold text-white text-sm">Log Past Academic Year / Semester</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input type="text" value={pyLabel} onChange={(e) => setPyLabel(e.target.value)} placeholder="e.g. Grade 10 — Semester 2" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
              <input type="text" value={pyYear} onChange={(e) => setPyYear(e.target.value)} placeholder="Academic Year" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
              <input type="text" value={pySubjName} onChange={(e) => setPySubjName(e.target.value)} placeholder="Subject" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
              <input type="number" value={pyScore} onChange={(e) => setPyScore(Number(e.target.value))} placeholder="Score /100" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
              <input type="text" value={pyLessons} onChange={(e) => setPyLessons(e.target.value)} placeholder="Subject Lessons Learned" className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            </div>
            <textarea rows={2} value={pyReflection} onChange={(e) => setPyReflection(e.target.value)} placeholder="Overall semester reflection..." className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <button
              type="button"
              onClick={() => {
                if (!pyLabel.trim()) return;
                SoundFX.chime();
                updateVault((prev) => ({
                  ...prev,
                  pastYears: [
                    {
                      id: `py_${Date.now()}`,
                      label: pyLabel.trim(),
                      year: pyYear,
                      reflection: pyReflection,
                      subjects: [{ id: `pys_${Date.now()}`, name: pySubjName, finalScore: pyScore, maxScore: 100, lessonsLearned: pyLessons }],
                    },
                    ...prev.pastYears,
                  ],
                }));
                setPyLabel(''); setPyReflection(''); setPyLessons('');
              }}
              className="min-h-[44px] px-5 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
            >
              Archive Past Semester
            </button>
          </div>

          <div className="space-y-3">
            {vault.pastYears.map((py) => (
              <div key={py.id} className="glass-panel rounded-2xl p-5 space-y-2">
                <div className="flex justify-between">
                  <div className="font-display font-bold text-white">{py.label}</div>
                  <div className="text-xs font-mono text-[#F5B041]">{py.year}</div>
                </div>
                <p className="text-xs text-slate-300">{py.reflection}</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
                  {py.subjects.map((sub) => (
                    <div key={sub.id} className="p-3 rounded-xl bg-black/40 border border-white/10 text-xs">
                      <div className="flex justify-between font-semibold text-white">
                        <span>{sub.name}</span>
                        <span className="font-mono text-[#00F0FF]">{sub.finalScore}/{sub.maxScore}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">{sub.lessonsLearned}</div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* STUDY SUITE */}
      {tab === 'suite' && <StudySuite />}

      {/* AUTO-GENERATED WEEKLY STUDY TIMETABLE */}
      {tab === 'timetable' && (
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 font-display font-bold text-white">
            <Calendar className="w-5 h-5 text-[#00F0FF]" /> Auto-Generated Weekly Study Timetable (Prioritizing Weakest Subjects)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((day, dIdx) => {
              const sorted = [...vault.subjects].sort(
                (a, b) => a.earnedPoints / (a.possiblePointsSoFar || 1) - b.earnedPoints / (b.possiblePointsSoFar || 1)
              );
              const s1 = sorted[dIdx % sorted.length];
              const s2 = sorted[(dIdx + 2) % sorted.length];
              return (
                <div key={day} className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-2">
                  <div className="font-display font-bold text-[#F5B041] text-sm">{day}</div>
                  <div className="text-xs text-slate-200">05:45 – 06:45 · <strong className="text-[#00F0FF]">{s1?.name}</strong> (Deep Problem Set)</div>
                  <div className="text-xs text-slate-200">17:00 – 18:15 · <strong className="text-emerald-300">{s2?.name}</strong> (Cornell & Flashcards)</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* DEEP-DIVE SUBJECT MODAL ("EARNED OUT OF HOW MANY") */}
      {selectedSubject && (
        <div className="fixed inset-0 z-modal bg-black/80 backdrop-blur-md flex items-start sm:items-center justify-center overflow-y-auto p-4">
          <div className="glass-panel rounded-3xl p-5 sm:p-6 w-full max-w-xl my-auto space-y-4 border border-[#00F0FF]/30">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-display text-xl font-bold text-white truncate">{selectedSubject.name}</h3>
                <p className="text-xs text-slate-400">“Points Earned Out of How Many” Road to 100%</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    SoundFX.click();
                    setCalcOpen((o) => !o);
                  }}
                  title="Toggle Inline Score Calculator"
                  className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                    calcOpen
                      ? 'bg-[#00F0FF] border-[#00F0FF] text-slate-950'
                      : 'bg-white/5 border-white/15 text-[#00F0FF] hover:bg-white/10'
                  }`}
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Calc (🧮)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedSubject(null)}
                  aria-label="Close Subject Modal"
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Points Earned So Far</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={earnedInput}
                  onChange={(e) => setEarnedInput(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Out of Points Assessed So Far</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={possibleInput}
                  onChange={(e) => setPossibleInput(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-white"
                />
              </div>
            </div>

            {/* INLINE MINI SCORE CALCULATOR */}
            {calcOpen && (
              <div className="p-3.5 rounded-2xl bg-[#06080F]/90 border border-[#00F0FF]/35 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#00F0FF] flex items-center gap-1.5">
                    <Calculator className="w-3.5 h-3.5" /> Inline Score Calculator
                  </span>
                  <span className="font-mono text-xs font-bold text-white">
                    {calcEval.ok ? `= ${calcEval.value}` : calcExpr.trim() ? 'Invalid expr' : '= 0'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={calcExpr}
                    onChange={(e) => setCalcExpr(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && calcEval.ok) {
                        e.preventDefault();
                        setCalcExpr(String(calcEval.value));
                      }
                    }}
                    placeholder="Type e.g. 14 + 28 + 8.5"
                    className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-black/60 border border-white/15 font-mono text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setCalcExpr('')}
                    className="min-h-[40px] px-2.5 rounded-xl bg-white/5 border border-white/10 text-xs font-mono text-slate-300 hover:bg-white/10 cursor-pointer"
                  >
                    C
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalcExpr((prev) => prev.slice(0, -1))}
                    className="min-h-[40px] px-2.5 rounded-xl bg-white/5 border border-white/10 text-xs font-mono text-slate-300 hover:bg-white/10 cursor-pointer"
                  >
                    ⌫
                  </button>
                </div>

                <div className="grid grid-cols-5 gap-1.5">
                  {['7', '8', '9', '+', '-', '4', '5', '6', '×', '÷', '1', '2', '3', '0', '.'].map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        SoundFX.click();
                        const token = key === '+' || key === '-' || key === '×' || key === '÷' ? ` ${key} ` : key;
                        setCalcExpr((prev) => `${prev}${token}`);
                      }}
                      className="min-h-[34px] rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 font-mono text-xs font-semibold text-white cursor-pointer"
                    >
                      {key}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={!calcEval.ok}
                    onClick={() => {
                      if (!calcEval.ok) return;
                      SoundFX.click();
                      setCalcExpr(String(calcEval.value));
                    }}
                    className="min-h-[36px] rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 text-white font-mono text-xs font-bold cursor-pointer"
                  >
                    = Eval
                  </button>
                  <button
                    type="button"
                    disabled={!calcEval.ok}
                    onClick={() => {
                      if (!calcEval.ok) return;
                      SoundFX.chime();
                      setEarnedInput(Math.max(0, Math.min(100, calcEval.value)));
                    }}
                    className="min-h-[36px] rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/45 text-[#00F0FF] font-bold text-xs disabled:opacity-40 cursor-pointer hover:bg-[#00F0FF]/25"
                  >
                    Fill Earned
                  </button>
                  <button
                    type="button"
                    disabled={!calcEval.ok}
                    onClick={() => {
                      if (!calcEval.ok) return;
                      SoundFX.chime();
                      setPossibleInput(Math.max(0, Math.min(100, calcEval.value)));
                    }}
                    className="min-h-[36px] rounded-xl bg-[#F5B041]/15 border border-[#F5B041]/45 text-[#F5B041] font-bold text-xs disabled:opacity-40 cursor-pointer hover:bg-[#F5B041]/25"
                  >
                    Fill Out Of
                  </button>
                </div>
              </div>
            )}

            {/* ASSESSMENT TYPE SELECTOR ("WHAT IS IT?") */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-300">Assessment Type (“What Is It?”)</label>
                <span className="text-[11px] font-mono text-[#00F0FF]">{CATEGORY_SHORT_MAP[assessCategory]}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ASSESSMENT_CATEGORIES.map((cat) => {
                  const active = assessCategory === cat.value;
                  return (
                    <button
                      key={cat.value}
                      type="button"
                      onClick={() => {
                        SoundFX.click();
                        setAssessCategory(cat.value);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                        active
                          ? 'bg-[#00F0FF] border-[#00F0FF] text-slate-950 font-bold'
                          : 'bg-black/40 border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {cat.value}
                    </button>
                  );
                })}
              </div>
            </div>

            <input
              type="text"
              value={assessLabel}
              onChange={(e) => setAssessLabel(e.target.value)}
              placeholder={`Optional label (defaults to "${assessCategory}" when score updates)...`}
              className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />

            <button
              type="button"
              onClick={saveSubjectPoints}
              className="w-full min-h-[44px] rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" /> Save Score & Recalculate Road to 100%
            </button>

            <canvas ref={trendCanvasRef} width={460} height={140} className="w-full h-36 rounded-xl bg-black/50 border border-white/10" />

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-300">Assessment History</div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('All')}
                    className={`px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer ${
                      historyFilter === 'All' ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-400'
                    }`}
                  >
                    All
                  </button>
                  {ASSESSMENT_CATEGORIES.filter((cat) =>
                    selectedSubject.history.some((h) => (h.category || 'Custom / Other') === cat.value)
                  ).map((cat) => (
                    <button
                      key={cat.value}
                      type="button"
                      onClick={() => setHistoryFilter(cat.value)}
                      className={`px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer ${
                        historyFilter === cat.value ? 'bg-[#F5B041] text-slate-950' : 'bg-white/5 text-slate-400'
                      }`}
                    >
                      {cat.short}
                    </button>
                  ))}
                </div>
              </div>
              {selectedSubject.history
                .filter((h) => historyFilter === 'All' || (h.category || 'Custom / Other') === historyFilter)
                .map((h) => {
                  const badge = h.category ? CATEGORY_SHORT_MAP[h.category] : 'Assessment';
                  return (
                    <div key={h.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2 py-0.5 rounded-md bg-[#F5B041]/15 border border-[#F5B041]/35 text-[#F5B041] font-mono text-[10px] shrink-0">
                          [{badge}]
                        </span>
                        <span className="text-white truncate">{h.label}</span>
                      </div>
                      <span className="font-mono text-[#00F0FF] shrink-0">
                        {h.earned}/{h.possible} ({h.date})
                      </span>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* ADD SUBJECT MODAL */}
      {showAddSubj && (
        <div className="fixed inset-0 z-modal bg-black/80 backdrop-blur-md flex items-start sm:items-center justify-center overflow-y-auto p-4">
          <div className="glass-panel rounded-2xl p-6 w-full max-w-sm my-auto space-y-4">
            <h3 className="font-display font-bold text-white">Add Custom Subject</h3>
            <input
              type="text"
              value={newSubjName}
              onChange={(e) => setNewSubjName(e.target.value)}
              placeholder="Subject name (e.g. Physics, Arabic)"
              className="w-full min-h-[44px] px-3 rounded-xl bg-black/50 border border-white/15 text-sm text-white"
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowAddSubj(false)} className="flex-1 min-h-[42px] rounded-xl bg-white/10 text-xs text-white cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!newSubjName.trim()) return;
                  const newSub: SubjectRecord = {
                    id: `sub_${Date.now()}`,
                    name: newSubjName.trim(),
                    earnedPoints: 0,
                    possiblePointsSoFar: 0,
                    chaptersCompleted: 0,
                    totalChapters: 10,
                    targetScore: 95,
                    history: [],
                    notes: '',
                  };
                  updateVault((prev) => ({
                    ...prev,
                    subjects: [...prev.subjects, newSub],
                    nextSemesterSubjects: [...prev.nextSemesterSubjects, { ...newSub, id: `next_${newSub.id}` }],
                  }));
                  setNewSubjName('');
                  setShowAddSubj(false);
                }}
                className="flex-1 min-h-[42px] rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
              >
                Add Subject
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
