import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useVault } from './VaultContext';
import { AIVibeMode } from '../types/vault';
import { SoundFX } from '../utils/soundfx';
import { getNextPrayerCountdown } from '../utils/ethiopianDate';
import { requestAudioFocus, subscribeAudioFocus } from '../utils/audioCoordinator';
import { fetchWithTimeout, isJsonResponse } from '../utils/safeWeb';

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

      // 1. Live Personal Vault Intelligence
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

      // 2. Open-Domain Mini-Gemini Cognitive Synthesizer (Coding, Science, Philosophy, Business, Culture)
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

      // Conversational continuity when user asks follow-ups like "why?", "explain more", "examples"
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
