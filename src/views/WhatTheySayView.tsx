import React, { useMemo, useState } from 'react';
import {
  Bot,
  Filter,
  MessageSquareQuote,
  Plus,
  Search,
  Sparkles,
  Trash2,
  User,
  Volume2,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { useAI } from '../context/AIContext';
import {
  WhatTheySayEntry,
  WhatTheySayImpactTag,
  WhatTheySayRecordType,
} from '../types/vault';
import { SoundFX } from '../utils/soundfx';

const RECORD_TYPES: WhatTheySayRecordType[] = [
  'Spoken Words / Quote',
  'Action / Behavior',
  'Promise Made',
];

const IMPACT_TAGS: Array<{
  tag: WhatTheySayImpactTag;
  badgeClass: string;
}> = [
  {
    tag: 'Inspiring Wisdom',
    badgeClass: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300',
  },
  {
    tag: 'Constructive Advice',
    badgeClass: 'bg-[#00F0FF]/15 border-[#00F0FF]/40 text-[#00F0FF]',
  },
  {
    tag: 'Promise to Remember',
    badgeClass: 'bg-[#F5B041]/15 border-[#F5B041]/40 text-[#F5B041]',
  },
  {
    tag: 'Hurtful / Lesson Learned',
    badgeClass: 'bg-rose-500/15 border-rose-400/40 text-rose-300',
  },
  {
    tag: 'Warning / Red Flag',
    badgeClass: 'bg-amber-500/15 border-amber-400/40 text-amber-300',
  },
];

const RELATIONSHIP_PRESETS = ['Mother', 'Teacher', 'Friend', 'Mentor', 'Classmate', 'Family'];

function getImpactStyle(tag: WhatTheySayImpactTag): string {
  return IMPACT_TAGS.find((t) => t.tag === tag)?.badgeClass || 'bg-white/10 border-white/20 text-slate-300';
}

export const WhatTheySayView: React.FC = () => {
  const { vault, updateVault } = useVault();
  const { sendMessageToSpruce, speakAsSpruce, sending } = useAI();

  const [personName, setPersonName] = useState('');
  const [relationship, setRelationship] = useState('Mother');
  const [recordType, setRecordType] = useState<WhatTheySayRecordType>('Spoken Words / Quote');
  const [content, setContent] = useState('');
  const [impactTag, setImpactTag] = useState<WhatTheySayImpactTag>('Inspiring Wisdom');
  const [reflection, setReflection] = useState('');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPersonFilter, setSelectedPersonFilter] = useState<string>('All');
  const [selectedTagFilter, setSelectedTagFilter] = useState<'All' | WhatTheySayImpactTag>('All');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<'All' | WhatTheySayRecordType>('All');

  const [aiAnalysis, setAiAnalysis] = useState<{ title: string; text: string } | null>(null);

  const entries = useMemo(() => vault?.whatTheySay || [], [vault?.whatTheySay]);

  const peopleList = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of entries) {
      const name = item.personName.trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (selectedPersonFilter !== 'All' && e.personName.toLowerCase() !== selectedPersonFilter.toLowerCase()) {
        return false;
      }
      if (selectedTagFilter !== 'All' && e.impactTag !== selectedTagFilter) {
        return false;
      }
      if (selectedTypeFilter !== 'All' && e.recordType !== selectedTypeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        e.personName.toLowerCase().includes(q) ||
        e.relationship.toLowerCase().includes(q) ||
        e.content.toLowerCase().includes(q) ||
        e.reflection.toLowerCase().includes(q)
      );
    });
  }, [entries, searchQuery, selectedPersonFilter, selectedTagFilter, selectedTypeFilter]);

  if (!vault) return null;

  const handleAddEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!personName.trim() || !content.trim()) return;
    SoundFX.chime();
    const newItem: WhatTheySayEntry = {
      id: `wts_${Date.now()}`,
      personName: personName.trim(),
      relationship: relationship.trim() || 'Acquaintance',
      recordType,
      content: content.trim(),
      impactTag,
      reflection: reflection.trim(),
      date: entryDate || new Date().toISOString().slice(0, 10),
      createdAt: new Date().toISOString(),
    };
    updateVault((prev) => ({
      ...prev,
      whatTheySay: [newItem, ...(prev.whatTheySay || [])],
      mirror: {
        ...prev.mirror,
        xp: prev.mirror.xp + 10,
      },
    }));
    setContent('');
    setReflection('');
  };

  const handleDelete = (id: string) => {
    SoundFX.click();
    updateVault((prev) => ({
      ...prev,
      whatTheySay: (prev.whatTheySay || []).filter((item) => item.id !== id),
    }));
  };

  const analyzeWithSpruce = async (targetEntries: WhatTheySayEntry[], label: string) => {
    if (targetEntries.length === 0) return;
    SoundFX.click();
    const summaryLines = targetEntries
      .slice(0, 10)
      .map(
        (item, idx) =>
          `${idx + 1}. [${item.date}] ${item.personName} (${item.relationship}) — ${item.recordType} [${item.impactTag}]: "${item.content}"${
            item.reflection ? ` | Harun's reflection: "${item.reflection}"` : ''
          }`
      )
      .join('\n');

    const prompt = `Give me an objective, wise, grounded analysis of these real-life words, actions, and promises recorded in "What They Say to Me" (${label}). Identify patterns in character, what to protect or remember, boundaries if needed, and 2 practical next steps:\n${summaryLines}`;
    const reply = await sendMessageToSpruce(prompt);
    setAiAnalysis({ title: label, text: reply });
  };

  return (
    <div className="space-y-6 pb-24">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white flex items-center gap-2">
            <MessageSquareQuote className="w-6 h-6 text-[#00F0FF]" /> What They Say to Me
          </h1>
          <p className="text-sm text-slate-400">
            AES-256-GCM Encrypted Log of Words, Promises &amp; Behaviors (English · Afaan Oromo · አማርኛ)
          </p>
        </div>

        <button
          type="button"
          disabled={sending || filteredEntries.length === 0}
          onClick={() =>
            analyzeWithSpruce(
              filteredEntries,
              selectedPersonFilter === 'All' ? 'All Filtered Records' : `${selectedPersonFilter}'s Timeline`
            )
          }
          className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
        >
          <Bot className="w-4 h-4" />
          {sending ? 'Spruce Analyzing...' : 'Ask Spruce AI to Analyze'}
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Total Encrypted Logs</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">{entries.length}</div>
          <div className="text-[11px] text-[#00F0FF] mt-1">Zero-trust private vault</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">People Tracked</div>
          <div className="font-mono text-2xl font-bold text-[#F5B041] mt-1 tabular-nums">{peopleList.length}</div>
          <div className="text-[11px] text-slate-400 mt-1">Filterable timelines</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Promises &amp; Wisdom</div>
          <div className="font-mono text-2xl font-bold text-emerald-400 mt-1 tabular-nums">
            {entries.filter((e) => e.recordType === 'Promise Made' || e.impactTag === 'Inspiring Wisdom').length}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Words worth keeping</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Warnings / Lessons</div>
          <div className="font-mono text-2xl font-bold text-rose-300 mt-1 tabular-nums">
            {entries.filter((e) => e.impactTag === 'Warning / Red Flag' || e.impactTag === 'Hurtful / Lesson Learned').length}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Patterns noticed early</div>
        </div>
      </div>

      {/* Spruce AI Insight Drawer */}
      {aiAnalysis && (
        <div className="glass-panel rounded-2xl p-5 border border-[#00F0FF]/40 bg-gradient-to-br from-[#00F0FF]/10 via-transparent to-[#F5B041]/5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-display font-bold text-white text-sm flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#00F0FF]" /> Spruce AI Perspective — {aiAnalysis.title}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => speakAsSpruce(aiAnalysis.text)}
                className="min-h-[34px] px-3 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" /> Read Aloud
              </button>
              <button
                type="button"
                onClick={() => setAiAnalysis(null)}
                className="min-h-[34px] px-3 rounded-lg bg-white/10 text-xs text-slate-300 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
          <p className="text-xs sm:text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">{aiAnalysis.text}</p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Structured Entry Form */}
        <form onSubmit={handleAddEntry} className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-3.5 h-fit">
          <h2 className="font-display font-bold text-white text-base">Record Words, Action or Promise</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Person’s Name</label>
              <input
                type="text"
                required
                value={personName}
                onChange={(e) => setPersonName(e.target.value)}
                placeholder="e.g. Mother, Ustaz Ahmed, Dawit"
                className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Relationship</label>
              <input
                type="text"
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                placeholder="Mother, Teacher, Friend..."
                className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {RELATIONSHIP_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  SoundFX.click();
                  setRelationship(preset);
                  if (!personName.trim() && preset === 'Mother') setPersonName('Mother');
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer transition ${
                  relationship === preset
                    ? 'bg-[#F5B041]/20 border-[#F5B041]/50 text-[#F5B041] font-semibold'
                    : 'bg-black/40 border-white/10 text-slate-400 hover:text-white'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          {/* Record Type Toggle */}
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-400">Record Type</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              {RECORD_TYPES.map((rt) => (
                <button
                  key={rt}
                  type="button"
                  onClick={() => {
                    SoundFX.click();
                    setRecordType(rt);
                  }}
                  className={`min-h-[38px] px-2 rounded-xl text-[11px] font-semibold border cursor-pointer transition ${
                    recordType === rt
                      ? 'bg-[#00F0FF] border-[#00F0FF] text-slate-950 font-bold'
                      : 'bg-black/40 border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  {rt}
                </button>
              ))}
            </div>
          </div>

          {/* What They Said or Did */}
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              What They Said or Did (English · Afaan Oromo · አማርኛ)
            </label>
            <textarea
              rows={3}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write exact words, quote, behavior, or promise..."
              className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
          </div>

          {/* Impact / Vibe Tag */}
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-400">Impact / Vibe Tag</label>
            <div className="flex flex-wrap gap-1.5">
              {IMPACT_TAGS.map((item) => {
                const active = impactTag === item.tag;
                return (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => {
                      SoundFX.click();
                      setImpactTag(item.tag);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition ${
                      active ? item.badgeClass : 'bg-black/40 border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {item.tag}
                  </button>
                );
              })}
            </div>
          </div>

          {/* My Reflection / Response */}
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">My Reflection / Response</label>
            <textarea
              rows={2}
              value={reflection}
              onChange={(e) => setReflection(e.target.value)}
              placeholder="What did I learn from their words or actions? How will I respond?"
              className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
          </div>

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
            />
            <button
              type="submit"
              className="flex-1 min-h-[44px] rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Save Encrypted Log
            </button>
          </div>
        </form>

        {/* Search, Person Timeline Filter & Entries List */}
        <div className="lg:col-span-7 space-y-4">
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by person, quote, language, or reflection..."
                  className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                />
              </div>
              <select
                value={selectedTypeFilter}
                onChange={(e) => setSelectedTypeFilter(e.target.value as typeof selectedTypeFilter)}
                className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                <option value="All">All Record Types</option>
                {RECORD_TYPES.map((rt) => (
                  <option key={rt} value={rt}>{rt}</option>
                ))}
              </select>
            </div>

            {/* Person Filter Pills */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-[#00F0FF]" /> Filter Person Timeline
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedPersonFilter('All')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    selectedPersonFilter === 'All'
                      ? 'bg-[#00F0FF] border-[#00F0FF] text-slate-950'
                      : 'bg-black/40 border-white/10 text-slate-300'
                  }`}
                >
                  All People ({entries.length})
                </button>
                {peopleList.map(([name, count]) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setSelectedPersonFilter(name)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                      selectedPersonFilter === name
                        ? 'bg-[#F5B041] border-[#F5B041] text-slate-950'
                        : 'bg-black/40 border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    {name} ({count})
                  </button>
                ))}
              </div>
            </div>

            {/* Impact Tag Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/10">
              <Filter className="w-3.5 h-3.5 text-slate-400 mr-1" />
              <button
                type="button"
                onClick={() => setSelectedTagFilter('All')}
                className={`px-2 py-1 rounded-md text-[10px] font-semibold cursor-pointer ${
                  selectedTagFilter === 'All' ? 'bg-white/20 text-white' : 'bg-white/5 text-slate-400'
                }`}
              >
                All Vibes
              </button>
              {IMPACT_TAGS.map((t) => (
                <button
                  key={t.tag}
                  type="button"
                  onClick={() => setSelectedTagFilter(t.tag)}
                  className={`px-2 py-1 rounded-md text-[10px] font-semibold border cursor-pointer ${
                    selectedTagFilter === t.tag
                      ? t.badgeClass
                      : 'bg-white/5 border-transparent text-slate-400 hover:text-white'
                  }`}
                >
                  {t.tag}
                </button>
              ))}
            </div>
          </div>

          {/* Timeline Entries */}
          <div className="space-y-3">
            {filteredEntries.length === 0 ? (
              <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">
                No matching records yet. Log what someone said, promised, or did to build your private timeline.
              </div>
            ) : (
              filteredEntries.map((item) => (
                <div key={item.id} className="glass-panel rounded-2xl p-4 sm:p-5 space-y-2.5 border border-white/10">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display font-bold text-white text-sm">{item.personName}</span>
                        <span className="px-2 py-0.5 rounded-md bg-white/10 text-[10px] font-semibold text-slate-300">
                          {item.relationship}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[#00F0FF]/10 border border-[#00F0FF]/30 text-[#00F0FF] text-[10px] font-semibold">
                          {item.recordType}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">{item.date}</div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className={`px-2.5 py-1 rounded-lg border text-[10px] font-semibold ${getImpactStyle(item.impactTag)}`}>
                        {item.impactTag}
                      </span>
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => analyzeWithSpruce([item], `${item.personName} (${item.date})`)}
                        title="Ask Spruce AI to Analyze this entry"
                        className="min-w-[34px] min-h-[34px] rounded-lg bg-[#00F0FF]/10 border border-[#00F0FF]/30 text-[#00F0FF] flex items-center justify-center cursor-pointer hover:bg-[#00F0FF]/20"
                      >
                        <Bot className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item.id)}
                        title="Delete entry"
                        className="min-w-[34px] min-h-[34px] rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <blockquote className="p-3 rounded-xl bg-black/45 border-l-2 border-[#00F0FF] text-xs sm:text-sm text-slate-100 leading-relaxed whitespace-pre-wrap">
                    “{item.content}”
                  </blockquote>

                  {item.reflection && (
                    <div className="p-3 rounded-xl bg-white/5 text-xs text-slate-300 leading-relaxed">
                      <span className="font-semibold text-[#F5B041]">My Reflection: </span>
                      {item.reflection}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
