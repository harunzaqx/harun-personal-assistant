import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useVault } from './VaultContext';
import { AIVibeMode } from '../types/vault';
import { SoundFX } from '../utils/soundfx';
import { getNextPrayerCountdown } from '../utils/ethiopianDate';
import { requestAudioFocus, subscribeAudioFocus } from '../utils/audioCoordinator';
import { fetchWithTimeout, isJsonResponse } from '../utils/safeWeb';

export type SpruceNeuralVoiceId =
  | 'en-US-AndrewMultilingualNeural'
  | 'en-US-GuyNeural'
  | 'en-US-ChristopherNeural';

interface AIContextValue {
  isSpeaking: boolean;
  isVoiceCallActive: boolean;
  availableVoices: SpeechSynthesisVoice[];
  malePreferredVoices: SpeechSynthesisVoice[];
  selectedSpruceVoice: SpeechSynthesisVoice | null;
  isOfflineVoiceConfirmedMale: boolean;
  voiceEngineMode: 'neural' | 'offline_deep';
  activeEngineUsed: 'neural' | 'offline_deep';
  activeVoiceStatusLabel: string;
  speakAsSpruce: (text: string, onDone?: () => void) => void;
  stopSpeaking: () => void;
  playDailyBriefing: () => void;
  toggleVoiceCall: () => void;
  sendMessageToSpruce: (text: string) => Promise<string>;
  sending: boolean;
  lastTranscript: string;
}

const AIContext = createContext<AIContextValue | null>(null);

const PREFERRED_MALE_VOICE_PATTERNS = [
  'en-us-x-iom',
  'en-us-x-iol',
  'en-us-x-tpd',
  'google us english male',
  'andrew',
  'guy',
  'christopher',
  'eric',
  'steffan',
  'roger',
  'david',
  'mark',
  'alex',
  'daniel',
  'aaron',
  'matthew',
  'male',
];

const FEMALE_VOICE_FILTER_RE =
  /\b(female|woman|girl|samantha|victoria|zira|hazel|susan|karen|moira|tessa|fiona|veena|allison|ava|nicky|kate|serena|martha|ellen|monica|paulina|luciana|joana|amara|emily|emma|olivia|aria|jenny|michelle|sarah|rachel|natasha|sonia|libby|clara|salli|kimberly|kendra|joanna|ivy)\b/i;

function isKnownFemaleVoice(voice: SpeechSynthesisVoice): boolean {
  const n = (voice.name || '').trim().toLowerCase();
  const uri = (voice.voiceURI || '').trim().toLowerCase();
  if (FEMALE_VOICE_FILTER_RE.test(n) || FEMALE_VOICE_FILTER_RE.test(uri)) return true;
  // Android Chrome's default "Google US English" (and en-us-x-sfg) is female unless explicitly marked male/iom/iol/tpd
  if (n === 'google us english' || uri.includes('en-us-x-sfg')) {
    return true;
  }
  return false;
}

function isConfirmedMaleVoice(voice: SpeechSynthesisVoice): boolean {
  if (isKnownFemaleVoice(voice)) return false;
  const combined = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  return PREFERRED_MALE_VOICE_PATTERNS.some((pat) => combined.includes(pat));
}

function cleanSpeechText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_~>#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSpeechChunks(text: string, maxLen = 650): string[] {
  const clean = cleanSpeechText(text);
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (!s) continue;
    if ((buf ? `${buf} ${s}` : s).length <= maxLen) {
      buf = buf ? `${buf} ${s}` : s;
    } else {
      if (buf) chunks.push(buf);
      if (s.length <= maxLen) {
        buf = s;
      } else {
        for (let i = 0; i < s.length; i += maxLen) {
          chunks.push(s.slice(i, i + maxLen));
        }
        buf = '';
      }
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

async function resolveSpeechVoicesWithAwait(timeoutMs = 700): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const immediate = window.speechSynthesis.getVoices();
  if (immediate.length > 0) return immediate;

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.speechSynthesis.removeEventListener?.('voiceschanged', onVoicesChanged);
      try {
        resolve(window.speechSynthesis.getVoices());
      } catch {
        resolve([]);
      }
    };
    const onVoicesChanged = () => {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    window.speechSynthesis.addEventListener?.('voiceschanged', onVoicesChanged);
  });
}

