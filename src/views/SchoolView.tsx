import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Brain,
  Calculator,
  Calendar,
  CheckSquare,
  History,
  Mic,
  MicOff,
  Pencil,
  Plus,
  Printer,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { useAI } from '../context/AIContext';
import {
  AssessmentCategory,
  AssessmentReason,
  FeynmanSessionEntry,
  PeerBenchmarkEntry,
  ScoreLogEntry,
  SubjectRecord,
  UpcomingExamEntry,
} from '../types/vault';
import { StudySuite } from '../components/StudySuite';
import { AchievementCardModal } from '../components/AchievementCardModal';
import { ResultsPhotoStorePanel } from '../components/featuresV10/ResultsPhotoStorePanel';
import { SoundFX } from '../utils/soundfx';
import { toEthiopianDate } from '../utils/ethiopianDate';
import { createDefaultFeaturesV6, createDefaultFeaturesV7, createDefaultFeaturesV8 } from '../data/seedData';
import { sanitizePlainText } from '../utils/sanitize';

const ASSESSMENT_REASONS: AssessmentReason[] = [
  'Mid Exam',
  'Quiz / Test',
  'Assignment',
  'Class Work',
  'Exercise Book Mark',
  'Make-Up / Attendance Mark',
  'Final Exam',
  'Custom Reason',
];

function normalizeReason(entry: ScoreLogEntry): AssessmentReason {
  const raw = (entry.reason || entry.category || '').trim();
  if (raw === 'Midterm Exam' || raw === 'Mid Exam') return 'Mid Exam';
  if (raw === 'Quiz / Class Test' || raw === 'Quiz / Test') return 'Quiz / Test';
  if (raw === 'Assignment / Project' || raw === 'Assignment') return 'Assignment';
  if (raw === 'Class Work') return 'Class Work';
  if (raw === 'Exercise Book Mark') return 'Exercise Book Mark';
  if (raw === 'Make-Up / Participation Mark' || raw === 'Make-Up / Attendance Mark') {
    return 'Make-Up / Attendance Mark';
  }
  if (raw === 'Final Exam') return 'Final Exam';
  if (raw === 'Custom / Other' || raw === 'Custom Reason') return 'Custom Reason';
  const lbl = (entry.label || '').toLowerCase();
  if (lbl.includes('mid')) return 'Mid Exam';
  if (lbl.includes('quiz') || lbl.includes('test')) return 'Quiz / Test';
  if (lbl.includes('final')) return 'Final Exam';
  if (lbl.includes('essay') || lbl.includes('assign') || lbl.includes('project')) return 'Assignment';
  return 'Custom Reason';
}

function getEntryOutOf(entry: ScoreLogEntry): number {
  const raw = typeof entry.outOf === 'number' ? entry.outOf : entry.possible;
  return Number.isFinite(raw) ? Math.max(0, raw) : 0;
}

function getEntryGet(entry: ScoreLogEntry): number {
  const raw = typeof entry.get === 'number' ? entry.get : entry.earned;
  return Number.isFinite(raw) ? Math.max(0, raw) : 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatSafeEthDate(dateStr?: string): string {
  if (!dateStr || dateStr === 'Today') {
    return toEthiopianDate(new Date()).formatted;
  }
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (!Number.isNaN(dt.getTime())) return toEthiopianDate(dt).formatted;
  }
  const parsed = new Date(dateStr);
  return Number.isNaN(parsed.getTime()) ? '' : toEthiopianDate(parsed).formatted;
}

