import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  Code2,
  Eye,
  EyeOff,
  Focus,
  Globe2,
  Layers,
  Mic,
  Network,
  Play,
  Plus,
  Square,
  Timer,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { useAI } from '../context/AIContext';
import { SoundFX } from '../utils/soundfx';
import { DeepWorkTunnelModal } from './DeepWorkTunnelModal';

const ETHIOPIA_ATLAS = [
  { region: 'Shashemene (Oromia)', coords: '7.20° N, 38.60° E', facts: 'Major crossroads town in West Arsi Zone, Great Rift Valley corridor near Lake Awassa and Wondo Genet hot springs.' },
  { region: 'Addis Ababa (Finfinne)', coords: '9.03° N, 38.74° E', facts: 'Capital of Ethiopia and Diplomatic Capital of Africa (African Union HQ), elevation 2,355m.' },
  { region: 'Axum (Tigray)', coords: '14.12° N, 38.72° E', facts: 'Heart of the ancient Aksumite Empire, famed for monolithic granite stelae and early international trade.' },
  { region: 'Lalibela (Amhara)', coords: '12.03° N, 39.04° E', facts: 'UNESCO heritage site famous for 12th-century monolithic rock-hewn architecture.' },
  { region: 'Bale Mountains & Sof Omar', coords: '6.90° N, 39.75° E', facts: 'Afro-alpine plateau, home to the Ethiopian wolf and the vast Sof Omar limestone cave system.' },
  { region: 'Harar Jugol', coords: '9.31° N, 42.12° E', facts: 'Historic walled city and major center of Islamic scholarship in the Horn of Africa.' },
];