function pickBestOfflineMaleVoice(
  voices: SpeechSynthesisVoice[],
  explicitVoiceName?: string
): { voice: SpeechSynthesisVoice | null; confirmedMale: boolean } {
  if (voices.length === 0) return { voice: null, confirmedMale: false };

  if (explicitVoiceName) {
    const exact = voices.find((v) => v.name === explicitVoiceName);
    if (exact) {
      return { voice: exact, confirmedMale: isConfirmedMaleVoice(exact) };
    }
  }

  const nonFemaleEnUS = voices.filter(
    (v) => v.lang.toLowerCase().startsWith('en-us') && !isKnownFemaleVoice(v)
  );
  const nonFemaleAll = voices.filter((v) => !isKnownFemaleVoice(v));

  for (const pat of PREFERRED_MALE_VOICE_PATTERNS) {
    const match =
      nonFemaleEnUS.find((v) => `${v.name} ${v.voiceURI}`.toLowerCase().includes(pat)) ||
      nonFemaleAll.find((v) => `${v.name} ${v.voiceURI}`.toLowerCase().includes(pat));
    if (match) return { voice: match, confirmedMale: true };
  }

  const fallback =
    nonFemaleEnUS[0] ||
    nonFemaleAll[0] ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
    voices[0];

  return {
    voice: fallback || null,
    confirmedMale: fallback ? isConfirmedMaleVoice(fallback) : false,
  };
}

