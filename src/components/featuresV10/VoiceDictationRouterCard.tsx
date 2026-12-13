import React, { useState } from 'react';
import { CheckCircle2, Mic, MicOff, Sparkles, Wand2 } from 'lucide-react';
import { useVault } from '../../context/VaultContext';
import { createDefaultFeaturesV10 } from '../../data/seedData';
import { EmotionKindV10 } from '../../types/vault';
import { fetchWithTimeout, isJsonResponse } from '../../utils/safeWeb';
import { SoundFX } from '../../utils/soundfx';
import { sanitizePlainText } from '../../utils/sanitize';

interface DictationAction {
  id: string;
  selected: boolean;
  type: 'school_score' | 'feeling' | 'have_to_buy' | 'task' | 'secret_note';
  summary: string;
  payload: Record<string, unknown>;
}

function parseDictationOffline(sentence: string, subjectNames: string[]): DictationAction[] {
  const actions: DictationAction[] = [];
  const lower = sentence.toLowerCase();

  // 1. Detect Academic Score (e.g., "got 18 out of 20 on Physics quiz")
  const scoreMatch = sentence.match(/(\d+(?:\.\d+)?)\s*(?:out of|\/)\s*(\d+(?:\.\d+)?)/i);
  if (scoreMatch) {
    const getVal = Number(scoreMatch[1]);
    const outOfVal = Math.max(1, Number(scoreMatch[2]));
    const matchedSubj =
      subjectNames.find((s) => lower.includes(s.toLowerCase())) ||
      (lower.includes('math') ? 'Mathematics' : lower.includes('info') ? 'Information Technology' : subjectNames[0] || 'Physics');
    const reason = lower.includes('final')
      ? 'Final Exam'
      : lower.includes('mid')
      ? 'Mid Exam'
      : lower.includes('assign')
      ? 'Assignment'
      : 'Quiz';
    actions.push({
      id: `act_sc_${Date.now()}`,
      selected: true,
      type: 'school_score',
      summary: `Log Score: ${getVal}/${outOfVal} in ${matchedSubj} (${reason})`,
      payload: { subjectName: matchedSubj, get: getVal, outOf: outOfVal, reason },
    });
  }

  // 2. Detect Feeling
  const emotionMap: Array<[RegExp, EmotionKindV10]> = [
    [/\b(proud|pride|accomplished|happy|joy|excited)\b/i, 'Pride'],
    [/\b(stress|stressed|anxious|overwhelmed|tired)\b/i, 'Stress'],
    [/\b(grateful|thankful|alhamdulillah|blessed)\b/i, 'Gratitude'],
    [/\b(peace|calm|relaxed)\b/i, 'Peace'],
    [/\b(heartbroken|sad|hurt)\b/i, 'Heartbreak'],
    [/\b(lonely|alone)\b/i, 'Loneliness'],
    [/\b(afraid|scared|fear)\b/i, 'Fear'],
  ];
  for (const [re, emo] of emotionMap) {
    if (re.test(sentence)) {
      actions.push({
        id: `act_fl_${Date.now()}_${emo}`,
        selected: true,
        type: 'feeling',
        summary: `Save Feeling: ${emo}`,
        payload: { emotion: emo, intensity: 7, trigger: 'Voice Dictation', reflection: sentence },
      });
      break;
    }
  }

  // 3. Detect Have to Buy + ETB amount
  const buyMatch = sentence.match(/(?:buy|need to get|need)\s+([a-zA-Z0-9\s-]{2,40}?)(?:\s+for\s+(\d+(?:\.\d+)?)\s*(?:etb|birr)?|[,.]|$)/i);
  const priceMatch = sentence.match(/(\d+(?:\.\d+)?)\s*(?:etb|birr)/i);
  if (buyMatch && /buy|purchase/i.test(lower)) {
    const itemName = buyMatch[1].trim();
    const price = Number(buyMatch[2] || priceMatch?.[1] || 200);
    actions.push({
      id: `act_hb_${Date.now()}`,
      selected: true,
      type: 'have_to_buy',
      summary: `Add "Have to Buy": ${itemName} (${price} ETB)`,
      payload: { itemName, estimatedCost: price, horizon: 'short_term' },
    });
  }

  // 4. Fallback Task if sentence is actionable
  if (actions.length === 0 || /\b(study|finish|read|call|submit|task)\b/i.test(lower)) {
    actions.push({
      id: `act_tk_${Date.now()}`,
      selected: actions.length === 0,
      type: 'task',
      summary: `Add Task: ${sentence.slice(0, 64)}`,
      payload: { title: sentence.slice(0, 90), dueDate: new Date().toISOString().slice(0, 10), priority: 'medium' },
    });
  }

  return actions;
}

