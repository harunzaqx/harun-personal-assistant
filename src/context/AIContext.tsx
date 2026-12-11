import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useVault } from './VaultContext';
import { AIVibeMode } from '../types/vault';
import { SoundFX } from '../utils/soundfx';
import { getNextPrayerCountdown } from '../utils/ethiopianDate';
import { requestAudioFocus, subscribeAudioFocus } from '../utils/audioCoordinator';
import { fetchWithTimeout } from '../utils/safeWeb';
import { isJsonResponse } from '../utils/localAuth';

interface AIContextValue {
  isSpeaking: boolean;
  isVoiceCallActive: boolean;
  availableVoices: SpeechSynthesisVoice[];
  selectedSpruceVoice: SpeechSynthesisVoice | null;
  speakAsSpruce: (text: string, onDone?: () => void) => void;
  stopSpeaking: () => void;
  playDailyBriefing: () => void;
  toggleVoiceCall: () => void;
  sendMessageToSpruce: (text: string) => Promise<string>;
  sending: boolean;
  lastTranscript: string;
}

const AIContext = createContext<AIContextValue | null>(null);

const PREFERRED_MALE_VOICES = [
  'google us english male',
  'microsoft guy',
  'microsoft christopher',
  'microsoft davis',
  'microsoft mark',
  'alex',
  'aaron',
  'daniel',
  'matthew',
];

