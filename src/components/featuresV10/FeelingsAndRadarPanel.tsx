import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Heart,
  HeartPulse,
  Mic,
  MicOff,
  Play,
  Plus,
  Printer,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useVault } from '../../context/VaultContext';
import { useAI } from '../../context/AIContext';
import { createDefaultFeaturesV10 } from '../../data/seedData';
import { EmotionKindV10, FeelingEntryV10 } from '../../types/vault';
import {
  deleteEncryptedMediaBlob,
  loadEncryptedMediaBlob,
  saveEncryptedMediaFile,
} from '../../utils/encryptedMediaDB';
import { SoundFX } from '../../utils/soundfx';
import { sanitizePlainText } from '../../utils/sanitize';

const EMOTIONS: Array<{ id: EmotionKindV10; color: string; wisdom: string }> = [
  { id: 'Joy', color: 'text-emerald-300 border-emerald-400/40 bg-emerald-500/15', wisdom: '"If you are grateful, I will surely increase you [in favor]." (Quran 14:7)' },
  { id: 'Gratitude', color: 'text-[#00F0FF] border-[#00F0FF]/40 bg-[#00F0FF]/15', wisdom: 'Alhamdulillah — counting daily blessings rewires the heart toward clarity.' },
  { id: 'Peace', color: 'text-cyan-300 border-cyan-400/40 bg-cyan-500/15', wisdom: '"Verily, in the remembrance of Allah do hearts find rest." (Quran 13:28)' },
  { id: 'Pride', color: 'text-[#F5B041] border-[#F5B041]/40 bg-[#F5B041]/15', wisdom: 'Honor your hard work with humility and keep raising your bar quietly.' },
  { id: 'Stress', color: 'text-amber-300 border-amber-400/40 bg-amber-500/15', wisdom: '"Allah does not burden a soul beyond that it can bear." (Quran 2:286)' },
  { id: 'Heartbreak', color: 'text-rose-300 border-rose-400/40 bg-rose-500/15', wisdom: '"Indeed, with hardship comes ease." (Quran 94:6) — give pain room to speak, then release.' },
  { id: 'Loneliness', color: 'text-indigo-300 border-indigo-400/40 bg-indigo-500/15', wisdom: 'Solitude is where character is forged; reach out to someone you trust today.' },
  { id: 'Fear', color: 'text-orange-300 border-orange-400/40 bg-orange-500/15', wisdom: 'Break the fear into the next 15-minute physical action and make dua.' },
];