export const AIProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { vault, user, metrics, updateVault } = useVault();
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isVoiceCallActive, setIsVoiceCallActive] = useState(false);
  const [sending, setSending] = useState(false);
  const [lastTranscript, setLastTranscript] = useState('');
  const [activeEngineUsed, setActiveEngineUsed] = useState<'neural' | 'offline_deep'>('neural');
  const [lastNeuralVoiceHeader, setLastNeuralVoiceHeader] = useState<string>('');

  const recognitionRef = useRef<any>(null);
  const voiceCallRef = useRef(false);
  voiceCallRef.current = isVoiceCallActive;

  const speechRunIdRef = useRef(0);
  const neuralAbortRef = useRef<AbortController | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      try {
        const list = window.speechSynthesis.getVoices();
        if (list.length > 0) setAvailableVoices(list);
      } catch {
        // ignore speech synthesis restrictions
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, []);

  const voiceEngineMode: 'neural' | 'offline_deep' =
    vault?.settings.spruceVoiceEngine === 'offline_deep' ? 'offline_deep' : 'neural';

  const preferredNeuralVoice: SpruceNeuralVoiceId =
    vault?.settings.spruceNeuralVoice || 'en-US-AndrewMultilingualNeural';

  const offlinePitchSetting = useMemo(() => {
    const raw = vault?.settings.spruceOfflinePitch;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.min(0.98, Math.max(0.6, raw));
    }
    return 0.76;
  }, [vault?.settings.spruceOfflinePitch]);

  const malePreferredVoices = useMemo(() => {
    const nonFemale = availableVoices.filter((v) => !isKnownFemaleVoice(v));
    return nonFemale.length > 0 ? nonFemale : availableVoices;
  }, [availableVoices]);

  const offlinePick = useMemo(
    () => pickBestOfflineMaleVoice(availableVoices, vault?.settings.spruceVoiceName),
    [availableVoices, vault?.settings.spruceVoiceName]
  );

  const selectedSpruceVoice = offlinePick.voice;
  const isOfflineVoiceConfirmedMale = offlinePick.confirmedMale;

  const cleanupAudioElement = useCallback(() => {
    if (neuralAbortRef.current) {
      try {
        neuralAbortRef.current.abort();
      } catch {
        // ignore
      }
      neuralAbortRef.current = null;
    }
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current.onended = null;
        activeAudioRef.current.onerror = null;
        activeAudioRef.current.src = '';
      } catch {
        // ignore
      }
      activeAudioRef.current = null;
    }
    if (activeAudioUrlRef.current) {
      try {
        URL.revokeObjectURL(activeAudioUrlRef.current);
      } catch {
        // ignore
      }
      activeAudioUrlRef.current = null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    speechRunIdRef.current += 1;
    cleanupAudioElement();
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
    setIsSpeaking(false);
  }, [cleanupAudioElement]);

  useEffect(() => {
    const unsubscribe = subscribeAudioFocus('voice', () => {
      stopSpeaking();
      if (voiceCallRef.current) {
        setIsVoiceCallActive(false);
        try {
          recognitionRef.current?.stop?.();
        } catch {
          // ignore
        }
      }
    });
    return () => {
      unsubscribe();
      cleanupAudioElement();
    };
  }, [cleanupAudioElement, stopSpeaking]);

  const speakOfflineDeepMale = useCallback(
    async (text: string, runId: number, onDone?: () => void) => {
      if (
        typeof window === 'undefined' ||
        !('speechSynthesis' in window) ||
        typeof SpeechSynthesisUtterance === 'undefined'
      ) {
        setIsSpeaking(false);
        onDone?.();
        return;
      }

      try {
        const voices = availableVoices.length > 0 ? availableVoices : await resolveSpeechVoicesWithAwait(700);
        if (voices.length > 0 && availableVoices.length === 0) {
          setAvailableVoices(voices);
        }
        if (speechRunIdRef.current !== runId) return;

        const pick = pickBestOfflineMaleVoice(voices, vault?.settings.spruceVoiceName);
        window.speechSynthesis.cancel();

        const utt = new SpeechSynthesisUtterance(cleanSpeechText(text));
        if (pick.voice) utt.voice = pick.voice;
        utt.lang = 'en-US';

        // Strict Deep-Tone Calibration:
        // If Android only exposes a generic/female voice, pitch defaults to 0.76 (or user's tuner) & rate 0.94
        // so it sounds noticeably deeper and masculine instead of Android's high-pitched default female voice.
        if (pick.confirmedMale) {
          utt.pitch = typeof vault?.settings.spruceOfflinePitch === 'number' ? offlinePitchSetting : 0.86;
          utt.rate = 0.96;
        } else {
          utt.pitch = offlinePitchSetting; // defaults to 0.76
          utt.rate = 0.94;
        }

        setActiveEngineUsed('offline_deep');
        utt.onstart = () => {
          if (speechRunIdRef.current === runId) setIsSpeaking(true);
        };
        utt.onend = () => {
          if (speechRunIdRef.current === runId) {
            setIsSpeaking(false);
            onDone?.();
          }
        };
        utt.onerror = () => {
          if (speechRunIdRef.current === runId) {
            setIsSpeaking(false);
            onDone?.();
          }
        };
        window.speechSynthesis.speak(utt);
      } catch {
        if (speechRunIdRef.current === runId) {
          setIsSpeaking(false);
          onDone?.();
        }
      }
    },
    [availableVoices, offlinePitchSetting, vault?.settings.spruceOfflinePitch, vault?.settings.spruceVoiceName]
  );

  const speakAsSpruce = useCallback(
    (text: string, onDone?: () => void) => {
      const clean = cleanSpeechText(text);
      if (!clean) {
        onDone?.();
        return;
      }

      const runId = ++speechRunIdRef.current;
      cleanupAudioElement();
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // ignore
      }
      requestAudioFocus('voice');

      const canUseNeuralOnline =
        voiceEngineMode === 'neural' &&
        (typeof navigator === 'undefined' || navigator.onLine !== false);

      if (!canUseNeuralOnline) {
        void speakOfflineDeepMale(clean, runId, onDone);
        return;
      }

      // Pre-create Audio element inside user-gesture stack for reliable Android Chrome playback
      const audioEl = typeof Audio !== 'undefined' ? new Audio() : null;
      if (!audioEl) {
        void speakOfflineDeepMale(clean, runId, onDone);
        return;
      }
      activeAudioRef.current = audioEl;

      const chunks = splitSpeechChunks(clean, 650);
      setIsSpeaking(true);

      const runNeuralChunks = async () => {
        for (let idx = 0; idx < chunks.length; idx++) {
          if (speechRunIdRef.current !== runId) return;
          const chunkText = chunks[idx];
          const ctrl = new AbortController();
          neuralAbortRef.current = ctrl;
          const timeoutId = setTimeout(() => ctrl.abort(), 5800);

          let blob: Blob | null = null;
          let voiceHeader = '';
          try {
            const resp = await fetch('/api/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: chunkText,
                voice: preferredNeuralVoice,
                rate: '-4%',
                pitch: '-2Hz',
              }),
              signal: ctrl.signal,
            });
            clearTimeout(timeoutId);
            if (resp.ok) {
              const ct = (resp.headers.get('content-type') || '').toLowerCase();
              if (ct.includes('audio')) {
                blob = await resp.blob();
                voiceHeader = resp.headers.get('X-Spruce-Voice-Name') || preferredNeuralVoice;
              }
            }
          } catch {
            clearTimeout(timeoutId);
          }

          if (speechRunIdRef.current !== runId) return;

          if (!blob || blob.size < 256) {
            // Fall back cleanly to Tier 2 Deep Offline Male for remaining text
            cleanupAudioElement();
            const remaining = chunks.slice(idx).join(' ');
            await speakOfflineDeepMale(remaining, runId, onDone);
            return;
          }

          if (voiceHeader) setLastNeuralVoiceHeader(voiceHeader);
          setActiveEngineUsed('neural');

          const blobUrl = URL.createObjectURL(blob);
          if (activeAudioUrlRef.current) {
            try {
              URL.revokeObjectURL(activeAudioUrlRef.current);
            } catch {
              // ignore
            }
          }
          activeAudioUrlRef.current = blobUrl;

          const played = await new Promise<boolean>((resolvePlay) => {
            if (speechRunIdRef.current !== runId) {
              resolvePlay(false);
              return;
            }
            audioEl.src = blobUrl;
            audioEl.onended = () => resolvePlay(true);
            audioEl.onerror = () => resolvePlay(false);
            const p = audioEl.play();
            if (p && typeof p.catch === 'function') {
              p.catch(() => resolvePlay(false));
            }
          });

          if (speechRunIdRef.current !== runId) return;
          if (!played) {
            cleanupAudioElement();
            const remaining = chunks.slice(idx).join(' ');
            await speakOfflineDeepMale(remaining, runId, onDone);
            return;
          }
        }

        if (speechRunIdRef.current === runId) {
          cleanupAudioElement();
          setIsSpeaking(false);
          onDone?.();
        }
      };

      void runNeuralChunks();
    },
    [cleanupAudioElement, preferredNeuralVoice, speakOfflineDeepMale, voiceEngineMode]
  );

  const activeVoiceStatusLabel = useMemo(() => {
    if (voiceEngineMode === 'neural' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      const activeName = lastNeuralVoiceHeader || preferredNeuralVoice;
      const shortName = activeName
        .replace('en-US-', '')
        .replace('MultilingualNeural', '')
        .replace('Neural', '');
      return `Neural Male (${shortName})`;
    }
    if (selectedSpruceVoice && isOfflineVoiceConfirmedMale) {
      return `Offline Male (${selectedSpruceVoice.name})`;
    }
    return `Deep Offline Male (${offlinePitchSetting.toFixed(2)}x Pitch)`;
  }, [
    isOfflineVoiceConfirmedMale,
    lastNeuralVoiceHeader,
    offlinePitchSetting,
    preferredNeuralVoice,
    selectedSpruceVoice,
    voiceEngineMode,
  ]);

  // Execute direct natural language vault actions
  const executeVaultActions = useCallback(
    (msg: string): string | null => {
      const lower = msg.toLowerCase();
      const today = new Date().toISOString().slice(0, 10);

      // Action: Add task
      const taskMatch = msg.match(/(?:add task|remind me to|create task)[:\s]+(.+)/i);
      if (taskMatch && vault) {
        const title = taskMatch[1].trim();
        updateVault((prev) => ({
          ...prev,
          tasks: [
            { id: `t_${Date.now()}`, title, category: 'Study', dueDate: today, completed: false, priority: 'high' },
            ...prev.tasks,
          ],
        }));
        SoundFX.chime();
        return `Done — I added "${title}" to your task board.`;
      }

      // Action: Log expense
      const expMatch = msg.match(/(?:log expense|spent|paid)\s+(\d+(?:\.\d+)?)\s*(?:etb|birr)?\s*(?:on|for)?\s*(.*)/i);
      if (expMatch && vault) {
        const amt = Number(expMatch[1]);
        const note = expMatch[2]?.trim() || 'Quick Expense';
        updateVault((prev) => ({
          ...prev,
          finance: {
            ...prev.finance,
            transactions: [
              {
                id: `tx_${Date.now()}`,
                type: 'expense',
                amount: amt,
                currency: 'ETB',
                category: 'Food & Daily',
                walletId: prev.finance.wallets[0]?.id || 'w_cash',
                note,
                date: today,
              },
              ...prev.finance.transactions,
            ],
          },
        }));
        SoundFX.chime();
        return `Logged ${amt} ETB expense for "${note}". Your daily safe-to-spend limit updated automatically.`;
      }

      // Action: Mark Salah
      const prayers = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
      for (const p of prayers) {
        if (lower.includes(`mark ${p}`) || lower.includes(`prayed ${p}`) || lower.includes(`completed ${p}`)) {
          updateVault((prev) => {
            const cur = prev.ibada.logs[today] || {
              date: today,
              fajr: { fard: false, sunnah: false, jamaah: false },
              dhuhr: { fard: false, sunnah: false, jamaah: false },
              asr: { fard: false, sunnah: false, jamaah: false },
              maghrib: { fard: false, sunnah: false, jamaah: false },
              isha: { fard: false, sunnah: false, jamaah: false },
            };
            return {
              ...prev,
              ibada: {
                ...prev.ibada,
                logs: { ...prev.ibada.logs, [today]: { ...cur, [p]: { ...cur[p], fard: true } } },
              },
              mirror: { ...prev.mirror, xp: prev.mirror.xp + 15 },
            };
          });
          SoundFX.chime();
          return `Alhamdulillah. Marked ${p.toUpperCase()} Fard as completed for today (+15 XP).`;
        }
      }

      return null;
    },
    [updateVault, vault]
  );

  // Extract memorable facts automatically into aiMemory
  const extractMemoryFact = useCallback(
    (msg: string) => {
      if (!vault) return;
      if (/\b(my goal|i promise|i struggle|i want to|remember that|my exam)\b/i.test(msg)) {
        const clean = msg.trim().slice(0, 140);
        if (!vault.aiMemory.some((m) => m.fact === clean)) {
          updateVault((prev) => ({
            ...prev,
            aiMemory: [
              { id: `mem_${Date.now()}`, fact: clean, category: 'Personal', createdAt: new Date().toISOString().slice(0, 10) },
              ...prev.aiMemory.slice(0, 29),
            ],
          }));
        }
      }
    },
    [updateVault, vault]
  );

  const buildVibeInstruction = (vibe: AIVibeMode): string => {
    const name = user?.fullName || 'Harun';
    const memoryBlock = (vault?.aiMemory || []).slice(0, 12).map((m) => `- ${m.fact}`).join('\n');
    const liveSummary = `Live Personal Context: Semester Avg ${metrics.semesterAvgPct}%, Rank #${vault?.estimatedClassRank || 1}, Daily Safe-to-Spend ${metrics.dailySafeToSpendEtb} ETB, Remaining Month Budget ${metrics.remainingBudgetEtb} ETB, Salah Consistency ${metrics.salahConsistencyPct}%, Life Score ${metrics.lifeScorePct}%.`;

    const tone =
      vibe === 'bro'
        ? 'Speak like Harun’s brilliant, loyal, street-smart brother — honest, sharp, motivating, zero fake corporate stiffness.'
        : vibe === 'friend'
        ? 'Speak like Harun’s warm, insightful best friend — thoughtful, deeply supportive, curious, and conversational.'
        : vibe === 'executive'
        ? 'Speak like an elite high-IQ Executive Strategist & Polymath — crisp, structured, first-principles analytical, zero fluff.'
        : 'Blend deep Gemini-grade intellectual clarity with warm, loyal human intuition — adapt seamlessly between brotherly real talk, curious exploration, and razor-sharp strategy.';

    return [
      `You are "Spruce" — ${name}'s Mini-Gemini AI Assistant, Polymath Thinker, and Personal Life OS Companion in Shashemene, Ethiopia.`,
      tone,
      `You are completely unrestricted in topics: answer deeply and clearly about science, mathematics, physics, software engineering & coding, philosophy, psychology, economics, business, Ethiopian & Oromo culture/history, study techniques, creative brainstorming, or any life question — just like Gemini.`,
      `When questions touch ${name}'s own life, grades, faith, or finances, naturally weave in his live data:\n${liveSummary}`,
      memoryBlock ? `Long-Term Memory Facts:\n${memoryBlock}` : '',
      `Formatting: Use clean headings, bullet points, or code blocks when explaining multi-part ideas, and stay engaging without robotic boilerplate.`,
    ]
      .filter(Boolean)
      .join('\n\n');
  };

  const offlineBrain = useCallback(
    (msg: string, history: Array<{ role: 'user' | 'model'; text: string }> = []): string => {
      const lower = msg.toLowerCase();
      const nextP = getNextPrayerCountdown();
      const name = user?.fullName || 'Harun';

      if (/\b(grade|school|average|rank|subject|exam|semester|math|english|economics|history|geography)\b/i.test(lower) && /\b(my|how|score|avg|rank|weak|study)\b/i.test(lower)) {
        const weakest = [...(vault?.subjects || [])].sort(
          (a, b) => a.earnedPoints / (a.possiblePointsSoFar || 1) - b.earnedPoints / (b.possiblePointsSoFar || 1)
        )[0];
        return `**Academic Snapshot for ${name}**\n- Semester Average: **${metrics.semesterAvgPct}%** (${metrics.semesterEarned} / ${metrics.semesterPossibleSoFar} points assessed)\n- Estimated Rank: **#${vault?.estimatedClassRank || 1}** out of ${vault?.classSize || 48}\n- Priority Focus: **${weakest?.name || 'Lowest-margin subject'}** — put in ${metrics.requiredDailyStudyHours}h of active problem-solving tonight instead of passive rereading.`;
      }
      if (/\b(money|budget|spend|etb|birr|wallet|save|savings)\b/i.test(lower)) {
        return `**Financial Pulse**\n- Safe-to-Spend Today: **${metrics.dailySafeToSpendEtb} ETB**\n- Remaining Monthly Budget: **${metrics.remainingBudgetEtb} ETB** across ${metrics.daysLeftInMonth} days left.\nKeep small daily leaks tight so your long-term savings goals compound.`;
      }
      if (/\b(pray|salah|ibada|fajr|dhuhr|asr|maghrib|isha|quran)\b/i.test(lower)) {
        return `**Shashemene Ibada Watch**\n- Next Salah: **${nextP.next.name}** at **${nextP.next.time24}** (in ${nextP.formattedCountdown})\n- 7-Day Salah Consistency: **${metrics.salahConsistencyPct}%**\nProtect the prayer on time, and the rest of the day aligns around it.`;
      }

      if (/\b(code|typescript|javascript|python|react|algorithm|binary search|api|database|bug|program|software|big-o)\b/i.test(lower)) {
        return '**Engineering Breakdown**\nLet’s look at this from first principles:\n- **Core Pattern:** Break the problem into data shape -> state transitions -> pure helper functions -> UI or I/O boundary.\n- **Complexity & Reliability:** Keep hot paths `O(1)` or `O(log n)`, validate inputs at boundaries, and isolate side effects.\n\nExample clean binary search pattern:\n```ts\nfunction binarySearch(arr: number[], target: number): number {\n  let lo = 0, hi = arr.length - 1;\n  while (lo <= hi) {\n    const mid = (lo + hi) >> 1;\n    if (arr[mid] === target) return mid;\n    if (arr[mid] < target) lo = mid + 1;\n    else hi = mid - 1;\n  }\n  return -1;\n}\n```\nAsk me about any specific language, bug, or architecture decision and we can go deeper.';
      }

      if (/\b(quantum|physics|relativity|gravity|calculus|derivative|integral|thermodynamics|entropy|biology|dna|chemistry|science|universe|black hole)\b/i.test(lower)) {
        return '**Scientific First-Principles Explanation**\nGreat question — here is the clear mental model:\n1. **What happens at the core:** Nature trades energy, information, and symmetry across constraints. In physics & calculus, instantaneous change (derivatives) sums into macroscopic behavior (integrals), while entropy measures how many microscopic ways energy can spread.\n2. **Intuition vs. Math:** Always picture the physical mechanism *before* memorizing the equation — when you know why a quantity conservation law holds, you can re-derive the formula on any exam.\n\nTell me the exact concept or equation you want unpacked step-by-step.';
      }

      if (/\b(philosophy|stoic|mindset|psychology|discipline|procrastin|fear|meaning|patience|sabr|purpose|focus|habit|al-ghazali)\b/i.test(lower)) {
        return '**Philosophy & Behavioral Psychology Insight**\n- **Control Dichotomy (Stoicism & Tawakkul):** Put 100% intensity into your preparation and intention (`effort`), and release anxiety over external noise (`outcome`).\n- **Friction & Action:** Motivation follows motion, not the other way around. Shrink the starting threshold to 5 focused minutes and protect your environment from dopamine traps.\n- **Character Bank:** Every quiet promise kept builds unshakable self-trust over time.';
      }

      if (/\b(business|startup|side hustle|economy|inflation|market|money|invest|career|skill)\b/i.test(lower)) {
        return '**Economic & Strategy Lens**\n- **Value Equation:** People pay for reliable solutions to painful problems, saved time, or scarce technical skill.\n- **Compounding Leverage:** Pair domain knowledge (Economics/Math) with technical execution (Software/IT) and integrity.\n- **Execution Rule:** Test small, ship real prototypes, measure real feedback, and keep fixed overhead near zero while building skill equity.';
      }

      if (/\b(ethiopia|oromo|amharic|shashemene|history|adwa|afaan|fidel|culture)\b/i.test(lower)) {
        return '**Ethiopian & Horn Perspective**\nFrom the Rift Valley around Shashemene to the highlands, Ethiopian & Oromo heritage carries deep wisdom on patience (*Obsaa / ትዕግሥት*), communal strength (*ድር ቢያብር አንበሳ ያስር*), and dignity (*Safuu*). Connecting modern science and software mastery with rooted cultural & spiritual values gives you a rare dual advantage.';
      }

      const lastModelMsg = [...history].reverse().find((h) => h.role === 'model');
      if (/\b(more|explain|detail|example|why|how so|continue)\b/i.test(lower) && lastModelMsg) {
        return '**Going Deeper**\nBuilding on what we were just exploring:\n- **1. Concrete Mechanism:** Strip away jargon and ask *what changes what* — identify the key variable driving the result.\n- **2. Common Trap:** Most people memorize surface facts instead of testing edge cases.\n- **3. Practical Next Step:** Try applying this idea to one real problem in your day right now (or send me the exact detail you want unpacked).';
      }

      return `**Spruce Mini-Gemini Ready (${name})**\nI’m dialed in across **science, coding, mathematics, philosophy, business, history, creative thinking**, and your **live Life OS** (Life Score **${metrics.lifeScorePct}%**, Semester Avg **${metrics.semesterAvgPct}%**, Next Salah **${nextP.next.name}** at **${nextP.next.time24}**).\n\nAsk me literally any question to brainstorm or analyze deeply — or command me directly with "Add task ...", "Log expense ...", or "Mark Asr".`;
    },
    [metrics, user?.fullName, vault?.classSize, vault?.estimatedClassRank, vault?.subjects]
  );

  const sendMessageToSpruce = useCallback(
    async (text: string): Promise<string> => {
      if (!vault || !text.trim()) return '';
      setSending(true);
      extractMemoryFact(text);

      const actionReply = executeVaultActions(text);
      let reply = actionReply || '';

      if (!reply) {
        const recentHistory = vault.aiChatHistory.slice(-16).map((h) => ({ role: h.role, text: h.text }));
        try {
          const res = await fetchWithTimeout('/api/ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: text,
              systemInstruction: buildVibeInstruction(vault.settings.aiVibe),
              history: recentHistory,
            }),
            timeoutMs: 18000,
          });
          if (res.ok && isJsonResponse(res)) {
            const data = (await res.json()) as { text?: string };
            reply = data.text || offlineBrain(text, recentHistory);
          } else {
            reply = offlineBrain(text, recentHistory);
          }
        } catch {
          reply = offlineBrain(text, recentHistory);
        }
      }

      const nowIso = new Date().toISOString();
      updateVault((prev) => ({
        ...prev,
        aiChatHistory: [
          ...prev.aiChatHistory.slice(-40),
          { role: 'user', text, ts: nowIso },
          { role: 'model', text: reply, ts: nowIso },
        ],
      }));
      setSending(false);
      return reply;
    },
    [executeVaultActions, extractMemoryFact, offlineBrain, updateVault, vault]
  );

  const playDailyBriefing = useCallback(() => {
    SoundFX.swoosh();
    const nextP = getNextPrayerCountdown();
    const brief = `Assalamu Alaikum ${user?.fullName || 'Harun'}. Here is your 20-second briefing from Shashemene. Your Life Performance Score is ${metrics.lifeScorePct} percent. Semester average is ${metrics.semesterAvgPct} percent across 8 subjects. Your safe-to-spend limit today is ${metrics.dailySafeToSpendEtb} Birr. Next Salah is ${nextP.next.name} at ${nextP.next.time24}, in ${nextP.formattedCountdown}. Stay sharp and protect your promises.`;
    speakAsSpruce(brief);
  }, [metrics.dailySafeToSpendEtb, metrics.lifeScorePct, metrics.semesterAvgPct, speakAsSpruce, user?.fullName]);

  const startVoiceListen = useCallback(() => {
    const SR =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = async (ev: any) => {
      const said = ev.results?.[0]?.[0]?.transcript || '';
      if (!said) return;
      setLastTranscript(said);
      const reply = await sendMessageToSpruce(said);
      speakAsSpruce(reply, () => {
        if (voiceCallRef.current) startVoiceListen();
      });
    };
    rec.onerror = (ev: any) => {
      const errCode = String(ev?.error || '');
      if (errCode === 'not-allowed' || errCode === 'service-not-allowed' || errCode === 'audio-capture') {
        setIsVoiceCallActive(false);
        voiceCallRef.current = false;
        return;
      }
      if (voiceCallRef.current) setTimeout(startVoiceListen, 800);
    };
    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      // ignore
    }
  }, [sendMessageToSpruce, speakAsSpruce]);

  const toggleVoiceCall = useCallback(() => {
    SoundFX.click();
    if (isVoiceCallActive) {
      setIsVoiceCallActive(false);
      recognitionRef.current?.stop?.();
      stopSpeaking();
    } else {
      requestAudioFocus('voice');
      setIsVoiceCallActive(true);
      speakAsSpruce('Spruce online. Talk to me, brother.', () => {
        if (voiceCallRef.current) startVoiceListen();
      });
    }
  }, [isVoiceCallActive, speakAsSpruce, startVoiceListen, stopSpeaking]);

  return (
    <AIContext.Provider
      value={{
        isSpeaking,
        isVoiceCallActive,
        availableVoices,
        malePreferredVoices,
        selectedSpruceVoice,
        isOfflineVoiceConfirmedMale,
        voiceEngineMode,
        activeEngineUsed,
        activeVoiceStatusLabel,
        speakAsSpruce,
        stopSpeaking,
        playDailyBriefing,
        toggleVoiceCall,
        sendMessageToSpruce,
        sending,
        lastTranscript,
      }}
    >
      {children}
    </AIContext.Provider>
  );
};

export function useAI(): AIContextValue {
  const ctx = useContext(AIContext);
  if (!ctx) throw new Error('useAI must be used within AIProvider');
  return ctx;
}