export const VoiceDictationRouterCard: React.FC = () => {
  const { vault, updateVault } = useVault();
  const [sentence, setSentence] = useState('');
  const [listening, setListening] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [actions, setActions] = useState<DictationAction[]>([]);
  const [committedMsg, setCommittedMsg] = useState('');

  if (!vault) return null;

  const startMicDictation = () => {
    const SR =
      (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: any }).webkitSpeechRecognition;
    if (!SR) {
      setCommittedMsg('Speech Recognition unavailable in this browser. Type your sentence directly.');
      return;
    }
    SoundFX.click();
    const rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (ev: any) => {
      const txt = ev.results?.[0]?.[0]?.transcript || '';
      if (txt) {
        setSentence((prev) => (prev ? `${prev} ${txt}` : txt));
      }
      setListening(false);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const analyzeSentence = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sentence.trim();
    if (!clean) return;
    SoundFX.click();
    setParsing(true);
    setCommittedMsg('');

    const subjectNames = vault.subjects.map((s) => s.name);
    let detected: DictationAction[] = [];

    try {
      const res = await fetchWithTimeout('/api/ai/route-dictation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sentence: clean, subjectNames }),
        timeoutMs: 6500,
      });
      if (res.ok && isJsonResponse(res)) {
        const j = (await res.json()) as {
          actions?: Array<{ type: DictationAction['type']; summary: string; payload: Record<string, unknown> }>;
        };
        if (Array.isArray(j.actions) && j.actions.length > 0) {
          detected = j.actions.map((a, idx) => ({
            id: `ai_act_${Date.now()}_${idx}`,
            selected: true,
            type: a.type,
            summary: a.summary || a.type,
            payload: a.payload || {},
          }));
        }
      }
    } catch {
      // fall through to offline parser
    }

    if (detected.length === 0) {
      detected = parseDictationOffline(clean, subjectNames);
    }

    setActions(detected);
    setParsing(false);
  };

  const commitSelected = () => {
    const chosen = actions.filter((a) => a.selected);
    if (chosen.length === 0) return;
    SoundFX.chime();
    const today = new Date().toISOString().slice(0, 10);

    updateVault((prev) => {
      let next = { ...prev };
      const prev10 = next.featuresV10 || createDefaultFeaturesV10(today);
      let nextV10 = { ...prev10 };

      for (const act of chosen) {
        if (act.type === 'school_score') {
          const sName = String(act.payload.subjectName || '');
          const get = Number(act.payload.get) || 0;
          const outOf = Math.max(1, Number(act.payload.outOf) || 20);
          const reason = sanitizePlainText(String(act.payload.reason || 'Quiz'), 40);
          next = {
            ...next,
            subjects: next.subjects.map((s) =>
              s.name.toLowerCase() === sName.toLowerCase()
                ? {
                    ...s,
                    earnedPoints: Math.round((s.earnedPoints + get) * 100) / 100,
                    possiblePointsSoFar: Math.round((s.possiblePointsSoFar + outOf) * 100) / 100,
                    history: [
                      ...s.history,
                      {
                        id: `dict_sc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                        label: reason,
                        reason,
                        category: 'Quiz / Test',
                        earned: get,
                        possible: outOf,
                        get,
                        outOf,
                        date: today,
                      },
                    ],
                  }
                : s
            ),
          };
        } else if (act.type === 'feeling') {
          const emo = (String(act.payload.emotion || 'Peace') as EmotionKindV10) || 'Peace';
          nextV10 = {
            ...nextV10,
            feelingsStore: [
              {
                id: `dict_fl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                emotion: emo,
                intensity: Math.min(10, Math.max(1, Number(act.payload.intensity) || 6)),
                trigger: sanitizePlainText(String(act.payload.trigger || 'Quick Dictation'), 120),
                reflection: sanitizePlainText(String(act.payload.reflection || sentence), 600),
                healedBy: '',
                createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
              },
              ...nextV10.feelingsStore,
            ],
          };
        } else if (act.type === 'have_to_buy') {
          const itemName = sanitizePlainText(String(act.payload.itemName || 'New Item'), 80);
          const price = Math.max(0, Number(act.payload.estimatedCost ?? act.payload.estimatedPriceEtb) || 0);
          next = {
            ...next,
            haveToBuy: [
              {
                id: `dict_hb_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                itemName,
                category: 'School / Study',
                horizon: 'short_term',
                priority: 'High Priority',
                estimatedCost: price,
                currency: 'ETB',
                targetTimeline: 'This Month',
                howToBuyPlan: 'Voice dictated plan',
                savedSoFar: 0,
                purchased: false,
                createdAt: new Date().toISOString(),
              },
              ...(next.haveToBuy || []),
            ],
          };
        } else if (act.type === 'task') {
          next = {
            ...next,
            tasks: [
              {
                id: `dict_tk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                title: sanitizePlainText(String(act.payload.title || sentence), 120),
                dueDate: today,
                priority: 'medium',
                completed: false,
                category: 'Personal',
              },
              ...next.tasks,
            ],
          };
        } else if (act.type === 'secret_note') {
          nextV10 = {
            ...nextV10,
            secretStore: {
              ...nextV10.secretStore,
              secretNotes: [
                {
                  id: `dict_sn_${Date.now()}`,
                  title: sanitizePlainText(String(act.payload.title || 'Dictated Secret Note'), 80),
                  content: String(act.payload.content || sentence),
                  createdAt: today,
                  updatedAt: today,
                },
                ...nextV10.secretStore.secretNotes,
              ],
            },
          };
        }
      }

      return { ...next, featuresV10: nextV10 };
    });

    setCommittedMsg(`Routed & saved ${chosen.length} vault action(s) automatically!`);
    setActions([]);
    setSentence('');
    setTimeout(() => setCommittedMsg(''), 4000);
  };

  return (
    <div className="glass-panel rounded-2xl p-4 sm:p-5 border border-[#00F0FF]/30 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display font-bold text-white text-sm flex items-center gap-2">
            <Wand2 className="w-4 h-4 text-[#00F0FF]" /> Voice-to-Structured-Vault Quick Dictation Router
          </h3>
          <p className="text-[11px] text-slate-400">
            Speak or type one natural sentence (e.g. &ldquo;I got 18 out of 20 on Physics quiz today, feel proud, and need to buy notebook for 150 ETB&rdquo;) to auto-route into multiple vaults at once.
          </p>
        </div>
      </div>

      <form onSubmit={analyzeSentence} className="flex flex-wrap sm:flex-nowrap gap-2">
        <input
          type="text"
          value={sentence}
          onChange={(e) => setSentence(e.target.value)}
          placeholder="Speak or type anything across School, Feelings, Tasks, Have to Buy..."
          className="flex-1 min-w-[200px] min-h-[42px] px-3 rounded-xl bg-black/55 border border-white/15 text-xs text-white"
        />
        <button
          type="button"
          onClick={startMicDictation}
          className={`min-h-[42px] px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
            listening ? 'bg-rose-500 text-white animate-pulse' : 'bg-white/10 text-[#00F0FF]'
          }`}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          {listening ? 'Listening...' : 'Speak'}
        </button>
        <button
          type="submit"
          disabled={parsing}
          className="min-h-[42px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          <Sparkles className="w-4 h-4" /> {parsing ? 'Routing...' : 'Extract Actions'}
        </button>
      </form>

      {committedMsg && (
        <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{committedMsg}</span>
        </div>
      )}

      {actions.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-black/50 border border-[#00F0FF]/35 space-y-2.5">
          <div className="text-xs font-bold text-[#00F0FF]">Confirm Actions to Commit:</div>
          {actions.map((act) => (
            <label key={act.id} className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={act.selected}
                onChange={(e) =>
                  setActions((prev) => prev.map((x) => (x.id === act.id ? { ...x, selected: e.target.checked } : x)))
                }
                className="w-4 h-4 accent-[#00F0FF]"
              />
              <span>{act.summary}</span>
            </label>
          ))}
          <button
            type="button"
            onClick={commitSelected}
            className="min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#10B981] text-slate-950 font-bold text-xs cursor-pointer"
          >
            Commit Selected to Vaults
          </button>
        </div>
      )}
    </div>
  );
};