export const StudySuite: React.FC = () => {
  const { vault, updateVault } = useVault();
  const { sendMessageToSpruce, speakAsSpruce } = useAI();

  const [tool, setTool] = useState<
    'flashcards' | 'viva' | 'cornell' | 'mistakes' | 'calc' | 'sandbox' | 'mindmap' | 'atlas' | 'voicememos' | 'speech' | 'tunnel'
  >('flashcards');

  // Flashcards
  const [cardIdx, setCardIdx] = useState(0);
  const [showBack, setShowBack] = useState(false);
  const [newFcFront, setNewFcFront] = useState('');
  const [newFcBack, setNewFcBack] = useState('');
  const [newFcSubj, setNewFcSubj] = useState('Mathematics');

  // Mock Examiner & Oral Viva
  const [vivaSubject, setVivaSubject] = useState('Mathematics');
  const [vivaQuestion, setVivaQuestion] = useState('Explain the Fundamental Theorem of Calculus and give one concrete example.');
  const [vivaAnswer, setVivaAnswer] = useState('');
  const [vivaGrade, setVivaGrade] = useState<{ score: number; feedback: string; missingTerms?: string } | null>(null);
  const [vivaLoading, setVivaLoading] = useState(false);
  const [vivaListening, setVivaListening] = useState(false);
  const vivaRecogRef = useRef<{ stop: () => void } | null>(null);

  // Cornell Notes + Blur Cheat Sheet
  const [cSubj, setCSubj] = useState('IT');
  const [cTitle, setCTitle] = useState('');
  const [cCues, setCCues] = useState('');
  const [cNotes, setCNotes] = useState('');
  const [cSummary, setCSummary] = useState('');
  const [blurCheatMode, setBlurCheatMode] = useState(false);

  // Mistake Log
  const [errSubj, setErrSubj] = useState('Mathematics');
  const [errQ, setErrQ] = useState('');
  const [errMy, setErrMy] = useState('');
  const [errFix, setErrFix] = useState('');

  // Scientific Calculator
  const [calcExpr, setCalcExpr] = useState('Math.sqrt(144) + Math.pow(3, 4)');
  const [calcRes, setCalcRes] = useState('93');

  // IT Code Sandbox
  const [codeText, setCodeText] = useState(
    'function fib(n) {\n  if (n <= 1) return n;\n  return fib(n-1) + fib(n-2);\n}\nreturn "Fibonacci(10) = " + fib(10);'
  );
  const [codeOut, setCodeOut] = useState('');

  // Mind Map Canvas
  const mindCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mindNodes, setMindNodes] = useState<Array<{ id: string; label: string; x: number; y: number }>>([
    { id: 'n1', label: 'Semester 100%', x: 240, y: 130 },
    { id: 'n2', label: 'Math Daily Sets', x: 95, y: 60 },
    { id: 'n3', label: 'IT Systems', x: 380, y: 65 },
    { id: 'n4', label: 'Mistake Log', x: 110, y: 210 },
    { id: 'n5', label: 'Mock Viva', x: 375, y: 210 },
  ]);
  const [newNodeLabel, setNewNodeLabel] = useState('');

  // Voice Memo Recorder
  const [recording, setRecording] = useState(false);
  const [memoTitle, setMemoTitle] = useState('');
  const [memoTag, setMemoTag] = useState('Mathematics');
  const [recordingSec, setRecordingSec] = useState(0);
  const [voiceMemoError, setVoiceMemoError] = useState('');
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingSecRef = useRef(0);

  // Speech / Essay Timer & Full-Screen Deep Work Tunnel Vision
  const [timerSec, setTimerSec] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [tunnelModalOpen, setTunnelModalOpen] = useState(false);

  useEffect(() => {
    return () => {
      try {
        if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
          mediaRecRef.current.stop();
        }
      } catch {
        // ignore
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      vivaRecogRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    if (!recording) {
      setRecordingSec(0);
      recordingSecRef.current = 0;
      return;
    }
    const id = window.setInterval(() => {
      recordingSecRef.current += 1;
      setRecordingSec(recordingSecRef.current);
    }, 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => setTimerSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  // Draw Mind Map (with cross-browser rounded rectangle helper for older Safari/WebViews)
  useEffect(() => {
    if (tool !== 'mindmap') return;
    const c = mindCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#06080F';
    ctx.fillRect(0, 0, c.width, c.height);
    const root = mindNodes[0];
    if (!root) return;
    mindNodes.slice(1).forEach((n) => {
      ctx.beginPath();
      ctx.moveTo(root.x, root.y);
      ctx.lineTo(n.x, n.y);
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();
    });
    const traceRoundedBox = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, w, h, r);
        return;
      }
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    };
    mindNodes.forEach((n, idx) => {
      ctx.fillStyle = idx === 0 ? '#F5B041' : '#0F172A';
      ctx.strokeStyle = idx === 0 ? '#F5B041' : '#00F0FF';
      ctx.lineWidth = 1.5;
      traceRoundedBox(n.x - 62, n.y - 18, 124, 36, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = idx === 0 ? '#06080F' : '#FFFFFF';
      ctx.font = 'bold 11px Plus Jakarta Sans';
      ctx.textAlign = 'center';
      ctx.fillText(n.label.slice(0, 18), n.x, n.y + 4);
    });
  }, [mindNodes, tool]);

  if (!vault) return null;

  const dueCards = vault.flashcards;
  const activeCard = dueCards[cardIdx % Math.max(1, dueCards.length)];

  const rateFlashcard = (intervalDays: number) => {
    if (!activeCard) return;
    SoundFX.click();
    updateVault((prev) => ({
      ...prev,
      flashcards: prev.flashcards.map((c) =>
        c.id === activeCard.id
          ? { ...c, intervalDays, nextReviewAt: Date.now() + intervalDays * 86400000 }
          : c
      ),
      mirror: { ...prev.mirror, xp: prev.mirror.xp + 5 },
    }));
    setShowBack(false);
    setCardIdx((i) => i + 1);
  };

  const askSpruceVivaQuestion = async () => {
    SoundFX.click();
    setVivaLoading(true);
    setVivaGrade(null);
    const subj = vault.subjects.find((s) => s.name === vivaSubject);
    const prompt = `Generate one challenging oral viva exam question for ${vivaSubject} (context: ${subj?.notes || 'high school honors'}). Reply with ONLY the question.`;
    const q = await sendMessageToSpruce(prompt);
    setVivaQuestion(q);
    speakAsSpruce(q);
    setVivaLoading(false);
  };

  const toggleVivaVoiceAnswer = () => {
    if (vivaListening && vivaRecogRef.current) {
      vivaRecogRef.current.stop();
      setVivaListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        continuous: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      };
    };
    const RecCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!RecCtor) {
      setVivaAnswer((cur) => cur || 'Voice speech recognition unavailable in this browser — type your response below.');
      return;
    }
    try {
      const recog = new RecCtor();
      recog.lang = 'en-US';
      recog.interimResults = false;
      recog.continuous = true;
      recog.onresult = (event) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i++) {
          transcript += `${event.results[i][0]?.transcript || ''} `;
        }
        setVivaAnswer(transcript.trim());
      };
      recog.onend = () => setVivaListening(false);
      recog.onerror = () => setVivaListening(false);
      vivaRecogRef.current = recog;
      recog.start();
      setVivaListening(true);
    } catch {
      setVivaListening(false);
    }
  };

  const gradeVivaAnswer = async () => {
    if (!vivaAnswer.trim()) return;
    SoundFX.click();
    setVivaLoading(true);
    const prompt = `Grade this student oral viva answer from 0 to 100% for ${vivaSubject}.\nQuestion: ${vivaQuestion}\nStudent Answer: ${vivaAnswer}\nReply concisely starting with "Score: XX%" and include "Missing Key Terms: <comma-separated terms or None>" plus 2 sentences of feedback.`;
    const res = await sendMessageToSpruce(prompt);
    const m = res.match(/(\d{1,3})\s*%/);
    const score = m ? Math.min(100, Number(m[1])) : 78;
    const missingMatch = res.match(/Missing Key Terms:\s*([^\n]+)/i);
    const missingTerms = missingMatch ? missingMatch[1].trim() : undefined;
    setVivaGrade({ score, feedback: res, missingTerms });
    if (score < 75) {
      updateVault((prev) => ({
        ...prev,
        mistakes: [
          {
            id: `err_viva_${Date.now()}`,
            subject: vivaSubject,
            question: vivaQuestion,
            myMistake: `Viva Score ${score}%: ${vivaAnswer.slice(0, 140)}`,
            correctConcept: missingTerms ? `Review: ${missingTerms}` : res.slice(0, 180),
            date: new Date().toISOString().slice(0, 10),
          },
          ...prev.mistakes,
        ],
        flashcards: [
          {
            id: `fc_viva_${Date.now()}`,
            subject: vivaSubject,
            front: vivaQuestion,
            back: missingTerms ? `Key concepts: ${missingTerms}` : res.slice(0, 180),
            intervalDays: 1,
            nextReviewAt: Date.now(),
            ease: 2.5,
          },
          ...prev.flashcards,
        ],
      }));
    } else {
      updateVault((prev) => ({
        ...prev,
        mirror: { ...prev.mirror, xp: prev.mirror.xp + 15 },
      }));
    }
    speakAsSpruce(res);
    setVivaLoading(false);
  };

  const toggleVoiceRecording = async () => {
    setVoiceMemoError('');
    if (recording && mediaRecRef.current) {
      try {
        if (mediaRecRef.current.state !== 'inactive') {
          mediaRecRef.current.stop();
        }
      } catch {
        // ignore stop errors
      }
      setRecording(false);
      return;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceMemoError('Audio recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported?.('audio/webm') ? 'audio/webm' : '';
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const finalDuration = Math.max(1, recordingSecRef.current);
        const blob = new Blob(chunksRef.current, { type: mimeType || 'audio/mp4' });
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          if (!dataUrl) return;
          updateVault((prev) => ({
            ...prev,
            voiceMemos: [
              {
                id: `vm_${Date.now()}`,
                title: memoTitle.trim() || `Study Voice Note (${new Date().toLocaleTimeString()})`,
                subject: memoTag || cSubj,
                durationSec: finalDuration,
                dataUrl,
                createdAt: new Date().toISOString().slice(0, 10),
              },
              ...prev.voiceMemos,
            ],
          }));
          setMemoTitle('');
          SoundFX.chime();
        };
        reader.onerror = () => {
          setVoiceMemoError('Could not save recorded audio memo.');
        };
        reader.readAsDataURL(blob);
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      };
      mediaRecRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setRecording(false);
      setVoiceMemoError('Microphone permission denied or unavailable.');
    }
  };

  const tools = [
    { id: 'flashcards', label: 'Flashcards', icon: Layers },
    { id: 'viva', label: 'AI Mock Viva', icon: Volume2 },
    { id: 'cornell', label: 'Cornell Notes', icon: BookOpen },
    { id: 'mistakes', label: 'Mistake Log', icon: AlertTriangle },
    { id: 'calc', label: 'Sci Calculator', icon: Calculator },
    { id: 'sandbox', label: 'IT Sandbox', icon: Code2 },
    { id: 'mindmap', label: 'Mind-Map', icon: Network },
    { id: 'atlas', label: 'Ethiopia Atlas', icon: Globe2 },
    { id: 'voicememos', label: 'Voice Memos', icon: Mic },
    { id: 'speech', label: 'Speech Timer', icon: Timer },
    { id: 'tunnel', label: 'Deep Focus', icon: Focus },
  ] as const;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {tools.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => { SoundFX.click(); setTool(t.id); }}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                tool === t.id ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* FLASHCARDS */}
      {tool === 'flashcards' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="glass-panel rounded-2xl p-5 flex flex-col justify-between min-h-[260px]">
            {activeCard ? (
              <>
                <div className="flex justify-between text-xs text-slate-400">
                  <span>{activeCard.subject} · Interval: {activeCard.intervalDays}d</span>
                  <span>Card {(cardIdx % dueCards.length) + 1} / {dueCards.length}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBack((s) => !s)}
                  className="my-4 p-6 rounded-2xl bg-black/50 border border-white/15 text-center cursor-pointer hover:border-[#00F0FF]/50"
                >
                  <div className="text-[11px] uppercase tracking-wider text-[#00F0FF] mb-2">
                    {showBack ? 'Answer (Tap to flip)' : 'Question (Tap to reveal)'}
                  </div>
                  <div className="font-display text-lg font-bold text-white">
                    {showBack ? activeCard.back : activeCard.front}
                  </div>
                </button>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { label: 'Again 1d', days: 1, cls: 'bg-rose-500/20 text-rose-300' },
                    { label: 'Hard 3d', days: 3, cls: 'bg-amber-500/20 text-amber-300' },
                    { label: 'Good 7d', days: 7, cls: 'bg-[#00F0FF]/20 text-[#00F0FF]' },
                    { label: 'Easy 21d', days: 21, cls: 'bg-emerald-500/20 text-emerald-300' },
                  ].map((b) => (
                    <button
                      key={b.label}
                      type="button"
                      onClick={() => rateFlashcard(b.days)}
                      className={`min-h-[42px] rounded-xl text-xs font-bold cursor-pointer ${b.cls}`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-400">Add a flashcard to start spaced repetition.</p>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newFcFront.trim() || !newFcBack.trim()) return;
              updateVault((prev) => ({
                ...prev,
                flashcards: [
                  {
                    id: `fc_${Date.now()}`,
                    subject: newFcSubj,
                    front: newFcFront.trim(),
                    back: newFcBack.trim(),
                    intervalDays: 1,
                    nextReviewAt: Date.now(),
                    ease: 2.5,
                  },
                  ...prev.flashcards,
                ],
              }));
              setNewFcFront('');
              setNewFcBack('');
              SoundFX.chime();
            }}
            className="glass-panel rounded-2xl p-5 space-y-3"
          >
            <h4 className="font-display font-bold text-white text-sm">Create Flashcard</h4>
            <select
              value={newFcSubj}
              onChange={(e) => setNewFcSubj(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            >
              {vault.subjects.map((s) => (
                <option key={s.id} value={s.name}>{s.name}</option>
              ))}
            </select>
            <input
              type="text"
              value={newFcFront}
              onChange={(e) => setNewFcFront(e.target.value)}
              placeholder="Front (Question / Concept)"
              className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <input
              type="text"
              value={newFcBack}
              onChange={(e) => setNewFcBack(e.target.value)}
              placeholder="Back (Answer / Formula)"
              className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <button type="submit" className="min-h-[44px] w-full rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer">
              Add to Spaced Repetition Deck
            </button>
          </form>
        </div>
      )}

      {/* AI MOCK EXAMINER & ORAL VIVA */}
      {tool === 'viva' && (
        <div id="v8_oral_viva_simulator" className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              value={vivaSubject}
              onChange={(e) => setVivaSubject(e.target.value)}
              className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            >
              {vault.subjects.map((s) => (
                <option key={s.id} value={s.name}>{s.name}</option>
              ))}
            </select>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={toggleVivaVoiceAnswer}
                className={`min-h-[42px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  vivaListening
                    ? 'bg-rose-500 text-white'
                    : 'bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF]'
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                {vivaListening ? 'Stop Listening' : 'Speak Viva Answer'}
              </button>
              <button
                type="button"
                onClick={askSpruceVivaQuestion}
                disabled={vivaLoading}
                className="min-h-[42px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
              >
                {vivaLoading ? 'Preparing Question...' : 'Spruce: Ask Me a Viva Question'}
              </button>
            </div>
          </div>
          <div className="p-4 rounded-xl bg-black/50 border border-white/10 text-sm text-[#00F0FF] font-semibold">
            {vivaQuestion}
          </div>
          <textarea
            rows={3}
            value={vivaAnswer}
            onChange={(e) => setVivaAnswer(e.target.value)}
            placeholder="Speak via mic or type your oral viva answer clearly..."
            className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-sm text-white"
          />
          <button
            type="button"
            onClick={gradeVivaAnswer}
            disabled={vivaLoading}
            className="min-h-[44px] px-6 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
          >
            Submit Answer for 0–100% Grading
          </button>
          {vivaGrade && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-400/30 text-xs text-slate-100 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-bold text-emerald-400 text-base">Viva Grade: {vivaGrade.score}%</span>
                {vivaGrade.score < 75 && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-amber-500/20 text-[#F5B041] font-semibold">
                    Auto-saved to Mistakes &amp; Flashcards
                  </span>
                )}
              </div>
              {vivaGrade.missingTerms && (
                <div className="p-2.5 rounded-lg bg-black/40 border border-[#F5B041]/30 text-[#F5B041]">
                  <strong>Missing Key Terms:</strong> {vivaGrade.missingTerms}
                </div>
              )}
              <p>{vivaGrade.feedback}</p>
            </div>
          )}
        </div>
      )}

      {/* CORNELL NOTES + AUTO FLASHCARD + BLUR CHEAT-SHEET */}
      {tool === 'cornell' && (
        <div className="space-y-4">
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-display font-bold text-white text-sm">Cornell Note-Taking System (Auto-Creates Flashcard)</h4>
              <button
                type="button"
                onClick={() => setBlurCheatMode((b) => !b)}
                className="min-h-[38px] px-3 rounded-xl bg-white/10 text-xs font-semibold text-[#F5B041] flex items-center gap-1.5 cursor-pointer"
              >
                {blurCheatMode ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                {blurCheatMode ? 'Reveal Answers' : 'Blur-Answer Cheat-Sheet Mode'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={cSubj}
                onChange={(e) => setCSubj(e.target.value)}
                className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                {vault.subjects.map((s) => (
                  <option key={s.id} value={s.name}>{s.name}</option>
                ))}
              </select>
              <input
                type="text"
                value={cTitle}
                onChange={(e) => setCTitle(e.target.value)}
                placeholder="Topic Title"
                className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <textarea rows={4} value={cCues} onChange={(e) => setCCues(e.target.value)} placeholder="Cue Questions (Left Column)" className="p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
              <textarea rows={4} value={cNotes} onChange={(e) => setCNotes(e.target.value)} placeholder="Detailed Notes (Right Column)" className="md:col-span-2 p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            </div>
            <input type="text" value={cSummary} onChange={(e) => setCSummary(e.target.value)} placeholder="1-Sentence Bottom Summary" className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <button
              type="button"
              onClick={() => {
                if (!cTitle.trim() || !cNotes.trim()) return;
                SoundFX.chime();
                updateVault((prev) => ({
                  ...prev,
                  cornellNotes: [
                    { id: `cn_${Date.now()}`, subject: cSubj, title: cTitle.trim(), cues: cCues, notes: cNotes, summary: cSummary, updatedAt: new Date().toISOString().slice(0, 10) },
                    ...prev.cornellNotes,
                  ],
                  flashcards: [
                    {
                      id: `fc_auto_${Date.now()}`,
                      subject: cSubj,
                      front: cCues.trim() || cTitle.trim(),
                      back: cSummary.trim() || cNotes.slice(0, 140),
                      intervalDays: 1,
                      nextReviewAt: Date.now(),
                      ease: 2.5,
                    },
                    ...prev.flashcards,
                  ],
                }));
                setCTitle(''); setCCues(''); setCNotes(''); setCSummary('');
              }}
              className="min-h-[44px] px-5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
            >
              Save Cornell Note & Auto-Generate Flashcard
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {vault.cornellNotes.map((n) => (
              <div key={n.id} className="glass-panel rounded-2xl p-4 space-y-2">
                <div className="text-xs text-[#00F0FF] font-semibold">{n.subject} · {n.updatedAt}</div>
                <div className="font-display font-bold text-white">{n.title}</div>
                <div className="text-xs text-[#F5B041]">Cues: {n.cues}</div>
                <div className={`text-xs text-slate-300 transition ${blurCheatMode ? 'blur-sm hover:blur-none cursor-pointer' : ''}`}>
                  {n.notes}
                </div>
                <div className="text-[11px] text-emerald-300 border-t border-white/10 pt-2">Summary: {n.summary}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* EXAM MISTAKE LOG */}
      {tool === 'mistakes' && (
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <h4 className="font-display font-bold text-white text-sm">Exam Mistake & Error Log (Auto-Generates Flashcard)</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select value={errSubj} onChange={(e) => setErrSubj(e.target.value)} className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white">
              {vault.subjects.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
            </select>
            <input type="text" value={errQ} onChange={(e) => setErrQ(e.target.value)} placeholder="Question / Problem Missed" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <input type="text" value={errMy} onChange={(e) => setErrMy(e.target.value)} placeholder="Why I missed it" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <input type="text" value={errFix} onChange={(e) => setErrFix(e.target.value)} placeholder="Correct Concept / Rule" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
          </div>
          <button
            type="button"
            onClick={() => {
              if (!errQ.trim() || !errFix.trim()) return;
              SoundFX.chime();
              updateVault((prev) => ({
                ...prev,
                mistakes: [{ id: `err_${Date.now()}`, subject: errSubj, question: errQ, myMistake: errMy, correctConcept: errFix, date: new Date().toISOString().slice(0, 10) }, ...prev.mistakes],
                flashcards: [{ id: `fc_err_${Date.now()}`, subject: errSubj, front: errQ, back: errFix, intervalDays: 1, nextReviewAt: Date.now(), ease: 2.5 }, ...prev.flashcards],
              }));
              setErrQ(''); setErrMy(''); setErrFix('');
            }}
            className="min-h-[44px] px-5 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
          >
            Log Mistake & Create Flashcard
          </button>
          <div className="space-y-2">
            {vault.mistakes.map((m) => (
              <div key={m.id} className="p-3 rounded-xl bg-black/40 border border-white/10 text-xs space-y-1">
                <div className="text-[#00F0FF] font-semibold">{m.subject} · {m.date}</div>
                <div className="text-white font-semibold">{m.question}</div>
                <div className="text-rose-300">Mistake: {m.myMistake}</div>
                <div className="text-emerald-300">Fix: {m.correctConcept}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SCIENTIFIC CALCULATOR */}
      {tool === 'calc' && (
        <div className="glass-panel rounded-2xl p-5 max-w-lg space-y-3">
          <h4 className="font-display font-bold text-white text-sm">Scientific Expression Calculator</h4>
          <input
            type="text"
            value={calcExpr}
            onChange={(e) => setCalcExpr(e.target.value)}
            className="w-full min-h-[46px] px-4 rounded-xl bg-black/60 border border-white/15 font-mono text-sm text-[#00F0FF]"
          />
          <div className="flex flex-wrap gap-1.5">
            {['Math.sin(', 'Math.cos(', 'Math.tan(', 'Math.sqrt(', 'Math.log10(', 'Math.PI', '^2'].map((fn) => (
              <button
                key={fn}
                type="button"
                onClick={() => setCalcExpr((p) => p + (fn === '^2' ? '**2' : fn))}
                className="px-3 py-1.5 rounded-lg bg-white/10 text-xs font-mono text-white cursor-pointer"
              >
                {fn}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                try {
                  // Safe numeric math-only evaluation
                  if (/[^0-9+\-*/().,\sMathsincoqrtlgabpwEPI]/.test(calcExpr)) {
                    setCalcRes('Invalid characters');
                    return;
                  }
                  const val = Function(`"use strict"; return (${calcExpr});`)();
                  setCalcRes(String(val));
                  SoundFX.click();
                } catch {
                  setCalcRes('Syntax Error');
                }
              }}
              className="px-5 py-1.5 rounded-lg bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
            >
              Evaluate =
            </button>
          </div>
          <div className="p-3 rounded-xl bg-black/40 border border-white/10 font-mono text-lg font-bold text-[#F5B041]">
            = {calcRes}
          </div>
        </div>
      )}

      {/* IT CODE SANDBOX */}
      {tool === 'sandbox' && (
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex justify-between items-center">
            <h4 className="font-display font-bold text-white text-sm">JavaScript / Algorithms Sandbox</h4>
            <button
              type="button"
              onClick={() => {
                try {
                  const res = Function(`"use strict"; ${codeText}`)();
                  setCodeOut(String(res ?? 'Executed with no return value.'));
                  SoundFX.chime();
                } catch (err) {
                  setCodeOut(err instanceof Error ? err.message : 'Runtime error');
                }
              }}
              className="min-h-[40px] px-4 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" /> Run Code
            </button>
          </div>
          <textarea
            rows={6}
            value={codeText}
            onChange={(e) => setCodeText(e.target.value)}
            className="w-full p-3 rounded-xl bg-black/70 border border-white/15 font-mono text-xs text-[#00F0FF]"
          />
          <div className="p-3 rounded-xl bg-black/50 border border-white/10 font-mono text-xs text-emerald-300">
            Output: {codeOut || 'Click Run Code to execute'}
          </div>
        </div>
      )}

      {/* MIND MAP CANVAS */}
      {tool === 'mindmap' && (
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex gap-2">
            <input
              type="text"
              value={newNodeLabel}
              onChange={(e) => setNewNodeLabel(e.target.value)}
              placeholder="New concept branch node..."
              className="flex-1 min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <button
              type="button"
              onClick={() => {
                if (!newNodeLabel.trim()) return;
                setMindNodes((prev) => [
                  ...prev,
                  { id: `n_${Date.now()}`, label: newNodeLabel.trim(), x: 70 + Math.random() * 340, y: 40 + Math.random() * 190 },
                ]);
                setNewNodeLabel('');
              }}
              className="min-h-[42px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add Node
            </button>
          </div>
          <canvas ref={mindCanvasRef} width={480} height={260} className="w-full max-w-2xl rounded-xl border border-white/15 bg-[#06080F]" />
        </div>
      )}

      {/* ETHIOPIA & WORLD GEOGRAPHY / HISTORY ATLAS */}
      {tool === 'atlas' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {ETHIOPIA_ATLAS.map((loc) => (
            <div key={loc.region} className="glass-panel rounded-2xl p-4 space-y-1.5">
              <div className="font-display font-bold text-[#00F0FF] text-sm">{loc.region}</div>
              <div className="font-mono text-[11px] text-[#F5B041]">{loc.coords}</div>
              <p className="text-xs text-slate-300 leading-relaxed">{loc.facts}</p>
            </div>
          ))}
        </div>
      )}

      {/* VOICE MEMO RECORDER STUDIO */}
      {tool === 'voicememos' && (
        <div id="v8_voice_memo_studio" className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-display font-bold text-white text-sm">Offline Lecture &amp; Idea Voice Memo Studio</h4>
              <p className="text-xs text-slate-400">Encrypted directly inside your vault for offline playback &amp; review.</p>
            </div>
            {recording && (
              <span className="px-3 py-1 rounded-xl bg-rose-500/20 border border-rose-400/40 font-mono text-xs font-bold text-rose-300 tabular-nums">
                REC {String(Math.floor(recordingSec / 60)).padStart(2, '0')}:{String(recordingSec % 60).padStart(2, '0')}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              value={memoTag}
              onChange={(e) => setMemoTag(e.target.value)}
              className="min-h-[44px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            >
              {vault.subjects.map((s) => (
                <option key={s.id} value={s.name}>{s.name}</option>
              ))}
              <option value="Quick Idea">Quick Idea</option>
              <option value="Personal Reflection">Personal Reflection</option>
            </select>
            <input
              type="text"
              value={memoTitle}
              onChange={(e) => setMemoTitle(e.target.value)}
              placeholder="Lecture / idea label..."
              className="flex-1 min-w-[180px] min-h-[44px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <button
              type="button"
              onClick={toggleVoiceRecording}
              className={`min-h-[44px] px-5 rounded-xl font-bold text-xs flex items-center gap-2 cursor-pointer ${
                recording ? 'bg-rose-500 text-white' : 'bg-[#00F0FF] text-slate-950'
              }`}
            >
              {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              {recording ? 'Stop & Save Memo' : 'Record Voice Memo'}
            </button>
          </div>
          {voiceMemoError && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-200">
              {voiceMemoError}
            </div>
          )}
          <div className="space-y-2">
            {vault.voiceMemos.map((vm) => (
              <div key={vm.id} className="p-3 rounded-xl bg-black/40 border border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white truncate">{vm.title}</div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    {vm.subject} · {Math.floor(vm.durationSec / 60)}m {vm.durationSec % 60}s · {vm.createdAt}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <audio controls src={vm.dataUrl} className="h-8" />
                  <button
                    type="button"
                    aria-label="Delete voice memo"
                    onClick={() =>
                      updateVault((prev) => ({
                        ...prev,
                        voiceMemos: prev.voiceMemos.filter((x) => x.id !== vm.id),
                      }))
                    }
                    className="p-2 rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SPEECH TIMER & DEEP WORK TUNNEL VISION */}
      {(tool === 'speech' || tool === 'tunnel') && (
        <div className="glass-panel rounded-2xl p-8 text-center space-y-4">
          <h4 className="font-display text-lg font-bold text-white">
            {tool === 'tunnel' ? 'Deep Work Tunnel Vision Timer' : 'Essay & Speech Rehearsal Timer'}
          </h4>
          <div className="font-mono text-5xl font-extrabold text-[#00F0FF] tabular-nums">
            {String(Math.floor(timerSec / 60)).padStart(2, '0')}:{String(timerSec % 60).padStart(2, '0')}
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {[5, 15, 25, 45].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => { setTimerRunning(false); setTimerSec(m * 60); }}
                className="min-h-[40px] px-3.5 rounded-xl bg-white/5 text-xs font-mono text-slate-300 cursor-pointer"
              >
                {m}m
              </button>
            ))}
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className="min-h-[40px] px-6 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
            >
              {timerRunning ? 'Pause' : 'Start Focus'}
            </button>
            {tool === 'tunnel' && (
              <button
                type="button"
                onClick={() => {
                  SoundFX.click();
                  setTunnelModalOpen(true);
                }}
                className="min-h-[40px] px-5 rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#10B981] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Focus className="w-4 h-4" /> Launch Full-Screen Tunnel Vision (+30 XP)
              </button>
            )}
          </div>
        </div>
      )}

      <DeepWorkTunnelModal open={tunnelModalOpen} onClose={() => setTunnelModalOpen(false)} />
    </div>
  );
};