function computeSubjectStats(subj: SubjectRecord) {
  const hasHistory = subj.history.length > 0;
  const totalGet = round2(
    hasHistory
      ? subj.history.reduce((sum, h) => sum + getEntryGet(h), 0)
      : Math.max(0, subj.earnedPoints)
  );
  const totalOutOf = round2(
    hasHistory
      ? subj.history.reduce((sum, h) => sum + getEntryOutOf(h), 0)
      : Math.max(0, subj.possiblePointsSoFar)
  );
  const totalLoss = round2(Math.max(0, totalOutOf - totalGet));
  const remainingPoints = round2(Math.max(0, 100 - totalOutOf));
  const currentAvgPct = totalOutOf > 0 ? Math.round((totalGet / totalOutOf) * 1000) / 10 : 0;
  const maxAverage = round2(Math.min(100, totalGet + remainingPoints));
  return {
    totalGet,
    totalOutOf,
    totalLoss,
    remainingPoints,
    currentAvgPct,
    maxAverage,
  };
}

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
  const { vault, updateVault, metrics, registerBackHandler, unregisterBackHandler } = useVault();
  const { sendMessageToSpruce, sending: aiSending } = useAI();
  const [tab, setTab] = useState<'this' | 'next' | 'history' | 'suite' | 'timetable' | 'mastery_lab' | 'results_store'>('this');
  const [selectedSubject, setSelectedSubject] = useState<SubjectRecord | null>(null);
  const [isNextMode, setIsNextMode] = useState(false);

  // Add Subject & Rank Card modals
  const [showAddSubj, setShowAddSubj] = useState(false);
  const [newSubjName, setNewSubjName] = useState('');
  const [showRankCard, setShowRankCard] = useState(false);

  // Feature #2: Peer Accountability Comparison Log
  const [peerSubjectId, setPeerSubjectId] = useState('');
  const [peerLabel, setPeerLabel] = useState('Mid Exam');
  const [peerMyScore, setPeerMyScore] = useState(88);
  const [peerClassTop, setPeerClassTop] = useState(96);
  const [peerGroupAvg, setPeerGroupAvg] = useState(82);

  // Feature #7: Feynman Technique Active Recall Explainer
  const [feynmanSubject, setFeynmanSubject] = useState('Mathematics');
  const [feynmanTopic, setFeynmanTopic] = useState('');
  const [feynmanText, setFeynmanText] = useState('');
  const [feynmanListening, setFeynmanListening] = useState(false);
  const [feynmanNotice, setFeynmanNotice] = useState('');
  const feynmanRecRef = useRef<any>(null);

  // Feature #10: Exam Day Countdown & Bag Checklist Guard
  const [examSubjectName, setExamSubjectName] = useState('Mathematics');
  const [examTitle, setExamTitle] = useState('Midterm Exam');
  const [examDate, setExamDate] = useState(() => {
    const d = new Date(Date.now() + 3 * 86400000);
    return d.toISOString().slice(0, 10);
  });

  useEffect(() => {
    if (selectedSubject) {
      registerBackHandler('school_subject_modal', () => setSelectedSubject(null));
    } else {
      unregisterBackHandler('school_subject_modal');
    }
    return () => unregisterBackHandler('school_subject_modal');
  }, [registerBackHandler, selectedSubject, unregisterBackHandler]);

  useEffect(() => {
    if (showAddSubj) {
      registerBackHandler('school_add_subject', () => setShowAddSubj(false));
    } else {
      unregisterBackHandler('school_add_subject');
    }
    return () => unregisterBackHandler('school_add_subject');
  }, [registerBackHandler, showAddSubj, unregisterBackHandler]);

  useEffect(() => {
    if (showRankCard) {
      registerBackHandler('school_rank_card', () => setShowRankCard(false));
    } else {
      unregisterBackHandler('school_rank_card');
    }
    return () => unregisterBackHandler('school_rank_card');
  }, [registerBackHandler, showRankCard, unregisterBackHandler]);

  useEffect(() => {
    if (tab !== 'this') {
      registerBackHandler('school_subtab', () => setTab('this'));
    } else {
      unregisterBackHandler('school_subtab');
    }
    return () => unregisterBackHandler('school_subtab');
  }, [registerBackHandler, tab, unregisterBackHandler]);

  // Structured Assessment Form (Reason, Out Of, Get, On, By)
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [reasonInput, setReasonInput] = useState<AssessmentReason>('Mid Exam');
  const [customReasonText, setCustomReasonText] = useState('');
  const [outOfInput, setOutOfInput] = useState<number>(20);
  const [getInput, setGetInput] = useState<number>(15);
  const [dateInput, setDateInput] = useState<string>(new Date().toISOString().slice(0, 10));
  const [teacherInput, setTeacherInput] = useState<string>('');
  const [historyFilter, setHistoryFilter] = useState<'All' | AssessmentReason>('All');
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcExpr, setCalcExpr] = useState('');
  const [formError, setFormError] = useState('');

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

  const rememberedTeachers = useMemo(() => {
    const set = new Set<string>();
    const all = [...(vault?.subjects || []), ...(vault?.nextSemesterSubjects || [])];
    for (const s of all) {
      if (s.defaultTeacherName?.trim()) set.add(s.defaultTeacherName.trim());
      for (const h of s.history) {
        if (h.teacherName?.trim()) set.add(h.teacherName.trim());
      }
    }
    return Array.from(set);
  }, [vault?.nextSemesterSubjects, vault?.subjects]);

  if (!vault) return null;

  const getLastTeacherForSubject = (subj: SubjectRecord): string => {
    if (subj.defaultTeacherName?.trim()) return subj.defaultTeacherName.trim();
    for (let i = subj.history.length - 1; i >= 0; i--) {
      const t = subj.history[i].teacherName?.trim();
      if (t) return t;
    }
    return '';
  };

  const openSubjectModal = (subj: SubjectRecord, nextSem: boolean) => {
    SoundFX.click();
    setSelectedSubject(subj);
    setIsNextMode(nextSem);
    setEditingEntryId(null);
    setReasonInput('Mid Exam');
    setCustomReasonText('');
    setOutOfInput(20);
    setGetInput(15);
    setDateInput(new Date().toISOString().slice(0, 10));
    setTeacherInput(getLastTeacherForSubject(subj));
    setHistoryFilter('All');
    setCalcOpen(false);
    setCalcExpr('');
    setFormError('');
  };

  const calcEval = evaluateScoreExpression(calcExpr);

  const commitHistoryUpdate = (
    subjectId: string,
    updatedHistory: ScoreLogEntry[],
    rememberedTeacher?: string
  ) => {
    const totalGet = round2(updatedHistory.reduce((sum, h) => sum + getEntryGet(h), 0));
    const totalOutOf = round2(updatedHistory.reduce((sum, h) => sum + getEntryOutOf(h), 0));

    const updater = (list: SubjectRecord[]) =>
      list.map((s) =>
        s.id === subjectId
          ? {
              ...s,
              earnedPoints: totalGet,
              possiblePointsSoFar: totalOutOf,
              defaultTeacherName: rememberedTeacher?.trim() ? rememberedTeacher.trim() : s.defaultTeacherName,
              history: updatedHistory,
            }
          : s
      );

    updateVault((prev) => {
      const nextSubjects = isNextMode ? prev.subjects : updater(prev.subjects);
      const nextSemSubjects = isNextMode ? updater(prev.nextSemesterSubjects) : prev.nextSemesterSubjects;

      let nextRank = prev.estimatedClassRank;
      if (!isNextMode) {
        const semEarned = nextSubjects.reduce((acc, s) => acc + s.earnedPoints, 0);
        const semPossible = nextSubjects.reduce((acc, s) => acc + s.possiblePointsSoFar, 0);
        const avgPct = semPossible > 0 ? (semEarned / semPossible) * 100 : 0;
        nextRank = Math.max(
          1,
          Math.min(prev.classSize, Math.round(1 + ((100 - avgPct) / 100) * Math.max(1, prev.classSize * 0.45)))
        );
      }

      return {
        ...prev,
        subjects: nextSubjects,
        nextSemesterSubjects: nextSemSubjects,
        estimatedClassRank: nextRank,
      };
    });

    setSelectedSubject((prev) =>
      prev && prev.id === subjectId
        ? {
            ...prev,
            earnedPoints: totalGet,
            possiblePointsSoFar: totalOutOf,
            defaultTeacherName: rememberedTeacher?.trim() ? rememberedTeacher.trim() : prev.defaultTeacherName,
            history: updatedHistory,
          }
        : prev
    );
  };

  const handleSaveAssessment = () => {
    if (!selectedSubject) return;
    const safeOutOf = round2(Number(outOfInput));
    const safeGet = round2(Number(getInput));

    if (!Number.isFinite(safeOutOf) || safeOutOf <= 0) {
      setFormError('Out Of must be greater than 0.');
      return;
    }
    if (!Number.isFinite(safeGet) || safeGet < 0 || safeGet > safeOutOf) {
      setFormError(`Get must be between 0 and Out Of (${safeOutOf}).`);
      return;
    }

    setFormError('');
    SoundFX.chime();

    const cleanDate = dateInput.trim() || new Date().toISOString().slice(0, 10);
    const cleanTeacher = teacherInput.trim();
    const displayReason =
      reasonInput === 'Custom Reason'
        ? customReasonText.trim() || 'Custom Reason'
        : reasonInput;
    const entryLabel =
      customReasonText.trim() && reasonInput !== 'Custom Reason'
        ? `${reasonInput} — ${customReasonText.trim()}`
        : displayReason;

    const entryPayload: ScoreLogEntry = {
      id: editingEntryId || `log_${Date.now()}`,
      label: entryLabel,
      reason: displayReason,
      category: reasonInput as AssessmentCategory,
      earned: safeGet,
      possible: safeOutOf,
      get: safeGet,
      outOf: safeOutOf,
      date: cleanDate,
      teacherName: cleanTeacher || undefined,
    };

    const updatedHistory = editingEntryId
      ? selectedSubject.history.map((h) => (h.id === editingEntryId ? entryPayload : h))
      : [...selectedSubject.history, entryPayload];

    commitHistoryUpdate(selectedSubject.id, updatedHistory, cleanTeacher);
    setEditingEntryId(null);
    setCustomReasonText('');
  };

  const handleStartEditEntry = (entry: ScoreLogEntry) => {
    SoundFX.click();
    const normReason = normalizeReason(entry);
    setEditingEntryId(entry.id);
    setReasonInput(normReason);
    if (normReason === 'Custom Reason') {
      setCustomReasonText(entry.reason && entry.reason !== 'Custom Reason' ? entry.reason : entry.label || '');
    } else if (entry.label && entry.label.startsWith(`${normReason} — `)) {
      setCustomReasonText(entry.label.slice(`${normReason} — `.length));
    } else {
      setCustomReasonText('');
    }
    setOutOfInput(getEntryOutOf(entry));
    setGetInput(getEntryGet(entry));
    setDateInput(entry.date || new Date().toISOString().slice(0, 10));
    setTeacherInput(entry.teacherName || getLastTeacherForSubject(selectedSubject!));
    setFormError('');
  };

  const handleDeleteEntry = (entryId: string) => {
    if (!selectedSubject) return;
    SoundFX.click();
    const updatedHistory = selectedSubject.history.filter((h) => h.id !== entryId);
    if (editingEntryId === entryId) setEditingEntryId(null);
    commitHistoryUpdate(selectedSubject.id, updatedHistory);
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
            id="v7_school_rank_card_btn"
            type="button"
            onClick={() => {
              SoundFX.click();
              setShowRankCard(true);
            }}
            className="min-h-[42px] px-4 rounded-xl bg-[#F5B041]/15 border border-[#F5B041]/40 hover:bg-[#F5B041]/25 text-xs font-semibold text-[#F5B041] flex items-center gap-1.5 cursor-pointer"
          >
            <Award className="w-4 h-4" /> Rank Card PNG
          </button>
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
          { id: 'mastery_lab', label: 'Peer Log, Feynman & Exams' },
          { id: 'results_store', label: 'Results Photo Store' },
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
              const stats = computeSubjectStats(s);
              const pct = stats.totalOutOf > 0 ? stats.currentAvgPct : s.targetScore;
              const ringOffset = 157 - (157 * Math.min(100, pct)) / 100;
              const getBarPct = Math.min(100, stats.totalGet);
              const lossBarPct = Math.min(100 - getBarPct, stats.totalLoss);
              const teacher = getLastTeacherForSubject(s);

              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => openSubjectModal(s, tab === 'next')}
                  className="glass-panel rounded-2xl p-4 text-left tactile-card space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-display font-bold text-white text-sm truncate">{s.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {stats.totalGet} / {stats.totalOutOf} pts
                      </div>
                      {teacher && (
                        <div className="text-[10px] text-slate-400 truncate mt-0.5">By: {teacher}</div>
                      )}
                    </div>
                    <svg width="56" height="56" viewBox="0 0 60 60" className="shrink-0">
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
                  {/* Progress bar out of 100: Get (cyan) + Loss (rose) + Remaining (track) */}
                  <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden flex">
                    <div className="h-full bg-[#00F0FF]" style={{ width: `${getBarPct}%` }} />
                    <div className="h-full bg-rose-400/75" style={{ width: `${lossBarPct}%` }} />
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-[10px] font-mono text-slate-400 border-t border-white/10 pt-2">
                    <span>Loss: <strong className="text-rose-300">-{stats.totalLoss}</strong></span>
                    <span>Left: <strong className="text-[#00F0FF]">{stats.remainingPoints}</strong></span>
                    <span>Max: <strong className="text-emerald-300">{stats.maxAverage}%</strong></span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {s.history.length} assessments · Tap to log/edit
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

          {/* Interactive Exam Grade & Semester Target Reverse-Calculator */}
          {(() => {
            const targetAvg = Math.max(
              1,
              Math.min(100, vault.featuresV6?.reverseCalcTargetAvg ?? 95)
            );
            const subjRows = activeSubjects.map((s) => {
              const st = computeSubjectStats(s);
              const neededPoints = round2(Math.max(0, targetAvg - st.totalGet));
              const achievable = st.maxAverage >= targetAvg;
              const secured = st.totalGet >= targetAvg;
              const requiredOfRemainingPct =
                st.remainingPoints > 0 ? Math.round((neededPoints / st.remainingPoints) * 1000) / 10 : 0;
              return {
                subject: s,
                stats: st,
                neededPoints,
                achievable,
                secured,
                requiredOfRemainingPct,
              };
            });

            const totalGetAll = round2(subjRows.reduce((a, r) => a + r.stats.totalGet, 0));
            const totalRemAll = round2(subjRows.reduce((a, r) => a + r.stats.remainingPoints, 0));
            const totalMaxAll = round2(subjRows.reduce((a, r) => a + r.stats.maxAverage, 0));
            const desiredTotalAll = round2(targetAvg * subjRows.length);
            const neededTotalAll = round2(Math.max(0, desiredTotalAll - totalGetAll));
            const overallReqPct = totalRemAll > 0 ? Math.round((neededTotalAll / totalRemAll) * 1000) / 10 : 0;

            return (
              <div className="glass-panel rounded-2xl p-5 border border-[#F5B041]/25 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                      <Target className="w-4 h-4 text-[#F5B041]" /> Semester Target Reverse-Calculator
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Set your desired final semester score out of 100% — see the exact score needed on remaining exams/assessments per subject.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[85, 90, 95, 98, 100].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          SoundFX.click();
                          updateVault((prev) => {
                            const f6 = prev.featuresV6 || createDefaultFeaturesV6();
                            return { ...prev, featuresV6: { ...f6, reverseCalcTargetAvg: preset } };
                          });
                        }}
                        className={`min-h-[36px] px-2.5 rounded-lg font-mono text-xs font-bold cursor-pointer ${
                          targetAvg === preset
                            ? 'bg-[#F5B041] text-slate-950'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {preset}%
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={100}
                      step={0.5}
                      value={targetAvg}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(100, Number(e.target.value) || 95));
                        updateVault((prev) => {
                          const f6 = prev.featuresV6 || createDefaultFeaturesV6();
                          return { ...prev, featuresV6: { ...f6, reverseCalcTargetAvg: val } };
                        });
                      }}
                      className="w-16 min-h-[36px] px-2 rounded-lg bg-black/50 border border-[#00F0FF]/40 font-mono text-xs font-bold text-[#00F0FF] text-center"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-black/45 border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <span className="text-slate-300">
                    Overall Goal: <strong className="text-[#F5B041]">{desiredTotalAll}</strong> / {subjRows.length * 100} pts ({targetAvg}% avg)
                  </span>
                  <span className={totalMaxAll >= desiredTotalAll ? 'text-[#00F0FF]' : 'text-rose-300'}>
                    {totalGetAll >= desiredTotalAll
                      ? 'Target Already Secured!'
                      : totalMaxAll < desiredTotalAll
                        ? `Impossible (Overall Ceiling: ${round2(totalMaxAll / Math.max(1, subjRows.length))}%)`
                        : `Need ${neededTotalAll} of ${totalRemAll} remaining pts (${overallReqPct}% avg on remaining work)`}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {subjRows.map((row) => (
                    <div
                      key={row.subject.id}
                      className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                        row.secured
                          ? 'bg-emerald-500/12 border-emerald-400/35'
                          : !row.achievable
                            ? 'bg-rose-500/10 border-rose-400/30'
                            : 'bg-black/40 border-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-bold text-white truncate">{row.subject.name}</span>
                        <span className="font-mono text-[11px] text-slate-400 shrink-0">
                          {row.stats.totalGet}/{row.stats.totalOutOf}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono">
                        {row.secured ? (
                          <span className="text-emerald-300 font-bold">Secured ({row.stats.totalGet} ≥ {targetAvg})</span>
                        ) : !row.achievable ? (
                          <span className="text-rose-300 font-bold">
                            Max Ceiling {row.stats.maxAverage}% (&lt; {targetAvg}%)
                          </span>
                        ) : (
                          <span className="text-[#00F0FF]">
                            Need <strong>{row.neededPoints}</strong> / {row.stats.remainingPoints} left ({row.requiredOfRemainingPct}%)
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Automated "Next Exam" Grade Target Simulator */}
          {(() => {
            const sim = vault.featuresV8?.examSimulator || createDefaultFeaturesV8().examSimulator;
            const selectedSubj = activeSubjects.find((s) => s.id === sim.subjectId) || activeSubjects[0];
            if (!selectedSubj) return null;
            const st = computeSubjectStats(selectedSubj);
            const weight = Math.max(1, Math.min(st.remainingPoints || 100, sim.upcomingWeight || 40));
            const targetFinal = Math.max(1, Math.min(100, sim.targetFinalScore || selectedSubj.targetScore || 95));
            const neededPtsOnExam = round2(Math.max(0, targetFinal - st.totalGet));
            const requiredExamPct = weight > 0 ? Math.round((neededPtsOnExam / weight) * 1000) / 10 : 0;
            const secured = st.totalGet >= targetFinal;
            const achievableInThisExam = neededPtsOnExam <= weight;
            const scenarios = [
              { label: 'Minimum (70%)', examPct: 70 },
              { label: 'Solid Target (85%)', examPct: 85 },
              { label: 'Top Execution (95%)', examPct: 95 },
            ].map((sc) => ({
              ...sc,
              gained: round2((sc.examPct / 100) * weight),
              projectedTotal: round2(st.totalGet + (sc.examPct / 100) * weight),
            }));

            const updateSim = (patch: Partial<typeof sim>) => {
              updateVault((prev) => {
                const v8 = prev.featuresV8 || createDefaultFeaturesV8();
                return {
                  ...prev,
                  featuresV8: {
                    ...v8,
                    examSimulator: { ...v8.examSimulator, ...patch },
                  },
                };
              });
            };

            return (
              <div id="v8_next_exam_simulator" className="glass-panel rounded-2xl p-5 border border-[#00F0FF]/25 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                      <Calculator className="w-4 h-4 text-[#00F0FF]" /> Automated &ldquo;Next Exam&rdquo; Grade Target Simulator
                    </h3>
                    <p className="text-xs text-slate-400">
                      Simulate your exact upcoming exam score requirement and compare Best / Expected / Minimum scenarios.
                    </p>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-xl font-mono text-xs font-bold ${
                      secured
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : achievableInThisExam
                        ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {secured
                      ? 'Goal Secured'
                      : achievableInThisExam
                      ? `Need ${requiredExamPct}% on Exam`
                      : `Needs >${weight} pts (${round2(neededPtsOnExam - weight)} more after)`}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Subject</label>
                    <select
                      value={selectedSubj.id}
                      onChange={(e) => updateSim({ subjectId: e.target.value })}
                      className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                    >
                      {activeSubjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({computeSubjectStats(s).totalGet}/{computeSubjectStats(s).totalOutOf})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      Upcoming Exam Out Of (Max {st.remainingPoints} left)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, st.remainingPoints || 100)}
                      value={weight}
                      onChange={(e) => updateSim({ upcomingWeight: Math.max(1, Number(e.target.value) || 20) })}
                      className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-[#00F0FF]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Desired Final Total (/100)</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={targetFinal}
                      onChange={(e) => updateSim({ targetFinalScore: Math.max(1, Math.min(100, Number(e.target.value) || 95)) })}
                      className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-[#F5B041]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {scenarios.map((sc) => (
                    <div key={sc.label} className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-1">
                      <div className="text-[11px] text-slate-400">{sc.label}</div>
                      <div className="font-mono text-sm font-bold text-white">
                        +{sc.gained} / {weight} pts
                      </div>
                      <div className="text-xs font-mono text-[#00F0FF]">
                        Projected Total: {sc.projectedTotal}%
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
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

      {/* TAB 6: PEER BENCHMARKS (#2), FEYNMAN ACTIVE RECALL (#7), EXAM COUNTDOWN & BAG GUARD (#10) */}
      {tab === 'mastery_lab' && (() => {
        const v7 = vault.featuresV7 || createDefaultFeaturesV7();
        const activeSubjForPeer =
          vault.subjects.find((s) => s.id === (peerSubjectId || vault.subjects[0]?.id)) || vault.subjects[0];
        const todayStr = new Date().toISOString().slice(0, 10);

        const handleSavePeerBenchmark = () => {
          if (!activeSubjForPeer) return;
          const cleanLabel = sanitizePlainText(peerLabel, 60) || 'Assessment';
          const entry: PeerBenchmarkEntry = {
            id: `v7_peer_${Date.now()}`,
            subjectId: activeSubjForPeer.id,
            subjectName: activeSubjForPeer.name,
            assessmentLabel: cleanLabel,
            myScorePct: Math.max(0, Math.min(100, Number(peerMyScore) || 0)),
            classTopPct: Math.max(0, Math.min(100, Number(peerClassTop) || 0)),
            studyGroupAvgPct: Math.max(0, Math.min(100, Number(peerGroupAvg) || 0)),
            date: todayStr,
          };
          updateVault((prev) => {
            const cur = prev.featuresV7 || createDefaultFeaturesV7();
            return {
              ...prev,
              featuresV7: {
                ...cur,
                peerBenchmarks: [entry, ...cur.peerBenchmarks].slice(0, 40),
              },
            };
          });
          SoundFX.chime();
        };

        const toggleFeynmanMic = () => {
          if (feynmanListening) {
            try {
              feynmanRecRef.current?.stop?.();
            } catch {
              // ignore
            }
            setFeynmanListening(false);
            return;
          }
          const win = window as unknown as {
            SpeechRecognition?: new () => any;
            webkitSpeechRecognition?: new () => any;
          };
          const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
          if (!SR) {
            setFeynmanNotice('Voice input unavailable in this browser — type your Feynman explanation below.');
            return;
          }
          try {
            const rec = new SR();
            rec.lang = 'en-US';
            rec.interimResults = false;
            rec.onresult = (ev: any) => {
              const transcript = ev.results?.[0]?.[0]?.transcript || '';
              if (transcript) {
                setFeynmanText((prev) => (prev ? `${prev} ${transcript}` : transcript));
              }
              setFeynmanListening(false);
            };
            rec.onerror = () => setFeynmanListening(false);
            rec.onend = () => setFeynmanListening(false);
            feynmanRecRef.current = rec;
            rec.start();
            setFeynmanListening(true);
            setFeynmanNotice('');
          } catch {
            setFeynmanListening(false);
          }
        };

        const handleGradeFeynman = async () => {
          const cleanTopic = sanitizePlainText(feynmanTopic, 80);
          const cleanExpl = sanitizePlainText(feynmanText, 1200);
          if (!cleanTopic || cleanExpl.length < 12) {
            setFeynmanNotice('Enter a topic name and explain it simply (at least 12 characters).');
            return;
          }
          setFeynmanNotice('Grading explanation clarity...');
          const prompt = `Evaluate this student's Feynman Technique explanation for ${feynmanSubject} — Topic: "${cleanTopic}". Explanation: "${cleanExpl}". Return STRICT JSON ONLY: {"score": 0-100, "feedback": "1 concise sentence identifying missing steps or praise."}`;
          let clarityScore = Math.min(96, Math.max(48, Math.round(45 + Math.min(45, cleanExpl.split(/\s+/).length * 1.4))));
          let gapsFeedback = 'Clear intuition! Add one concrete formula or real-world example to reach 100% mastery.';
          try {
            const reply = await sendMessageToSpruce(prompt);
            const jsonMatch = reply.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              const parsed = JSON.parse(jsonMatch[0]) as { score?: number; feedback?: string };
              if (typeof parsed.score === 'number' && Number.isFinite(parsed.score)) {
                clarityScore = Math.max(0, Math.min(100, Math.round(parsed.score)));
              }
              if (parsed.feedback) {
                gapsFeedback = sanitizePlainText(parsed.feedback, 220);
              }
            } else if (reply.trim()) {
              gapsFeedback = sanitizePlainText(reply, 220);
            }
          } catch {
            // Deterministic local fallback already initialized above
          }

          const session: FeynmanSessionEntry = {
            id: `v7_feyn_${Date.now()}`,
            subject: sanitizePlainText(feynmanSubject, 40) || 'General',
            topic: cleanTopic,
            explanation: cleanExpl,
            clarityScore,
            gapsFeedback,
            date: todayStr,
          };
          updateVault((prev) => {
            const cur = prev.featuresV7 || createDefaultFeaturesV7();
            return {
              ...prev,
              mirror: { ...prev.mirror, xp: prev.mirror.xp + 20 },
              featuresV7: {
                ...cur,
                feynmanSessions: [session, ...cur.feynmanSessions].slice(0, 30),
              },
            };
          });
          SoundFX.chime();
          setFeynmanTopic('');
          setFeynmanText('');
          setFeynmanNotice(`Scored ${clarityScore}% clarity (+20 XP).`);
        };

        const DEFAULT_CHECKLIST_ITEMS = ['Student ID', 'Calculator & Pens', 'Key Formulas Sheet', 'Early Sleep (8h)'];
        const handleAddExam = () => {
          const cleanTitle = sanitizePlainText(examTitle, 70);
          if (!cleanTitle || !examDate) return;
          const checklist: Record<string, boolean> = {};
          DEFAULT_CHECKLIST_ITEMS.forEach((item) => {
            checklist[item] = false;
          });
          const item: UpcomingExamEntry = {
            id: `v7_exam_${Date.now()}`,
            subjectName: sanitizePlainText(examSubjectName, 45) || 'Mathematics',
            title: cleanTitle,
            examDate,
            readinessChecklist: checklist,
          };
          updateVault((prev) => {
            const cur = prev.featuresV7 || createDefaultFeaturesV7();
            return {
              ...prev,
              featuresV7: {
                ...cur,
                upcomingExams: [...cur.upcomingExams, item].sort((a, b) => a.examDate.localeCompare(b.examDate)),
              },
            };
          });
          SoundFX.chime();
          setExamTitle('');
        };

        const toggleExamCheck = (examId: string, key: string) => {
          SoundFX.click();
          updateVault((prev) => {
            const cur = prev.featuresV7 || createDefaultFeaturesV7();
            return {
              ...prev,
              featuresV7: {
                ...cur,
                upcomingExams: cur.upcomingExams.map((ex) =>
                  ex.id === examId
                    ? {
                        ...ex,
                        readinessChecklist: {
                          ...ex.readinessChecklist,
                          [key]: !ex.readinessChecklist[key],
                        },
                      }
                    : ex
                ),
              },
            };
          });
        };

        const removeExam = (examId: string) => {
          SoundFX.click();
          updateVault((prev) => {
            const cur = prev.featuresV7 || createDefaultFeaturesV7();
            return {
              ...prev,
              featuresV7: {
                ...cur,
                upcomingExams: cur.upcomingExams.filter((ex) => ex.id !== examId),
              },
            };
          });
        };

        return (
          <div className="space-y-6">
            {/* FEATURE #10: EXAM COUNTDOWN & BAG/READINESS GUARD */}
            <section id="v7_exam_countdown_guard" className="glass-panel rounded-2xl p-5 space-y-4 border border-[#00F0FF]/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                    <CheckSquare className="w-5 h-5 text-[#00F0FF]" /> Exam Day Countdown &amp; Readiness Guard
                  </h3>
                  <p className="text-xs text-slate-400">
                    Automatically feeds 48h &amp; 24h Smart Notification Center alerts and tracks bag essentials.
                  </p>
                </div>
                <span className="text-xs font-mono text-[#F5B041]">
                  {v7.upcomingExams.length} Scheduled
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <select
                  value={examSubjectName}
                  onChange={(e) => setExamSubjectName(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                >
                  {vault.subjects.map((s) => (
                    <option key={s.id} value={s.name}>{s.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  placeholder="Exam title (e.g. Midterm Exam)"
                  className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <input
                  type="date"
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
                />
                <button
                  type="button"
                  onClick={handleAddExam}
                  className="min-h-[42px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Schedule Exam
                </button>
              </div>

              {v7.upcomingExams.length === 0 ? (
                <div className="p-4 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-400 text-center">
                  No upcoming exams added yet. Schedule your next test above for automatic 48h/24h alerts &amp; bag prep checklist.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {v7.upcomingExams.map((ex) => {
                    const diffDays = Math.ceil(
                      (new Date(`${ex.examDate}T08:00:00`).getTime() - Date.now()) / 86400000
                    );
                    const checks = Object.entries(ex.readinessChecklist || {});
                    const doneCount = checks.filter(([, ok]) => ok).length;
                    const urgent = diffDays <= 2 && diffDays >= 0;
                    return (
                      <div
                        key={ex.id}
                        className={`p-4 rounded-2xl bg-black/45 border space-y-3 ${
                          urgent ? 'border-[#F5B041]/55' : 'border-white/10'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-mono text-[#00F0FF]">{ex.subjectName}</div>
                            <div className="font-display font-bold text-sm text-white truncate">{ex.title}</div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {ex.examDate} ({formatSafeEthDate(ex.examDate)})
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`px-2.5 py-1 rounded-lg font-mono text-xs font-bold ${
                                diffDays < 0
                                  ? 'bg-white/10 text-slate-400'
                                  : urgent
                                  ? 'bg-[#F5B041]/20 text-[#F5B041]'
                                  : 'bg-[#00F0FF]/15 text-[#00F0FF]'
                              }`}
                            >
                              {diffDays < 0 ? 'Passed' : diffDays === 0 ? 'TODAY' : `${diffDays}d left`}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeExam(ex.id)}
                              aria-label="Remove exam"
                              className="p-1.5 rounded-lg bg-white/5 text-slate-400 hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="text-[11px] text-slate-400 flex justify-between">
                          <span>Bag &amp; Sleep Readiness</span>
                          <span className="font-mono text-emerald-300">{doneCount}/{checks.length} ready</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {checks.map(([item, checked]) => (
                            <button
                              key={item}
                              type="button"
                              onClick={() => toggleExamCheck(ex.id, item)}
                              className={`px-2.5 py-2 rounded-lg text-[11px] text-left border transition cursor-pointer flex items-center gap-1.5 ${
                                checked
                                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                              }`}
                            >
                              <span className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${checked ? 'bg-emerald-400 border-emerald-400 text-slate-950 font-bold' : 'border-white/30'}`}>
                                {checked ? '✓' : ''}
                              </span>
                              <span className="truncate">{item}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* FEATURE #7: ACTIVE RECALL & FEYNMAN TECHNIQUE EXPLAINER */}
            <section id="v7_feynman_lab" className="glass-panel rounded-2xl p-5 space-y-4 border border-[#F5B041]/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                    <Brain className="w-5 h-5 text-[#F5B041]" /> Active Recall &amp; Feynman Technique Lab
                  </h3>
                  <p className="text-xs text-slate-400">
                    Explain any concept in plain language (type or speak) — Spruce grades your clarity from 0–100% and pinpoints gaps.
                  </p>
                </div>
                <span className="text-xs font-mono text-emerald-400">+20 XP / Session</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={feynmanSubject}
                  onChange={(e) => setFeynmanSubject(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                >
                  {vault.subjects.map((s) => (
                    <option key={s.id} value={s.name}>{s.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={feynmanTopic}
                  onChange={(e) => setFeynmanTopic(e.target.value)}
                  placeholder="Concept (e.g. Quadratic Roots, Supply & Demand)"
                  className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
              </div>

              <textarea
                rows={3}
                value={feynmanText}
                onChange={(e) => setFeynmanText(e.target.value)}
                placeholder="Teach it as if explaining to a 12-year-old without peeking at your notes..."
                className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white leading-relaxed"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={toggleFeynmanMic}
                    className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer border ${
                      feynmanListening
                        ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                        : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {feynmanListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-[#00F0FF]" />}
                    {feynmanListening ? 'Stop Voice' : 'Speak Explanation'}
                  </button>
                  <button
                    type="button"
                    disabled={aiSending}
                    onClick={handleGradeFeynman}
                    className="min-h-[42px] px-5 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Sparkles className="w-4 h-4" />
                    {aiSending ? 'Evaluating...' : 'Grade Clarity & Save'}
                  </button>
                </div>
                {feynmanNotice && <span className="text-xs text-[#00F0FF]">{feynmanNotice}</span>}
              </div>

              {v7.feynmanSessions.length > 0 && (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {v7.feynmanSessions.slice(0, 8).map((fs) => (
                    <div key={fs.id} className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">
                          {fs.subject}: <span className="text-[#00F0FF]">{fs.topic}</span>
                        </span>
                        <span className="font-mono font-bold text-[#F5B041] shrink-0">
                          Clarity {fs.clarityScore}% · {fs.date}
                        </span>
                      </div>
                      <p className="text-slate-400 line-clamp-2">{fs.explanation}</p>
                      <div className="text-[11px] text-emerald-300">Feedback: {fs.gapsFeedback}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* FEATURE #2: STUDY BUDDY & PEER ACCOUNTABILITY COMPARISON LOG */}
            <section id="v7_peer_benchmark_log" className="glass-panel rounded-2xl p-5 space-y-4 border border-white/10">
              <div>
                <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                  <Users className="w-5 h-5 text-emerald-400" /> Peer Accountability &amp; Class Benchmark Log
                </h3>
                <p className="text-xs text-slate-400">
                  Track how your score compares with the Class Top Score and Study Group Average per exam.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <select
                  value={activeSubjForPeer?.id || ''}
                  onChange={(e) => setPeerSubjectId(e.target.value)}
                  className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                >
                  {vault.subjects.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={peerLabel}
                  onChange={(e) => setPeerLabel(e.target.value)}
                  placeholder="Assessment (e.g. Quiz 2)"
                  className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
                <label className="flex flex-col text-[10px] text-slate-400">
                  My %
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={peerMyScore}
                    onChange={(e) => setPeerMyScore(Number(e.target.value))}
                    className="min-h-[36px] mt-0.5 px-2.5 rounded-lg bg-black/50 border border-white/15 text-xs font-mono text-[#00F0FF]"
                  />
                </label>
                <label className="flex flex-col text-[10px] text-slate-400">
                  Class Top %
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={peerClassTop}
                    onChange={(e) => setPeerClassTop(Number(e.target.value))}
                    className="min-h-[36px] mt-0.5 px-2.5 rounded-lg bg-black/50 border border-white/15 text-xs font-mono text-[#F5B041]"
                  />
                </label>
                <label className="flex flex-col text-[10px] text-slate-400">
                  Group Avg %
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={peerGroupAvg}
                    onChange={(e) => setPeerGroupAvg(Number(e.target.value))}
                    className="min-h-[36px] mt-0.5 px-2.5 rounded-lg bg-black/50 border border-white/15 text-xs font-mono text-emerald-300"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={handleSavePeerBenchmark}
                className="min-h-[42px] px-5 rounded-xl bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Log Benchmark Comparison
              </button>

              {v7.peerBenchmarks.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {v7.peerBenchmarks.slice(0, 10).map((pb) => {
                    const diffVsGroup = round2(pb.myScorePct - pb.studyGroupAvgPct);
                    const gapToTop = round2(pb.classTopPct - pb.myScorePct);
                    return (
                      <div key={pb.id} className="p-3.5 rounded-xl bg-black/45 border border-white/10 text-xs space-y-1.5">
                        <div className="flex justify-between gap-2">
                          <span className="font-semibold text-white">{pb.subjectName} · {pb.assessmentLabel}</span>
                          <span className="font-mono text-[11px] text-slate-400">{pb.date}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 font-mono text-center pt-1">
                          <div className="p-1.5 rounded-lg bg-white/5">
                            <div className="text-[10px] text-slate-400">You</div>
                            <div className="text-[#00F0FF] font-bold">{pb.myScorePct}%</div>
                          </div>
                          <div className="p-1.5 rounded-lg bg-white/5">
                            <div className="text-[10px] text-slate-400">Class Top</div>
                            <div className="text-[#F5B041] font-bold">{pb.classTopPct}%</div>
                          </div>
                          <div className="p-1.5 rounded-lg bg-white/5">
                            <div className="text-[10px] text-slate-400">Group Avg</div>
                            <div className="text-emerald-300 font-bold">{pb.studyGroupAvgPct}%</div>
                          </div>
                        </div>
                        <div className="flex justify-between text-[11px] pt-0.5">
                          <span className={diffVsGroup >= 0 ? 'text-emerald-400' : 'text-rose-300'}>
                            {diffVsGroup >= 0 ? `+${diffVsGroup}% above group` : `${diffVsGroup}% vs group`}
                          </span>
                          <span className="text-slate-400">
                            {gapToTop <= 0 ? 'Class #1 Match!' : `${gapToTop}% behind top`}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        );
      })()}

      {/* DEEP-DIVE SUBJECT MODAL (REASON / OUT OF / GET / ON / BY -> LOSS, REMAINING & MAX AVG) */}
      {selectedSubject && (() => {
        const modalStats = computeSubjectStats(selectedSubject);
        const previewOutOf = Number.isFinite(outOfInput) ? Math.max(0, outOfInput) : 0;
        const previewGet = Number.isFinite(getInput) ? Math.max(0, getInput) : 0;
        const previewPct = previewOutOf > 0 ? Math.round((previewGet / previewOutOf) * 1000) / 10 : 0;
        const previewLoss = round2(Math.max(0, previewOutOf - previewGet));
        const selectedEthDate = formatSafeEthDate(dateInput);
        const modalGetPct = Math.min(100, modalStats.totalGet);
        const modalLossPct = Math.min(100 - modalGetPct, modalStats.totalLoss);

        return (
          <div className="fixed inset-0 z-modal bg-black/80 backdrop-blur-md flex items-start sm:items-center justify-center overflow-y-auto p-4">
            <div className="glass-panel rounded-3xl p-5 sm:p-6 w-full max-w-2xl my-auto space-y-4 border border-[#00F0FF]/30">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-display text-xl font-bold text-white truncate">{selectedSubject.name}</h3>
                  <p className="text-xs text-slate-400">
                    Assessment Engine: Reason · Out Of · Get · On · By → Loss, Remaining &amp; Max Average
                  </p>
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

              {/* CUMULATIVE SUBJECT TOTALS STRIP (OUT OF 100) */}
              <div className="p-3.5 rounded-2xl bg-black/45 border border-white/10 space-y-2.5">
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                  <div className="p-2 rounded-xl bg-white/5">
                    <div className="text-[10px] text-slate-400">Total Get</div>
                    <div className="font-mono text-sm font-bold text-[#00F0FF]">{modalStats.totalGet}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-white/5">
                    <div className="text-[10px] text-slate-400">Out Of</div>
                    <div className="font-mono text-sm font-bold text-white">{modalStats.totalOutOf}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-white/5">
                    <div className="text-[10px] text-slate-400">Total Loss</div>
                    <div className="font-mono text-sm font-bold text-rose-300">-{modalStats.totalLoss}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-white/5">
                    <div className="text-[10px] text-slate-400">Remaining</div>
                    <div className="font-mono text-sm font-bold text-[#F5B041]">{modalStats.remainingPoints}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-white/5">
                    <div className="text-[10px] text-slate-400">Current Avg</div>
                    <div className="font-mono text-sm font-bold text-white">{modalStats.currentAvgPct}%</div>
                  </div>
                  <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-400/25">
                    <div className="text-[10px] text-emerald-300">Max Avg</div>
                    <div className="font-mono text-sm font-bold text-emerald-300">{modalStats.maxAverage}%</div>
                  </div>
                </div>
                <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden flex">
                  <div className="h-full bg-[#00F0FF]" style={{ width: `${modalGetPct}%` }} />
                  <div className="h-full bg-rose-400/80" style={{ width: `${modalLossPct}%` }} />
                </div>
                <div className="text-[11px] text-slate-400 flex flex-wrap justify-between gap-2 font-mono">
                  <span>{modalStats.totalGet} pts earned / {modalStats.totalOutOf} assessed</span>
                  <span>{modalStats.remainingPoints} pts left → {modalStats.maxAverage}% max possible final score</span>
                </div>
              </div>

              {/* 1. REASON (SELECTABLE PILLS) */}
              <div className="space-y-2 p-3.5 rounded-2xl bg-black/35 border border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">
                    {editingEntryId ? 'Editing Assessment Entry' : 'Add Assessment Entry'}
                  </span>
                  {editingEntryId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingEntryId(null);
                        setCustomReasonText('');
                        setFormError('');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white/10 text-[11px] text-slate-200 cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-slate-300">1. Reason</label>
                  <div className="flex flex-wrap gap-1.5">
                    {ASSESSMENT_REASONS.map((r) => {
                      const active = reasonInput === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            SoundFX.click();
                            setReasonInput(r);
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                            active
                              ? 'bg-[#00F0FF] border-[#00F0FF] text-slate-950 font-bold'
                              : 'bg-black/40 border-white/10 text-slate-300 hover:border-white/25'
                          }`}
                        >
                          {r}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    value={customReasonText}
                    onChange={(e) => setCustomReasonText(e.target.value)}
                    placeholder={
                      reasonInput === 'Custom Reason'
                        ? 'Enter custom reason (e.g. Lab Practical, Oral Exam)...'
                        : `Optional topic note for ${reasonInput} (e.g. Chapter 4)...`
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                  />
                </div>

                {/* 2. OUT OF & 3. GET */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">2. Out Of (Max Points)</label>
                    <input
                      type="number"
                      min={0.5}
                      max={100}
                      step="0.5"
                      value={outOfInput}
                      onChange={(e) => setOutOfInput(Number(e.target.value))}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">3. Get (Points Scored)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={getInput}
                      onChange={(e) => setGetInput(Number(e.target.value))}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-sm text-white"
                    />
                  </div>
                </div>

                {/* LIVE PER-ENTRY INSTANT FEEDBACK */}
                <div className="px-3 py-2 rounded-xl bg-[#06080F]/80 border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <span className="text-slate-300">
                    Entry Score: <strong className="text-[#00F0FF]">{previewGet}/{previewOutOf} ({previewPct}%)</strong>
                  </span>
                  <span className={previewGet > previewOutOf ? 'text-rose-400 font-bold' : 'text-rose-300'}>
                    {previewGet > previewOutOf
                      ? `Get cannot exceed Out Of (${previewOutOf})`
                      : `Loss: -${previewLoss} pts lost`}
                  </span>
                </div>

                {/* INLINE MINI SCORE CALCULATOR */}
                {calcOpen && (
                  <div className="p-3.5 rounded-2xl bg-[#06080F]/95 border border-[#00F0FF]/35 space-y-2.5">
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
                          setGetInput(Math.max(0, Math.min(100, calcEval.value)));
                        }}
                        className="min-h-[36px] rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/45 text-[#00F0FF] font-bold text-xs disabled:opacity-40 cursor-pointer hover:bg-[#00F0FF]/25"
                      >
                        Fill Get
                      </button>
                      <button
                        type="button"
                        disabled={!calcEval.ok}
                        onClick={() => {
                          if (!calcEval.ok) return;
                          SoundFX.chime();
                          setOutOfInput(Math.max(0.5, Math.min(100, calcEval.value)));
                        }}
                        className="min-h-[36px] rounded-xl bg-[#F5B041]/15 border border-[#F5B041]/45 text-[#F5B041] font-bold text-xs disabled:opacity-40 cursor-pointer hover:bg-[#F5B041]/25"
                      >
                        Fill Out Of
                      </button>
                    </div>
                  </div>
                )}

                {/* 4. ON (DATE) & 5. BY (TEACHER NAME) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">4. On (Date)</label>
                    <input
                      type="date"
                      value={dateInput}
                      onChange={(e) => setDateInput(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
                    />
                    {selectedEthDate && (
                      <div className="text-[10px] font-mono text-[#F5B041] mt-1">
                        {dateInput} · {selectedEthDate}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-1">5. By (Teacher Name)</label>
                    <div className="relative">
                      <input
                        type="text"
                        list="harun-teacher-suggestions"
                        value={teacherInput}
                        onChange={(e) => setTeacherInput(e.target.value)}
                        placeholder="e.g. Mr. Dawit / Teacher Kebede"
                        className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                      />
                      <datalist id="harun-teacher-suggestions">
                        {rememberedTeachers.map((t) => (
                          <option key={t} value={t} />
                        ))}
                      </datalist>
                    </div>
                    {rememberedTeachers.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {rememberedTeachers.slice(0, 4).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setTeacherInput(t)}
                            className="px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/15 border border-white/10 text-[10px] text-slate-300 flex items-center gap-1 cursor-pointer"
                          >
                            <UserCheck className="w-2.5 h-2.5 text-[#00F0FF]" /> {t}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {formError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200">
                    {formError}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleSaveAssessment}
                  className="w-full min-h-[44px] rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  {editingEntryId
                    ? 'Update Assessment & Recalculate Subject Totals'
                    : 'Save Assessment & Recalculate Road to 100%'}
                </button>
              </div>

              <canvas ref={trendCanvasRef} width={460} height={140} className="w-full h-36 rounded-xl bg-black/50 border border-white/10" />

              {/* ASSESSMENT HISTORY */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-300">
                    Assessment History ({selectedSubject.history.length})
                  </div>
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
                    {ASSESSMENT_REASONS.filter((r) =>
                      selectedSubject.history.some((h) => normalizeReason(h) === r)
                    ).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setHistoryFilter(r)}
                        className={`px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer ${
                          historyFilter === r ? 'bg-[#F5B041] text-slate-950' : 'bg-white/5 text-slate-400'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                {selectedSubject.history.length === 0 ? (
                  <div className="p-4 rounded-xl bg-black/40 border border-white/10 text-center text-xs text-slate-400">
                    No assessments recorded yet. Add your first assessment above to calculate Loss, Remaining &amp; Max Average.
                  </div>
                ) : (
                  selectedSubject.history
                    .filter((h) => historyFilter === 'All' || normalizeReason(h) === historyFilter)
                    .map((h) => {
                      const entryOutOf = getEntryOutOf(h);
                      const entryGet = getEntryGet(h);
                      const entryPct = entryOutOf > 0 ? Math.round((entryGet / entryOutOf) * 1000) / 10 : 0;
                      const entryLoss = round2(Math.max(0, entryOutOf - entryGet));
                      const displayReason = h.reason || (h.label && h.label !== 'Assessment' ? h.label : normalizeReason(h));
                      const entryDate = h.date || 'Today';
                      const ethBadge = formatSafeEthDate(h.date);
                      const entryTeacher = h.teacherName?.trim() || 'Not specified';

                      return (
                        <div
                          key={h.id}
                          className={`p-3 rounded-xl bg-black/45 border flex items-start justify-between gap-2.5 text-xs ${
                            editingEntryId === h.id ? 'border-[#00F0FF]' : 'border-white/10'
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="text-slate-100 leading-relaxed flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span>
                                <span className="text-slate-400">Reason:</span>{' '}
                                <strong className="text-[#F5B041]">{displayReason}</strong>
                              </span>
                              <span className="text-slate-500">•</span>
                              <span className="font-mono">
                                <span className="text-slate-400">Out Of:</span>{' '}
                                <strong className="text-white">{entryOutOf}</strong>
                              </span>
                              <span className="text-slate-500">•</span>
                              <span className="font-mono">
                                <span className="text-slate-400">Get:</span>{' '}
                                <strong className="text-[#00F0FF]">{entryGet} ({entryPct}%)</strong>
                              </span>
                              <span className="text-slate-500">•</span>
                              <span className="font-mono">
                                <span className="text-slate-400">Loss:</span>{' '}
                                <strong className="text-rose-300">-{entryLoss} pts</strong>
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 flex flex-wrap items-center gap-x-1.5">
                              <span>
                                On: <span className="text-slate-200">{entryDate}</span>
                                {ethBadge ? ` (${ethBadge})` : ''}
                              </span>
                              <span>•</span>
                              <span>
                                By: <span className="text-slate-200">{entryTeacher}</span>
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleStartEditEntry(h)}
                              title="Edit assessment"
                              aria-label="Edit assessment"
                              className="min-w-[32px] min-h-[32px] rounded-lg bg-white/5 hover:bg-[#00F0FF]/20 text-slate-300 hover:text-[#00F0FF] flex items-center justify-center cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteEntry(h.id)}
                              title="Delete assessment"
                              aria-label="Delete assessment"
                              className="min-w-[32px] min-h-[32px] rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {tab === 'results_store' && <ResultsPhotoStorePanel />}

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
      <AchievementCardModal open={showRankCard} onClose={() => setShowRankCard(false)} />
    </div>
  );
};
