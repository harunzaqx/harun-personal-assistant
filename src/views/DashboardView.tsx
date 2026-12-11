import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  Compass,
  Film,
  GraduationCap,
  MessageSquareQuote,
  Music2,
  PhoneCall,
  Plus,
  Shield,
  ShoppingBag,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { useAI } from '../context/AIContext';
import { getNextPrayerCountdown, toEthiopianDate } from '../utils/ethiopianDate';
import { SoundFX } from '../utils/soundfx';

export const DashboardView: React.FC = () => {
  const { user, vault, metrics, setActiveView, updateVault } = useVault();
  const { playDailyBriefing } = useAI();

  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskCat, setNewTaskCat] = useState<'Study' | 'Personal' | 'Ibada' | 'Mother Care' | 'Finance'>('Study');
  const [newTaskTime, setNewTaskTime] = useState('');

  if (!vault) return null;

  const today = new Date();
  const ethDate = toEthiopianDate(today);
  const nextPrayer = getNextPrayerCountdown(today);
  const todayStr = today.toISOString().slice(0, 10);

  const kpis = [
    {
      label: 'Life Score',
      value: `${metrics.lifeScorePct}%`,
      sub: `Level ${metrics.lifeLevel} · ${vault.mirror.xp} XP`,
      color: 'text-[#00F0FF]',
      target: 'mirror' as const,
    },
    {
      label: 'Semester Average',
      value: `${metrics.semesterAvgPct}%`,
      sub: `${metrics.semesterEarned}/${metrics.semesterPossibleSoFar} pts · Rank #${vault.estimatedClassRank}`,
      color: 'text-[#F5B041]',
      target: 'school' as const,
    },
    {
      label: 'Safe-to-Spend Today',
      value: `${metrics.dailySafeToSpendEtb} ETB`,
      sub: `Remaining: ${metrics.remainingBudgetEtb} ETB`,
      color: 'text-emerald-400',
      target: 'finance' as const,
    },
    {
      label: 'Salah & Self-Trust',
      value: `${metrics.salahConsistencyPct}% / ${metrics.selfTrustPct}%`,
      sub: `Next: ${nextPrayer.next.name} at ${nextPrayer.next.time24}`,
      color: 'text-white',
      target: 'ibada' as const,
    },
  ];

  const quickModules = [
    { id: 'school' as const, title: '8-Subject 100% Tracker', sub: `${metrics.semesterAvgPct}% Avg · Study Suite`, icon: GraduationCap, accent: '#00F0FF' },
    { id: 'ibada' as const, title: 'Ibada (Shashemene)', sub: `${nextPrayer.next.name} in ${nextPrayer.formattedCountdown}`, icon: Compass, accent: '#F5B041' },
    { id: 'music' as const, title: 'Pro Music Player', sub: 'Multi-Node Search & Synced Lyrics', icon: Music2, accent: '#00F0FF' },
    { id: 'entertainment' as const, title: 'Cinema & 10 Arcade Games', sub: 'Video Player, Piano & Beat Maker', icon: Film, accent: '#10B981' },
    { id: 'ai' as const, title: 'Harun AI (“Spruce”)', sub: 'Voice Companion & Action Agent', icon: Sparkles, accent: '#00F0FF' },
    { id: 'discovery' as const, title: 'For You & Quotes (አማርኛ)', sub: 'Live Search & 120+ Quotes', icon: BookOpen, accent: '#F5B041' },
    { id: 'mirror' as const, title: 'Mirror of Myself & Vault', sub: `${ethDate.formatted}`, icon: Shield, accent: '#10B981' },
    { id: 'finance' as const, title: 'Budget & Auto-Cloud', sub: `${metrics.netWorthEtb} ETB Net Worth`, icon: Wallet, accent: '#F5B041' },
  ];

  return (
    <div className="space-y-6 pb-24">
      {/* Executive Manager Daily Briefing Banner */}
      <div className="glass-panel rounded-3xl p-6 border border-[#00F0FF]/25 bg-gradient-to-br from-[#00F0FF]/10 via-transparent to-[#F5B041]/10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-[#00F0FF]">
            {today.toDateString()} · {ethDate.formatted} · Shashemene (UTC+3)
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            Assalamu Alaikum, {user?.fullName || 'Harun'}
          </h1>
          <p className="text-sm text-slate-300 max-w-2xl">
            Executive Briefing: {metrics.requiredDailyStudyHours}h daily study target across 8 subjects ·{' '}
            {metrics.dailySafeToSpendEtb} ETB safe spend today · {nextPrayer.next.name} Salah at {nextPrayer.next.time24}.
          </p>
        </div>

        <button
          type="button"
          onClick={playDailyBriefing}
          className="min-h-[48px] px-5 rounded-2xl bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shrink-0 cursor-pointer hover:opacity-95 transition"
        >
          <PhoneCall className="w-4 h-4" />
          Play 20s Daily Audio Briefing (Spruce)
        </button>
      </div>

      {/* Salah Conflict Warning if active */}
      {metrics.salahConflicts.length > 0 && (
        <button
          type="button"
          onClick={() => setActiveView('ibada')}
          className="w-full text-left p-4 rounded-2xl bg-amber-500/15 border border-amber-400/40 text-xs text-amber-200 flex items-center gap-2.5 cursor-pointer"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            <strong>Salah Conflict Alert:</strong> {metrics.salahConflicts[0].taskTitle} ({metrics.salahConflicts[0].taskTime}) overlaps{' '}
            {metrics.salahConflicts[0].prayerName} ({metrics.salahConflicts[0].prayerTime}). Tap to review schedule.
          </span>
        </button>
      )}

      {/* Touchable KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {kpis.map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={() => setActiveView(k.target)}
            className="glass-panel rounded-2xl p-4 text-left tactile-card"
          >
            <div className="text-xs text-slate-400">{k.label}</div>
            <div className={`font-mono text-xl sm:text-2xl font-extrabold mt-1 tabular-nums ${k.color}`}>{k.value}</div>
            <div className="text-[11px] text-slate-400 mt-1 truncate">{k.sub}</div>
          </button>
        ))}
      </div>

      {/* Today's Execution Board + Quick Modules */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Tasks */}
        <div className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-white text-base">Today’s Execution Queue</h2>
            <span className="text-xs font-mono text-[#00F0FF]">
              {vault.tasks.filter((t) => t.completed).length}/{vault.tasks.length} done
            </span>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newTaskTitle.trim()) return;
              SoundFX.chime();
              updateVault((prev) => ({
                ...prev,
                tasks: [
                  {
                    id: `t_${Date.now()}`,
                    title: newTaskTitle.trim(),
                    category: newTaskCat,
                    dueDate: todayStr,
                    dueTime: newTaskTime || undefined,
                    completed: false,
                    priority: 'high',
                  },
                  ...prev.tasks,
                ],
              }));
              setNewTaskTitle('');
              setNewTaskTime('');
            }}
            className="space-y-2"
          >
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Add priority task..."
              className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <div className="flex gap-2">
              <select
                value={newTaskCat}
                onChange={(e) => setNewTaskCat(e.target.value as typeof newTaskCat)}
                className="flex-1 min-h-[40px] px-2.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                <option>Study</option>
                <option>Ibada</option>
                <option>Mother Care</option>
                <option>Personal</option>
                <option>Finance</option>
              </select>
              <input
                type="time"
                value={newTaskTime}
                onChange={(e) => setNewTaskTime(e.target.value)}
                className="min-h-[40px] px-2 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white"
              />
              <button
                type="submit"
                className="min-h-[40px] px-3.5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add
              </button>
            </div>
          </form>

          <div className="space-y-2 max-h-64 overflow-y-auto">
            {vault.tasks.map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => {
                  SoundFX.chime();
                  updateVault((prev) => ({
                    ...prev,
                    tasks: prev.tasks.map((x) => (x.id === task.id ? { ...x, completed: !x.completed } : x)),
                    mirror: { ...prev.mirror, xp: prev.mirror.xp + (task.completed ? 0 : 10) },
                  }));
                }}
                className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-2 cursor-pointer transition ${
                  task.completed ? 'bg-emerald-500/10 border-emerald-400/30 opacity-70' : 'bg-black/40 border-white/10 hover:border-[#00F0FF]/40'
                }`}
              >
                <div className="min-w-0">
                  <div className={`text-xs font-semibold ${task.completed ? 'line-through text-slate-400' : 'text-white'}`}>
                    {task.title}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {task.category} {task.dueTime ? `· ${task.dueTime}` : ''}
                  </div>
                </div>
                <CheckCircle2 className={`w-4 h-4 shrink-0 ${task.completed ? 'text-emerald-400' : 'text-slate-600'}`} />
              </button>
            ))}
          </div>
        </div>

        {/* All Modules Quick Grid */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {quickModules.map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => setActiveView(mod.id)}
                className="glass-panel rounded-2xl p-4 text-left tactile-card flex items-center gap-3.5"
              >
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border border-white/10"
                  style={{ backgroundColor: `${mod.accent}18`, color: mod.accent }}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-display font-bold text-white text-sm truncate">{mod.title}</div>
                  <div className="text-xs text-slate-400 truncate mt-0.5">{mod.sub}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* What They Say + Have to Buy Compact Widgets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => setActiveView('what_they_say')}
          className="glass-panel rounded-2xl p-5 text-left tactile-card space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="font-display font-bold text-white text-base flex items-center gap-2">
              <MessageSquareQuote className="w-4 h-4 text-[#00F0FF]" /> What They Say to Me
            </div>
            <span className="text-xs font-mono text-[#00F0FF]">
              {(vault.whatTheySay || []).length} logs →
            </span>
          </div>
          {(vault.whatTheySay || [])[0] ? (
            <div className="p-3 rounded-xl bg-black/40 border border-white/10 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#F5B041]">
                  {vault.whatTheySay[0].personName} · {vault.whatTheySay[0].relationship}
                </span>
                <span className="text-slate-400 font-mono">{vault.whatTheySay[0].date}</span>
              </div>
              <div className="text-xs text-slate-200 line-clamp-2">“{vault.whatTheySay[0].content}”</div>
            </div>
          ) : (
            <div className="text-xs text-slate-400">
              Record spoken words, promises, and behaviors with person timelines &amp; Spruce AI insight.
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveView('have_to_buy')}
          className="glass-panel rounded-2xl p-5 text-left tactile-card space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="font-display font-bold text-white text-base flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-[#F5B041]" /> Have to Buy Roadmap
            </div>
            <span className="text-xs font-mono text-[#F5B041]">
              {(vault.haveToBuy || []).filter((i) => !i.purchased).length} active →
            </span>
          </div>
          {(() => {
            const nextBuy = (vault.haveToBuy || []).find((i) => !i.purchased);
            if (!nextBuy) {
              return (
                <div className="text-xs text-slate-400">
                  Plan short-term, monthly &amp; yearly purchases with auto-calculated savings rates.
                </div>
              );
            }
            const pct =
              nextBuy.estimatedCost > 0
                ? Math.min(100, Math.round((nextBuy.savedSoFar / nextBuy.estimatedCost) * 100))
                : 100;
            const rem = Math.max(0, nextBuy.estimatedCost - nextBuy.savedSoFar);
            return (
              <div className="p-3 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-white truncate">{nextBuy.itemName}</span>
                  <span className="font-mono text-[#00F0FF] shrink-0">
                    {rem.toLocaleString()} {nextBuy.currency} left
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#00F0FF] to-[#F5B041]"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="text-[11px] text-slate-400 flex justify-between">
                  <span>{nextBuy.targetTimeline}</span>
                  <span className="font-mono">{pct}% saved</span>
                </div>
              </div>
            );
          })()}
        </button>
      </div>

      {/* Top 4 Weakest/Strongest Subject Glance */}
      <div className="glass-panel rounded-2xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display font-bold text-white text-base flex items-center gap-2">
            <Award className="w-4 h-4 text-[#F5B041]" /> 8-Subject Semester Pulse
          </h2>
          <button type="button" onClick={() => setActiveView('school')} className="text-xs text-[#00F0FF] hover:underline cursor-pointer">
            Open Full 100% Tracker →
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {vault.subjects.map((s) => {
            const pct = s.possiblePointsSoFar > 0 ? Math.round((s.earnedPoints / s.possiblePointsSoFar) * 100) : 0;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveView('school')}
                className="p-3 rounded-xl bg-black/40 border border-white/10 hover:border-[#00F0FF]/50 text-center cursor-pointer transition"
              >
                <div className="text-[11px] font-semibold text-slate-300 truncate">{s.name}</div>
                <div className={`font-mono text-lg font-bold mt-1 ${pct >= 88 ? 'text-[#00F0FF]' : 'text-[#F5B041]'}`}>
                  {pct}%
                </div>
                <div className="text-[10px] font-mono text-slate-500">
                  {s.earnedPoints}/{s.possiblePointsSoFar}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
