import React, { useEffect, useRef, useState } from 'react';
import { Award, CheckCircle2, Focus, Pause, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { SoundFX } from '../utils/soundfx';

interface DeepWorkTunnelModalProps {
  open: boolean;
  onClose: () => void;
  initialTaskTitle?: string;
}

export const DeepWorkTunnelModal: React.FC<DeepWorkTunnelModalProps> = ({
  open,
  onClose,
  initialTaskTitle,
}) => {
  const { vault, updateVault } = useVault();
  const [selectedTaskTitle, setSelectedTaskTitle] = useState(initialTaskTitle || '');
  const [durationMin, setDurationMin] = useState(25);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [ambientOn, setAmbientOn] = useState(false);
  const [completedSession, setCompletedSession] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const noiseSrcRef = useRef<AudioBufferSourceNode | null>(null);

  const stopAmbientAudio = () => {
    try {
      noiseSrcRef.current?.stop();
    } catch {
      // ignore already stopped
    }
    noiseSrcRef.current = null;
    try {
      audioCtxRef.current?.close();
    } catch {
      // ignore
    }
    audioCtxRef.current = null;
    setAmbientOn(false);
  };

  const toggleAmbientAudio = () => {
    if (ambientOn) {
      stopAmbientAudio();
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = buffer.getChannelData(0);
      // Soft pink/brown noise for gentle focus rain soundscape
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = output[i];
        output[i] *= 0.85;
      }
      const whiteNoise = ctx.createBufferSource();
      whiteNoise.buffer = buffer;
      whiteNoise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 520;

      const gain = ctx.createGain();
      gain.gain.value = 0.22;

      whiteNoise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      whiteNoise.start(0);

      audioCtxRef.current = ctx;
      noiseSrcRef.current = whiteNoise;
      setAmbientOn(true);
    } catch {
      setAmbientOn(false);
    }
  };

  useEffect(() => {
    if (!open) {
      stopAmbientAudio();
      setRunning(false);
      setCompletedSession(false);
    } else if (!selectedTaskTitle && vault?.tasks?.length) {
      const pending = vault.tasks.find((t) => !t.completed);
      setSelectedTaskTitle(initialTaskTitle || pending?.title || '90-Minute Deep Study Sprint');
    }
  }, [initialTaskTitle, open, selectedTaskTitle, vault]);

  useEffect(() => {
    if (!running || !open) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          setCompletedSession(true);
          SoundFX.chime();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, running]);

  useEffect(() => {
    return () => stopAmbientAudio();
  }, []);

  if (!open || !vault) return null;

  const totalSec = durationMin * 60;
  const pct = totalSec > 0 ? Math.max(0, Math.min(100, ((totalSec - secondsLeft) / totalSec) * 100)) : 0;
  const radius = 92;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (pct / 100) * circumference;

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  const handleFinishAndClaimXp = () => {
    const today = new Date().toISOString().slice(0, 10);
    SoundFX.chime();
    updateVault((prev) => ({
      ...prev,
      mirror: {
        ...prev.mirror,
        xp: prev.mirror.xp + 30,
        heatmapDates: {
          ...prev.mirror.heatmapDates,
          [today]: (prev.mirror.heatmapDates[today] || 0) + 1,
        },
      },
      featuresV7: prev.featuresV7
        ? {
            ...prev.featuresV7,
            distractionLogs: [
              {
                id: `dl_tunnel_${Date.now()}`,
                date: today,
                deepStudyMin: durationMin,
                distractionMin: 0,
                note: `Deep Work Tunnel: ${selectedTaskTitle || 'Focused Block'}`,
              },
              ...prev.featuresV7.distractionLogs,
            ],
          }
        : prev.featuresV7,
    }));
    stopAmbientAudio();
    onClose();
  };

  const pendingTasks = vault.tasks.filter((t) => !t.completed);

  return (
    <div
      id="v8_deep_work_tunnel"
      role="dialog"
      aria-modal="true"
      aria-label="Deep Work Tunnel Vision Cockpit"
      className="fixed inset-0 z-[120] bg-[#06080F] flex flex-col items-center justify-center p-6 text-white overflow-y-auto"
    >
      <div className="w-full max-w-xl flex items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#00F0FF]">
          <Focus className="w-4 h-4" /> Deep Work Tunnel Vision
        </div>
        <button
          type="button"
          id="v8_exit_tunnel_btn"
          onClick={() => {
            stopAmbientAudio();
            onClose();
          }}
          className="min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
        >
          <X className="w-4 h-4" /> Exit Tunnel Vision
        </button>
      </div>

      <div className="w-full max-w-xl glass-panel rounded-3xl p-6 sm:p-8 border border-[#00F0FF]/25 flex flex-col items-center text-center space-y-6">
        {/* Task Focus Header */}
        <div className="w-full space-y-2">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Single Active Objective</div>
          {pendingTasks.length > 0 && (
            <select
              value={selectedTaskTitle}
              onChange={(e) => setSelectedTaskTitle(e.target.value)}
              disabled={running}
              className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-slate-200 text-center"
            >
              {pendingTasks.map((t) => (
                <option key={t.id} value={t.title}>
                  {t.title}
                </option>
              ))}
              <option value="Custom Uninterrupted Focus Session">Custom Uninterrupted Focus Session</option>
            </select>
          )}
          <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white pt-1">
            {selectedTaskTitle || 'Uninterrupted Study & Craft Block'}
          </h2>
        </div>

        {/* SVG Animated Countdown Ring */}
        <div className="relative w-56 h-56 flex items-center justify-center">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 220 220">
            <circle
              cx="110"
              cy="110"
              r={radius}
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="12"
              fill="none"
            />
            <circle
              cx="110"
              cy="110"
              r={radius}
              stroke="#00F0FF"
              strokeWidth="12"
              strokeLinecap="round"
              fill="none"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-all duration-500"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <div className="font-mono text-4xl sm:text-5xl font-extrabold tabular-nums text-white">
              {mm}:{ss}
            </div>
            <div className="text-[11px] text-[#F5B041] font-semibold mt-1">
              {running ? 'Tunnel Locked' : completedSession ? 'Block Completed' : 'Ready'}
            </div>
          </div>
        </div>

        {/* Duration Presets */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {[15, 25, 45, 60, 90].map((m) => (
            <button
              key={m}
              type="button"
              disabled={running}
              onClick={() => {
                setDurationMin(m);
                setSecondsLeft(m * 60);
                setCompletedSession(false);
              }}
              className={`min-h-[38px] px-3.5 rounded-xl font-mono text-xs font-bold cursor-pointer transition disabled:opacity-50 ${
                durationMin === m
                  ? 'bg-[#00F0FF] text-slate-950'
                  : 'bg-white/8 text-slate-300 hover:bg-white/15'
              }`}
            >
              {m}m
            </button>
          ))}
        </div>

        {/* Primary Transport + Focus Rain Sound */}
        <div className="flex flex-wrap items-center justify-center gap-3 w-full">
          <button
            type="button"
            onClick={() => {
              SoundFX.click();
              setRunning((r) => !r);
            }}
            className="min-h-[48px] px-6 rounded-2xl bg-[#00F0FF] text-slate-950 font-extrabold text-sm flex items-center gap-2 cursor-pointer"
          >
            {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {running ? 'Pause Focus' : 'Start Focus Block'}
          </button>

          <button
            type="button"
            onClick={() => {
              setRunning(false);
              setSecondsLeft(durationMin * 60);
              setCompletedSession(false);
            }}
            className="min-h-[48px] px-4 rounded-2xl bg-white/8 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" /> Reset
          </button>

          <button
            type="button"
            onClick={toggleAmbientAudio}
            className={`min-h-[48px] px-4 rounded-2xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
              ambientOn
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                : 'bg-white/8 border-white/15 text-slate-300'
            }`}
          >
            {ambientOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            {ambientOn ? 'Focus Rain On' : 'Focus Rain Off'}
          </button>
        </div>

        {/* Claim +30 XP Complete Button */}
        <button
          type="button"
          onClick={handleFinishAndClaimXp}
          className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-[#10B981] to-[#F5B041] text-slate-950 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
        >
          {completedSession ? <Award className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          Complete Focus Session &amp; Claim +30 XP
        </button>
      </div>
    </div>
  );
};