export const AIProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { vault, user, metrics, updateVault } = useVault();
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isVoiceCallActive, setIsVoiceCallActive] = useState(false);
  const [sending, setSending] = useState(false);
  const [lastTranscript, setLastTranscript] = useState('');
  const recognitionRef = useRef<any>(null);
  const voiceCallRef = useRef(false);
  voiceCallRef.current = isVoiceCallActive;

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

  const selectedSpruceVoice = React.useMemo(() => {
    if (availableVoices.length === 0) return null;
    if (vault?.settings.spruceVoiceName) {
      const exact = availableVoices.find((v) => v.name === vault.settings.spruceVoiceName);
      if (exact) return exact;
    }
    const enUS = availableVoices.filter((v) => v.lang.toLowerCase().startsWith('en-us'));
    for (const pref of PREFERRED_MALE_VOICES) {
      const match = enUS.find((v) => v.name.toLowerCase().includes(pref)) ||
        availableVoices.find((v) => v.name.toLowerCase().includes(pref));
      if (match) return match;
    }
    return enUS[0] || availableVoices[0];
  }, [availableVoices, vault?.settings.spruceVoiceName]);

  const stopSpeaking = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
    setIsSpeaking(false);
  }, []);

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
    return () => unsubscribe();
  }, [stopSpeaking]);

  const speakAsSpruce = useCallback(
    (text: string, onDone?: () => void) => {
      if (
        typeof window === 'undefined' ||
        !('speechSynthesis' in window) ||
        typeof SpeechSynthesisUtterance === 'undefined' ||
        !text.trim()
      ) {
        onDone?.();
        return;
      }
      try {
        requestAudioFocus('voice');
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(text);
        if (selectedSpruceVoice) utt.voice = selectedSpruceVoice;
        utt.lang = 'en-US';
        utt.pitch = 0.92;
        utt.rate = 0.98;
        utt.onstart = () => setIsSpeaking(true);
        utt.onend = () => {
          setIsSpeaking(false);
          onDone?.();
        };
        utt.onerror = () => {
          setIsSpeaking(false);
          onDone?.();
        };
        window.speechSynthesis.speak(utt);
      } catch {
        setIsSpeaking(false);
        onDone?.();
      }
    },
    [selectedSpruceVoice]
  );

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
    const memoryBlock = (vault?.aiMemory || []).slice(0, 8).map((m) => `- ${m.fact}`).join('\n');
    const liveSummary = `Live Metrics: Semester Avg ${metrics.semesterAvgPct}%, Rank #${vault?.estimatedClassRank || 1}, Daily Safe-to-Spend ${metrics.dailySafeToSpendEtb} ETB, Salah Consistency ${metrics.salahConsistencyPct}%, Life Score ${metrics.lifeScorePct}%.`;

    const tone =
      vibe === 'bro'
        ? 'Speak like Harun’s loyal, street-smart brother — real talk, protective, motivating, grounded brotherhood energy.'
        : vibe === 'friend'
        ? 'Speak like Harun’s warm, empathetic best friend — deeply supportive, conversational, and encouraging.'
        : vibe === 'executive'
        ? 'Speak like an elite high-IQ Executive Manager — razor-sharp, structured, action-oriented, zero fluff.'
        : 'Adapt seamlessly between loyal brother, warm friend, and sharp executive strategist depending on what Harun needs right now.';

    return `You are "Spruce", ${name}'s personal AI companion in Shashemene, Ethiopia. ${tone} ${liveSummary} Remember these facts:\n${memoryBlock}`;
  };

  const offlineBrain = useCallback(
    (msg: string): string => {
      const lower = msg.toLowerCase();
      const nextP = getNextPrayerCountdown();
      if (lower.includes('grade') || lower.includes('school') || lower.includes('average') || lower.includes('rank')) {
        const weakest = [...(vault?.subjects || [])].sort(
          (a, b) => a.earnedPoints / (a.possiblePointsSoFar || 1) - b.earnedPoints / (b.possiblePointsSoFar || 1)
        )[0];
        return `Your semester average is ${metrics.semesterAvgPct}% (${metrics.semesterEarned} / ${metrics.semesterPossibleSoFar} points assessed), placing you near Rank #${vault?.estimatedClassRank || 1}. Focus tonight on ${weakest?.name || 'your lowest subject'} and put in ${metrics.requiredDailyStudyHours} hours of deep work.`;
      }
      if (lower.includes('money') || lower.includes('budget') || lower.includes('spend') || lower.includes('etb')) {
        return `Your safe-to-spend limit today is ${metrics.dailySafeToSpendEtb} ETB, with ${metrics.remainingBudgetEtb} ETB left for the remaining ${metrics.daysLeftInMonth} days of the month.`;
      }
      if (lower.includes('pray') || lower.includes('salah') || lower.includes('ibada')) {
        return `Next prayer in Shashemene is ${nextP.next.name} at ${nextP.next.time24} (in ${nextP.formattedCountdown}). Your 7-day Salah consistency is ${metrics.salahConsistencyPct}%.`;
      }
      return `I’m right here with you, ${user?.fullName || 'Harun'}. Life Score is ${metrics.lifeScorePct}%, Semester Average is ${metrics.semesterAvgPct}%, and ${nextP.next.name} is at ${nextP.next.time24}. Tell me what you want to tackle—or say "Add task ..." or "Log expense ...".`;
    },
    [metrics, user?.fullName, vault?.estimatedClassRank, vault?.subjects]
  );

  const sendMessageToSpruce = useCallback(
    async (text: string): Promise<string> => {
      if (!vault || !text.trim()) return '';
      setSending(true);
      extractMemoryFact(text);

      const actionReply = executeVaultActions(text);
      let reply = actionReply || '';

      if (!reply) {
        try {
          const res = await fetchWithTimeout('/api/ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: text,
              systemInstruction: buildVibeInstruction(vault.settings.aiVibe),
              history: vault.aiChatHistory.slice(-8).map((h) => ({ role: h.role, text: h.text })),
            }),
            timeoutMs: 12000,
          });
          if (res.ok && isJsonResponse(res)) {
            const data = (await res.json()) as { text?: string };
            reply = data.text || offlineBrain(text);
          } else {
            reply = offlineBrain(text);
          }
        } catch {
          reply = offlineBrain(text);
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
    rec.onerror = () => {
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
        selectedSpruceVoice,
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
