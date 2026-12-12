import React, { useState } from 'react';
import { CheckCircle2, Inbox, Sparkles, Trash2, X } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { SoundFX } from '../utils/soundfx';
import { sanitizePlainText } from '../utils/sanitize';

type ParsedCategory = 'task' | 'note' | 'buy' | 'diary';

interface ParsedBrainItem {
  id: string;
  text: string;
  category: ParsedCategory;
  costEstimate?: number;
}

function classifyBrainLine(line: string): ParsedBrainItem {
  const clean = sanitizePlainText(line.replace(/^[-*•\d.)\s]+/, ''), 260);
  const lower = clean.toLowerCase();
  let category: ParsedCategory = 'task';
  let costEstimate: number | undefined;

  const costMatch = clean.match(/(\d{2,6})\s*(etb|birr|usd|\$)/i);
  if (costMatch) {
    const val = Number(costMatch[1]);
    costEstimate = costMatch[2].toLowerCase().includes('u') || costMatch[2] === '$' ? val * 125 : val;
  }

  if (/\b(buy|purchase|need to get|order|shop|price|etb|birr|shoes|laptop|ssd|book)\b/i.test(lower)) {
    category = 'buy';
  } else if (/\b(note|concept|formula|theorem|chapter|summary|cornell|remember that|definition|study note)\b/i.test(lower)) {
    category = 'note';
  } else if (/\b(feel|felt|grateful|alhamdulillah|reflect|reflection|journal|today i|emotion|mood|dream)\b/i.test(lower)) {
    category = 'diary';
  }

  return {
    id: `bd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    text: clean,
    category,
    costEstimate,
  };
}

interface BrainDumpQuickModalProps {
  open: boolean;
  onClose: () => void;
}

export const BrainDumpQuickModal: React.FC<BrainDumpQuickModalProps> = ({ open, onClose }) => {
  const { vault, updateVault } = useVault();
  const [rawText, setRawText] = useState('');
  const [items, setItems] = useState<ParsedBrainItem[]>([]);
  const [committedMsg, setCommittedMsg] = useState('');

  if (!open || !vault) return null;

  const handleAutoOrganize = () => {
    const lines = rawText
      .split(/\r?\n|;/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 3);
    if (lines.length === 0) return;
    SoundFX.click();
    setItems(lines.map(classifyBrainLine));
    setCommittedMsg('');
  };

  const handleCommitAll = () => {
    if (items.length === 0) return;
    SoundFX.chime();
    const today = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();

    const newTasks = items
      .filter((i) => i.category === 'task')
      .map((i, idx) => ({
        id: `t_bd_${Date.now()}_${idx}`,
        title: i.text,
        category: 'Personal' as const,
        dueDate: today,
        completed: false,
        priority: 'medium' as const,
      }));

    const newNotes = items
      .filter((i) => i.category === 'note')
      .map((i, idx) => ({
        id: `cn_bd_${Date.now()}_${idx}`,
        subject: vault.subjects[0]?.name || 'General Study',
        title: i.text.slice(0, 48),
        cues: 'Brain Dump Quick Concept',
        notes: i.text,
        summary: 'Captured from Brain Dump Auto-Sorter.',
        updatedAt: today,
      }));

    const newBuys = items
      .filter((i) => i.category === 'buy')
      .map((i, idx) => ({
        id: `htb_bd_${Date.now()}_${idx}`,
        horizon: 'short_term' as const,
        itemName: i.text,
        category: 'Daily Essentials',
        estimatedCost: i.costEstimate || 300,
        currency: 'ETB' as const,
        priority: 'High Priority' as const,
        targetTimeline: 'This Month',
        targetDaysEstimate: 21,
        howToBuyPlan: 'Budget from Safe-to-Spend surplus.',
        savedSoFar: 0,
        purchased: false,
        createdAt: nowIso,
      }));

    const newDiaries = items
      .filter((i) => i.category === 'diary')
      .map((i, idx) => ({
        id: `de_bd_${Date.now()}_${idx}`,
        title: 'Brain Dump Reflection',
        body: i.text,
        mood: 'Reflective',
        date: today,
      }));

    updateVault((prev) => ({
      ...prev,
      tasks: [...newTasks, ...prev.tasks],
      cornellNotes: [...newNotes, ...prev.cornellNotes],
      haveToBuy: [...newBuys, ...(prev.haveToBuy || [])],
      mirror: {
        ...prev.mirror,
        xp: prev.mirror.xp + 10,
        diaryEntries: [...newDiaries, ...(prev.mirror.diaryEntries || [])],
      },
      featuresV8: prev.featuresV8
        ? {
            ...prev.featuresV8,
            brainDumps: [
              {
                id: `bdlog_${Date.now()}`,
                rawText: sanitizePlainText(rawText, 1000),
                organizedCount: items.length,
                createdAt: nowIso,
              },
              ...(prev.featuresV8.brainDumps || []).slice(0, 24),
            ],
          }
        : prev.featuresV8,
    }));

    setCommittedMsg(
      `Committed ${items.length} item(s) (${newTasks.length} tasks, ${newNotes.length} notes, ${newBuys.length} purchases, ${newDiaries.length} diary entries) · +10 XP!`
    );
    setRawText('');
    setItems([]);
  };

  return (
    <div
      id="v8_brain_dump_modal"
      role="dialog"
      aria-modal="true"
      aria-label="Brain Dump Auto-Sorter Inbox"
      className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl glass-panel rounded-3xl p-5 sm:p-6 border border-[#00F0FF]/35 max-h-[90vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Inbox className="w-5 h-5 text-[#00F0FF] shrink-0" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">Brain Dump → Auto-Sorted Action Plan</h2>
              <p className="text-xs text-slate-400">
                Paste messy thoughts line by line. Automatically routes into Tasks, Cornell Notes, Have to Buy, or Diary.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Brain Dump"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <textarea
          rows={5}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={
            'Example:\n- Finish Calculus derivatives practice set\n- Buy new USB-C charger 850 ETB\n- Study note: Fundamental theorem connects differentiation and integration\n- Alhamdulillah felt focused after Fajr today'
          }
          className="w-full p-3.5 rounded-2xl bg-black/50 border border-white/15 text-xs sm:text-sm text-white placeholder-slate-500"
        />

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            id="v8_brain_dump_organize_btn"
            onClick={handleAutoOrganize}
            className="min-h-[44px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" /> Auto-Organize Lines
          </button>
          {items.length > 0 && (
            <button
              type="button"
              id="v8_brain_dump_commit_btn"
              onClick={handleCommitAll}
              className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-[#10B981] to-[#F5B041] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" /> Commit All ({items.length}) to Vault (+10 XP)
            </button>
          )}
        </div>

        {committedMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{committedMsg}</span>
          </div>
        )}

        {items.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-white/10">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Preview &amp; Override Destinations ({items.length})
            </div>
            {items.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-xl bg-black/45 border border-white/10 flex flex-wrap items-center justify-between gap-2"
              >
                <span className="text-xs text-white flex-1 min-w-[200px]">{item.text}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={item.category}
                    onChange={(e) => {
                      const nextCat = e.target.value as ParsedCategory;
                      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, category: nextCat } : x)));
                    }}
                    className="min-h-[34px] px-2.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-[#00F0FF]"
                  >
                    <option value="task">Today's Tasks</option>
                    <option value="note">Cornell Study Note</option>
                    <option value="buy">Have to Buy</option>
                    <option value="diary">Mirror Diary</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                    aria-label="Remove item"
                    className="min-w-[34px] min-h-[34px] rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