export const FeelingsAndRadarPanel: React.FC = () => {
  const { vault, updateVault, metrics, encryptMediaBytes, decryptMediaBytes, incrementUpload, decrementUpload } = useVault();
  const { sendMessageToSpruce, sending } = useAI();

  const f10 = vault?.featuresV10 || createDefaultFeaturesV10();
  const feelings = f10.feelingsStore || [];
  const legacy = f10.digitalLegacy;

  // Feelings Form State
  const [emotion, setEmotion] = useState<EmotionKindV10>('Peace');
  const [intensity, setIntensity] = useState(6);
  const [trigger, setTrigger] = useState('');
  const [reflection, setReflection] = useState('');
  const [healedBy, setHealedBy] = useState('');

  // Encrypted Voice Recording State
  const [recording, setRecording] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [playingVoiceUrls, setPlayingVoiceUrls] = useState<Record<string, string>>({});
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);

  // Radar Narrative State
  const [radarLoading, setRadarLoading] = useState(false);

  useEffect(() => {
    return () => {
      Object.values(playingVoiceUrls).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [playingVoiceUrls]);

  // Empirical Personal Life Pattern & Blind-Spot Radar Analytics
  const radarInsights = useMemo(() => {
    if (!vault) return [];
    const insights: Array<{ title: string; detail: string; tone: 'cyan' | 'gold' | 'emerald' }> = [];

    const salahEntries = Object.entries(vault.ibada.logs || {});
    const highSalahDates = new Set(
      salahEntries
        .filter(([, log]) => [log.fajr.fard, log.dhuhr.fard, log.asr.fard, log.maghrib.fard, log.isha.fard].filter(Boolean).length >= 4)
        .map(([d]) => d)
    );
    const highSalahFeelings = feelings.filter((f) => highSalahDates.has(f.createdAt.slice(0, 10)));
    const otherFeelings = feelings.filter((f) => !highSalahDates.has(f.createdAt.slice(0, 10)));

    if (highSalahFeelings.length > 0 && otherFeelings.length > 0) {
      const avgCalmHigh =
        highSalahFeelings.filter((f) => f.emotion === 'Peace' || f.emotion === 'Gratitude' || f.emotion === 'Joy').length /
        highSalahFeelings.length;
      const avgCalmLow =
        otherFeelings.filter((f) => f.emotion === 'Peace' || f.emotion === 'Gratitude' || f.emotion === 'Joy').length /
        otherFeelings.length;
      insights.push({
        title: 'Salah Consistency ↔ Emotional Peace Correlation',
        detail: `On days with 4–5/5 Fard Salah, ${Math.round(avgCalmHigh * 100)}% of logged moods are Peace/Gratitude/Joy vs ${Math.round(avgCalmLow * 100)}% on lower-consistency days.`,
        tone: 'emerald',
      });
    } else {
      insights.push({
        title: 'Salah & Academic Baseline',
        detail: `Current 7-day Salah consistency is ${metrics.salahConsistencyPct}% alongside a ${metrics.semesterAvgPct}% semester average.`,
        tone: 'cyan',
      });
    }

    // Trigger & Healer frequency
    const stressEntries = feelings.filter((f) => f.emotion === 'Stress' || f.emotion === 'Heartbreak' || f.emotion === 'Fear' || f.emotion === 'Loneliness');
    const healers = feelings.map((f) => f.healedBy.trim()).filter(Boolean);
    if (stressEntries.length > 0) {
      insights.push({
        title: 'Stress & Heavy-Mood Pattern',
        detail: `${stressEntries.length} intense/heavy emotion log(s) recorded (avg intensity ${(
          stressEntries.reduce((s, x) => s + x.intensity, 0) / stressEntries.length
        ).toFixed(1)}/10). ${healers.length > 0 ? `Top self-healer noted: "${healers[0]}".` : 'Log "What Helped Me Heal" to surface recovery habits.'}`,
        tone: 'gold',
      });
    }

    // What They Say vs Promises/Trust
    const wtsCount = (vault.whatTheySay || []).length;
    const keptCount = (vault.whatTheySay || []).filter(
      (w) => w.impactTag === 'Inspiring Wisdom' || w.impactTag === 'Constructive Advice' || w.impactTag === 'Promise to Remember'
    ).length;
    const brokenCount = (vault.whatTheySay || []).filter(
      (w) => w.impactTag === 'Warning / Red Flag' || w.impactTag === 'Hurtful / Lesson Learned'
    ).length;
    if (wtsCount > 0) {
      insights.push({
        title: 'Social Trust & "What They Say" Radar',
        detail: `Tracked ${wtsCount} logged statements: ${keptCount} uplifting/kept promises vs ${brokenCount} warning/broken-promise flags.`,
        tone: brokenCount > keptCount ? 'gold' : 'cyan',
      });
    }

    // Weakest Subject Blind Spot
    const graded = vault.subjects.filter((s) => s.possiblePointsSoFar > 0).map((s) => ({
      name: s.name,
      pct: Math.round((s.earnedPoints / s.possiblePointsSoFar) * 1000) / 10,
    }));
    if (graded.length > 0) {
      graded.sort((a, b) => a.pct - b.pct);
      insights.push({
        title: 'Academic Blind-Spot Focus',
        detail: `Lowest current score is ${graded[0].name} (${graded[0].pct}%) while strongest is ${graded[graded.length - 1].name} (${graded[graded.length - 1].pct}%).`,
        tone: 'cyan',
      });
    }

    return insights;
  }, [feelings, metrics.salahConsistencyPct, metrics.semesterAvgPct, vault]);

  if (!vault) return null;

  const toggleVoiceRecord = async () => {
    SoundFX.click();
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const b = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        setRecordedBlob(b);
        stream.getTracks().forEach((t) => t.stop());
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      alert('Microphone permission denied or unavailable.');
    }
  };

  const saveFeeling = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reflection.trim() && !trigger.trim() && !recordedBlob) return;
    SoundFX.chime();
    incrementUpload();
    try {
      let voiceBlobId: string | undefined;
      let voiceMimeType: string | undefined;
      if (recordedBlob) {
        const saved = await saveEncryptedMediaFile({
          file: recordedBlob,
          fileName: `feeling_voice_${Date.now()}.webm`,
          encryptMediaBytes,
          idPrefix: 'feeling_voice',
        });
        voiceBlobId = saved.blobId;
        voiceMimeType = saved.mimeType;
      }

      const entry: FeelingEntryV10 = {
        id: `feel_${Date.now()}`,
        emotion,
        intensity,
        trigger: sanitizePlainText(trigger, 200),
        reflection: sanitizePlainText(reflection, 1200),
        healedBy: sanitizePlainText(healedBy, 200),
        voiceBlobId,
        voiceMimeType,
        createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      };

      updateVault((prev) => {
        const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
        return {
          ...prev,
          featuresV10: {
            ...prev10,
            feelingsStore: [entry, ...prev10.feelingsStore],
          },
        };
      });

      setTrigger('');
      setReflection('');
      setHealedBy('');
      setRecordedBlob(null);
    } finally {
      decrementUpload();
    }
  };

  const decryptAndPlayVoice = async (entry: FeelingEntryV10) => {
    if (!entry.voiceBlobId) return;
    SoundFX.click();
    const dec = await loadEncryptedMediaBlob(entry.voiceBlobId, decryptMediaBytes).catch(() => null);
    if (!dec) return;
    const url = URL.createObjectURL(dec.blob);
    setPlayingVoiceUrls((prev) => {
      if (prev[entry.id]) URL.revokeObjectURL(prev[entry.id]);
      return { ...prev, [entry.id]: url };
    });
  };

  const runSpruceRadarScan = async () => {
    SoundFX.click();
    setRadarLoading(true);
    try {
      const prompt = `Analyze Harun's cross-vault metrics concisely (4 bullet points):
- Salah 7-day consistency: ${metrics.salahConsistencyPct}%
- Semester average: ${metrics.semesterAvgPct}%
- Self-Trust %: ${metrics.selfTrustPct}%
- Feelings logged: ${feelings.slice(0, 6).map((f) => `${f.emotion}(${f.intensity}/10: ${f.trigger || f.reflection.slice(0, 40)})`).join('; ') || 'None yet'}
- Empirical correlations: ${radarInsights.map((i) => `${i.title}: ${i.detail}`).join(' | ')}
Highlight 1 blind spot and 1 specific action for today.`;
      const reply = await sendMessageToSpruce(prompt);
      updateVault((prev) => {
        const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
        return {
          ...prev,
          featuresV10: {
            ...prev10,
            lifePatternRadar: {
              lastScanAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
              lastSummary: reply || radarInsights.map((i) => `${i.title}: ${i.detail}`).join('\n'),
            },
          },
        };
      });
      SoundFX.chime();
    } finally {
      setRadarLoading(false);
    }
  };

  const activeEmotionMeta = EMOTIONS.find((x) => x.id === emotion) || EMOTIONS[0];
  const daysSinceHeartbeat = Math.max(
    0,
    Math.floor((Date.now() - new Date(legacy.lastHeartbeatAt || Date.now()).getTime()) / 86400000)
  );
  const daysRemaining = Math.max(0, legacy.inactivityDays - daysSinceHeartbeat);

  return (
    <div className="space-y-6">
      {/* 1. MY FEELINGS STORE */}
      <section className="glass-panel rounded-2xl p-5 border border-[#00F0FF]/30 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
              <Heart className="w-5 h-5 text-rose-400" /> My Feelings Store &amp; Emotional Sanctuary
            </h3>
            <p className="text-xs text-slate-400">
              Log pure feelings, intensity, triggers, what heals your heart, and AES-256-GCM encrypted voice reflections.
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-white/5 border border-white/10 text-[11px] font-mono text-[#00F0FF]">
            {feelings.length} Entries
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {EMOTIONS.map((em) => (
            <button
              key={em.id}
              type="button"
              onClick={() => { SoundFX.click(); setEmotion(em.id); }}
              className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold cursor-pointer transition ${
                emotion === em.id ? em.color : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              {em.id}
            </button>
          ))}
        </div>

        <div className="p-3 rounded-xl bg-black/45 border border-white/10 text-xs text-slate-200 italic">
          {activeEmotionMeta.wisdom}
        </div>

        <form onSubmit={saveFeeling} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <div className="flex justify-between text-xs text-slate-300 mb-1">
                <span>Emotional Intensity</span>
                <span className="font-mono font-bold text-[#00F0FF]">{intensity} / 10</span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={intensity}
                onChange={(e) => setIntensity(Number(e.target.value))}
                className="w-full accent-[#00F0FF]"
              />
            </div>
            <input
              type="text"
              value={trigger}
              onChange={(e) => setTrigger(e.target.value)}
              placeholder="What Triggered This Feeling?"
              className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
          </div>

          <textarea
            rows={3}
            value={reflection}
            onChange={(e) => setReflection(e.target.value)}
            placeholder="Express honestly what is in your heart right now..."
            className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
          />

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={healedBy}
              onChange={(e) => setHealedBy(e.target.value)}
              placeholder="What Helped Me Heal (e.g. Quran, speaking to Mother, walk)..."
              className="flex-1 min-w-[200px] min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <button
              type="button"
              onClick={toggleVoiceRecord}
              className={`min-h-[42px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                recording ? 'bg-rose-500 text-white animate-pulse' : 'bg-white/10 text-[#00F0FF]'
              }`}
            >
              {recording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              {recording ? 'Stop Recording' : recordedBlob ? 'Voice Recorded ✓' : 'Encrypt Voice Note'}
            </button>
            <button
              type="submit"
              className="min-h-[42px] px-5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Save Feeling
            </button>
          </div>
        </form>

        {feelings.length > 0 && (
          <div className="space-y-2.5 max-h-80 overflow-y-auto pt-2">
            {feelings.map((f) => {
              const meta = EMOTIONS.find((x) => x.id === f.emotion);
              return (
                <div key={f.id} className="p-3.5 rounded-2xl bg-black/45 border border-white/10 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${meta?.color || ''}`}>
                        {f.emotion} · {f.intensity}/10
                      </span>
                      {f.trigger && <span className="text-xs text-[#F5B041]">Trigger: {f.trigger}</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-slate-500">{f.createdAt}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          if (f.voiceBlobId) await deleteEncryptedMediaBlob(f.voiceBlobId);
                          updateVault((prev) => {
                            const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
                            return {
                              ...prev,
                              featuresV10: {
                                ...prev10,
                                feelingsStore: prev10.feelingsStore.filter((x) => x.id !== f.id),
                              },
                            };
                          });
                        }}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {f.reflection && <p className="text-xs text-slate-200 whitespace-pre-wrap">{f.reflection}</p>}
                  {f.healedBy && <div className="text-[11px] text-emerald-300">Healed By: {f.healedBy}</div>}
                  {f.voiceBlobId && (
                    <div className="pt-1">
                      {playingVoiceUrls[f.id] ? (
                        <audio src={playingVoiceUrls[f.id]} controls className="w-full h-9" />
                      ) : (
                        <button
                          type="button"
                          onClick={() => decryptAndPlayVoice(f)}
                          className="px-3 py-1 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3 h-3" /> Decrypt &amp; Play Voice Note
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. AI PERSONAL LIFE PATTERN & BLIND-SPOT RADAR */}
      <section className="glass-panel rounded-2xl p-5 border border-[#F5B041]/30 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
              <Activity className="w-5 h-5 text-[#F5B041]" /> AI Personal Life Pattern &amp; Blind-Spot Radar
            </h3>
            <p className="text-xs text-slate-400">
              Finds real correlations across Salah logs, Semester Scores, Feelings Store, and What They Say.
            </p>
          </div>
          <button
            type="button"
            disabled={radarLoading || sending}
            onClick={runSpruceRadarScan}
            className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#F5B041] to-[#D97706] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Sparkles className="w-4 h-4" /> {radarLoading ? 'Scanning Vault...' : 'Ask Spruce Deep Blind-Spot Scan'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {radarInsights.map((ins) => (
            <div key={ins.title} className="p-3.5 rounded-2xl bg-black/45 border border-white/10 space-y-1">
              <div className={`text-xs font-bold ${ins.tone === 'emerald' ? 'text-emerald-300' : ins.tone === 'gold' ? 'text-[#F5B041]' : 'text-[#00F0FF]'}`}>
                {ins.title}
              </div>
              <p className="text-xs text-slate-200 leading-relaxed">{ins.detail}</p>
            </div>
          ))}
        </div>

        {f10.lifePatternRadar?.lastSummary && (
          <div className="p-4 rounded-2xl bg-[#00F0FF]/10 border border-[#00F0FF]/35 space-y-1">
            <div className="text-[11px] font-mono text-[#00F0FF]">
              Spruce Synthesis ({f10.lifePatternRadar.lastScanAt || 'Latest'})
            </div>
            <p className="text-xs text-slate-100 whitespace-pre-wrap leading-relaxed">
              {f10.lifePatternRadar.lastSummary}
            </p>
          </div>
        )}
      </section>

      {/* 3. DIGITAL LEGACY & EMERGENCY VAULT HANDOVER PROTOCOL */}
      <section className="glass-panel rounded-2xl p-5 border border-emerald-400/30 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
              <HeartPulse className="w-5 h-5 text-emerald-400" /> Digital Legacy &amp; Emergency Vault Handover
            </h3>
            <p className="text-xs text-slate-400">
              Inactivity Dead-Man&apos;s Switch &amp; Family Emergency Card. Private diaries &amp; Secret Store remain permanently excluded.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                SoundFX.chime();
                updateVault((prev) => {
                  const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
                  return {
                    ...prev,
                    featuresV10: {
                      ...prev10,
                      digitalLegacy: { ...prev10.digitalLegacy, lastHeartbeatAt: new Date().toISOString() },
                    },
                  };
                });
              }}
              className="min-h-[40px] px-3.5 rounded-xl bg-emerald-500/20 border border-emerald-400/45 text-emerald-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" /> Check In Heartbeat ({daysRemaining}d left)
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[40px] px-3.5 rounded-xl bg-white/10 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer no-print"
            >
              <Printer className="w-4 h-4 text-[#F5B041]" /> Print Emergency Card
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            value={legacy.recipientName}
            onChange={(e) =>
              updateVault((prev) => {
                const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
                return { ...prev, featuresV10: { ...prev10, digitalLegacy: { ...prev10.digitalLegacy, recipientName: e.target.value } } };
              })
            }
            placeholder="Trusted Recipient Name"
            className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
          />
          <input
            type="text"
            value={legacy.recipientRelation}
            onChange={(e) =>
              updateVault((prev) => {
                const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
                return { ...prev, featuresV10: { ...prev10, digitalLegacy: { ...prev10.digitalLegacy, recipientRelation: e.target.value } } };
              })
            }
            placeholder="Relation (Mother, Sibling, etc.)"
            className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
          />
          <input
            type="text"
            value={legacy.recipientContact}
            onChange={(e) =>
              updateVault((prev) => {
                const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
                return { ...prev, featuresV10: { ...prev10, digitalLegacy: { ...prev10.digitalLegacy, recipientContact: e.target.value } } };
              })
            }
            placeholder="Phone / Email Contact"
            className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
          />
          <select
            value={legacy.inactivityDays}
            onChange={(e) =>
              updateVault((prev) => {
                const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
                return {
                  ...prev,
                  featuresV10: { ...prev10, digitalLegacy: { ...prev10.digitalLegacy, inactivityDays: Number(e.target.value) as 30 | 60 | 90 } },
                };
              })
            }
            className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
          >
            <option value={30}>Dead-Man&apos;s Switch: 30 Days</option>
            <option value={60}>Dead-Man&apos;s Switch: 60 Days</option>
            <option value={90}>Dead-Man&apos;s Switch: 90 Days</option>
          </select>
        </div>

        <div className="flex flex-wrap gap-4 text-xs text-slate-200">
          {[
            { key: 'allowIceContacts', label: 'Include ICE Medical Profile' },
            { key: 'allowVitalDocs', label: 'Include Vital Documents (Fayda Reference)' },
            { key: 'allowSelectedPasswords', label: 'Include Selected Family Passwords' },
          ].map((chk) => (
            <label key={chk.key} className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(legacy[chk.key as keyof typeof legacy])}
                onChange={(e) =>
                  updateVault((prev) => {
                    const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
                    return {
                      ...prev,
                      featuresV10: {
                        ...prev10,
                        digitalLegacy: { ...prev10.digitalLegacy, [chk.key]: e.target.checked },
                      },
                    };
                  })
                }
                className="w-4 h-4 accent-[#00F0FF]"
              />
              <span>{chk.label}</span>
            </label>
          ))}
          <span className="text-[11px] text-rose-300 font-semibold">
            🔒 Diaries, Shame Vault &amp; Secret Store are NEVER exported
          </span>
        </div>

        <textarea
          rows={2}
          value={legacy.emergencyMessage}
          onChange={(e) =>
            updateVault((prev) => {
              const prev10 = prev.featuresV10 || createDefaultFeaturesV10();
              return { ...prev, featuresV10: { ...prev10, digitalLegacy: { ...prev10.digitalLegacy, emergencyMessage: e.target.value } } };
            })
          }
          className="w-full p-3 rounded-xl bg-black/45 border border-white/10 text-xs text-slate-200"
        />
      </section>
    </div>
  );
};
