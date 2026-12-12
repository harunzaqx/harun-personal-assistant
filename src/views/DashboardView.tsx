import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  BatteryCharging,
  BookOpen,
  CheckCircle2,
  Clock,
  Compass,
  Droplets,
  Eye,
  EyeOff,
  Film,
  Focus,
  GraduationCap,
  Layers,
  LayoutGrid,
  Lock,
  MessageSquareQuote,
  Music2,
  Pause,
  PhoneCall,
  Play,
  Plus,
  Send,
  Settings2,
  Shield,
  ShoppingBag,
  Sparkles,
  Sun,
  Target,
  Wallet,
  X,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { useAI } from '../context/AIContext';
import { useMusic } from '../context/MusicContext';
import { getNextPrayerCountdown, toEthiopianDate } from '../utils/ethiopianDate';
import { SoundFX } from '../utils/soundfx';
import {
  BUILTIN_QUOTES,
  createDefaultDailyNonNegotiables,
  createDefaultFeaturesV6,
  createDefaultFeaturesV7,
  createDefaultFeaturesV8,
  createDefaultFeaturesV9,
  DEFAULT_DASHBOARD_WIDGET_ORDER,
  getDisciplineRank,
} from '../data/seedData';
import { sanitizePlainText } from '../utils/sanitize';
import { DashboardWidgetId } from '../types/vault';
import { getActiveTimedLine } from '../utils/lyricsEngine';
import { AchievementCardModal } from '../components/AchievementCardModal';
import { DeepWorkTunnelModal } from '../components/DeepWorkTunnelModal';
import { WidgetRendererV9, cycleSkinId, cycleWidgetSize } from '../components/WidgetRendererV9';

const WIDGET_META: Record<DashboardWidgetId, { title: string; subtitle: string }> = {
  clock_weather_eth: { title: 'Clock, Weather & Dual Calendar', subtitle: 'Shashemene EAT & E.C. date' },
  next_salah_barakah: { title: 'Next Salah & Barakah', subtitle: 'Prayer countdown & Fard status' },
  top3_no_zero: { title: 'Top 3 & No-Zero Rescue Mode', subtitle: 'Non-negotiables + Minimum Viable Day' },
  school_rank_weakest: { title: '8-Subject Avg & Weakest Alert', subtitle: 'Rank & fastest point gain' },
  budget_have_to_buy: { title: 'Safe-to-Spend & Have to Buy', subtitle: 'Daily budget & next purchase' },
  spruce_quick_ask: { title: 'Spruce AI Quick-Ask', subtitle: 'Instant coach & 20s briefing' },
  music_lyrics_peek: { title: 'Now Playing & Synced Lyrics', subtitle: 'Live audio deck & karaoke line' },
  xp_self_trust_streak: { title: 'Life XP, Self-Trust & PNG Card', subtitle: 'Exportable rank achievement card' },
  daily_quote_question: { title: 'Daily Quote & Life Question', subtitle: 'Trilingual wisdom & reflection' },
  hydration_focus_pad: { title: 'Hydration +250ml & Scratchpad', subtitle: 'Water counter, focus & quick note' },
};

const MVD_HABITS = [
  { id: 'mvd_study', label: 'Read 1 Flashcard / Formula (2 min)' },
  { id: 'mvd_ibada', label: 'Pray On-Time + 33x Tasbih (3 min)' },
  { id: 'mvd_gratitude', label: 'Write 1 Honest Gratitude Line (1 min)' },
];

export const DashboardView: React.FC = () => {
  const { user, vault, metrics, setActiveView, updateVault, registerBackHandler, unregisterBackHandler } = useVault();
  const { playDailyBriefing, sendMessageToSpruce, sending } = useAI();
  const { currentTrack, isPlaying, togglePlayPause, timedLyrics, currentTime, lyricOffsetSec, localTracks, playTrack } =
    useMusic();

  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskCat, setNewTaskCat] = useState<'Study' | 'Personal' | 'Ibada' | 'Mother Care' | 'Finance'>('Study');
  const [newTaskTime, setNewTaskTime] = useState('');
  const [clockNow, setClockNow] = useState(() => new Date());
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [achievementOpen, setAchievementOpen] = useState(false);
  const [tunnelOpen, setTunnelOpen] = useState(false);
  const [spruceMiniPrompt, setSpruceMiniPrompt] = useState('');
  const [spruceMiniReply, setSpruceMiniReply] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setClockNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (tunnelOpen) {
      registerBackHandler('v8_tunnel_modal', () => setTunnelOpen(false));
    } else {
      unregisterBackHandler('v8_tunnel_modal');
    }
    return () => unregisterBackHandler('v8_tunnel_modal');
  }, [registerBackHandler, tunnelOpen, unregisterBackHandler]);

  useEffect(() => {
    if (customizerOpen) {
      registerBackHandler('v7_widget_customizer', () => setCustomizerOpen(false));
    } else {
      unregisterBackHandler('v7_widget_customizer');
    }
    return () => unregisterBackHandler('v7_widget_customizer');
  }, [customizerOpen, registerBackHandler, unregisterBackHandler]);

  useEffect(() => {
    if (achievementOpen) {
      registerBackHandler('v7_achievement_card', () => setAchievementOpen(false));
    } else {
      unregisterBackHandler('v7_achievement_card');
    }
    return () => unregisterBackHandler('v7_achievement_card');
  }, [achievementOpen, registerBackHandler, unregisterBackHandler]);

  const todayStr = clockNow.toISOString().slice(0, 10);
  const ethDate = toEthiopianDate(clockNow);
  const nextPrayer = getNextPrayerCountdown(clockNow);

  const weakestSubject = useMemo(() => {
    if (!vault || vault.subjects.length === 0) return null;
    return [...vault.subjects].sort((a, b) => {
      const pa = a.possiblePointsSoFar > 0 ? a.earnedPoints / a.possiblePointsSoFar : 1;
      const pb = b.possiblePointsSoFar > 0 ? b.earnedPoints / b.possiblePointsSoFar : 1;
      return pa - pb;
    })[0];
  }, [vault]);

  const dailyQuote = useMemo(() => {
    const allQuotes = [...(vault?.customQuotes || []), ...BUILTIN_QUOTES];
    const dayNum = Math.floor(clockNow.getTime() / 86_400_000);
    return allQuotes[dayNum % Math.max(1, allQuotes.length)];
  }, [clockNow, vault?.customQuotes]);

  if (!vault) return null;

  const f7 = vault.featuresV7 || createDefaultFeaturesV7(todayStr);
  const f8 = vault.featuresV8 || createDefaultFeaturesV8(todayStr);
  const f9 = vault.featuresV9 || createDefaultFeaturesV9();
  const rank = getDisciplineRank(metrics.lifeLevel, vault.mirror.xp);
  const hasRankLevelUp = rank.level > (f8.lastCelebratedRankLevel ?? 1);
  const storedNN = vault.featuresV6?.dailyNonNegotiables;
  const activeDailyNN =
    storedNN && storedNN.date === todayStr
      ? storedNN
      : createDefaultDailyNonNegotiables(todayStr);
  const morningLockedToday = f8.morningLockDate === todayStr || activeDailyNN.lockedIn;
  const widgetPrefs = f7.dashboardWidgets || createDefaultFeaturesV7(todayStr).dashboardWidgets;
  const orderedWidgetIds = (widgetPrefs.order.length ? widgetPrefs.order : DEFAULT_DASHBOARD_WIDGET_ORDER).filter((id) =>
    widgetPrefs.visibleIds.includes(id)
  );
  const nnCompletedCount = activeDailyNN.items.filter((i) => i.done).length;
  const nnProgressPct = Math.round((nnCompletedCount / Math.max(1, activeDailyNN.items.length)) * 100);

  const isMvdActiveToday = widgetPrefs.minimumViableDayDate === todayStr;
  const mvdChecks = isMvdActiveToday ? widgetPrefs.minimumViableChecks || {} : {};
  const mvdDoneCount = MVD_HABITS.filter((h) => mvdChecks[h.id]).length;

  const hydrationMl = widgetPrefs.hydrationDate === todayStr ? widgetPrefs.hydrationMl || 0 : 0;

  const todayDistractionLogs = (f7.distractionLogs || []).filter((d) => d.date === todayStr);
  const deepStudyTodayMin = todayDistractionLogs.reduce((s, d) => s + d.deepStudyMin, 0);
  const distractionTodayMin = todayDistractionLogs.reduce((s, d) => s + d.distractionMin, 0);

  const todaySalahLog = vault.ibada.logs[todayStr];
  const fardDoneToday = todaySalahLog
    ? (['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const).filter((k) => todaySalahLog[k]?.fard).length
    : 0;
  const goldenHourDays = Object.values(f7.goldenHourLogs || {}).filter((g) => g.wokeForFajr && g.usedBeforeSunrise).length;

  const mutateDailyNN = (
    updater: (cur: ReturnType<typeof createDefaultDailyNonNegotiables>) => ReturnType<typeof createDefaultDailyNonNegotiables>,
    xpBonus = 0
  ) => {
    updateVault((prev) => {
      const f6 = prev.featuresV6 || createDefaultFeaturesV6(todayStr);
      const base =
        f6.dailyNonNegotiables && f6.dailyNonNegotiables.date === todayStr
          ? f6.dailyNonNegotiables
          : createDefaultDailyNonNegotiables(todayStr);
      return {
        ...prev,
        mirror: xpBonus > 0 ? { ...prev.mirror, xp: prev.mirror.xp + xpBonus } : prev.mirror,
        featuresV6: {
          ...f6,
          dailyNonNegotiables: updater(base),
        },
      };
    });
  };

  const mutateWidgetPrefs = (
    updater: (cur: ReturnType<typeof createDefaultFeaturesV7>['dashboardWidgets']) => ReturnType<typeof createDefaultFeaturesV7>['dashboardWidgets'],
    xpBonus = 0
  ) => {
    updateVault((prev) => {
      const curF7 = prev.featuresV7 || createDefaultFeaturesV7(todayStr);
      return {
        ...prev,
        mirror: xpBonus > 0 ? { ...prev.mirror, xp: prev.mirror.xp + xpBonus } : prev.mirror,
        featuresV7: {
          ...curF7,
          dashboardWidgets: updater(curF7.dashboardWidgets),
        },
      };
    });
  };

  const toggleWidgetVisibility = (id: DashboardWidgetId) => {
    SoundFX.click();
    mutateWidgetPrefs((cur) => {
      const exists = cur.visibleIds.includes(id);
      return {
        ...cur,
        visibleIds: exists ? cur.visibleIds.filter((x) => x !== id) : [...cur.visibleIds, id],
      };
    });
  };

  const moveWidgetOrder = (id: DashboardWidgetId, dir: -1 | 1) => {
    SoundFX.click();
    mutateWidgetPrefs((cur) => {
      const list = [...(cur.order.length ? cur.order : DEFAULT_DASHBOARD_WIDGET_ORDER)];
      const idx = list.indexOf(id);
      if (idx < 0) return cur;
      const target = idx + dir;
      if (target < 0 || target >= list.length) return cur;
      [list[idx], list[target]] = [list[target], list[idx]];
      return { ...cur, order: list };
    });
  };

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

  const activeLyricLine =
    currentTrack && timedLyrics.length > 0
      ? getActiveTimedLine(timedLyrics, currentTime - lyricOffsetSec)
      : null;

  const shashemeneClock = clockNow.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  const hourNow = clockNow.getHours();
  const shashemeneTemp = hourNow >= 6 && hourNow <= 17 ? '23°C Clear' : '15°C Cool Night';
  const nextBuy = (vault.haveToBuy || []).find((i) => !i.purchased);
  const firstLifeQ = vault.lifeQuestions[0];

  const renderWidget = (id: DashboardWidgetId) => {
    switch (id) {
      case 'clock_weather_eth':
        return (
          <div key={id} id="v7_widget_clock_weather_eth" className="glass-panel rounded-2xl p-4 space-y-2 border border-[#00F0FF]/20">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#00F0FF] flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> Shashemene Live (EAT)
              </span>
              <span className="text-[11px] text-[#F5B041] flex items-center gap-1 font-medium">
                <Sun className="w-3.5 h-3.5" /> {shashemeneTemp}
              </span>
            </div>
            <div className="font-mono text-2xl font-extrabold text-white tabular-nums">{shashemeneClock}</div>
            <div className="text-xs text-slate-300">{ethDate.formatted}</div>
            <div className="text-[11px] text-slate-400">{clockNow.toDateString()}</div>
          </div>
        );

      case 'next_salah_barakah':
        return (
          <button
            key={id}
            id="v7_widget_next_salah_barakah"
            type="button"
            onClick={() => setActiveView('ibada')}
            className="glass-panel rounded-2xl p-4 text-left tactile-card space-y-2 border border-[#F5B041]/25 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#F5B041]">
                Next Salah &amp; Barakah
              </span>
              <span className="font-mono text-xs text-emerald-300 font-bold">{fardDoneToday}/5 Fard</span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <div className="font-display text-xl font-extrabold text-white">{nextPrayer.next.name}</div>
              <div className="font-mono text-sm font-bold text-[#00F0FF] tabular-nums">
                {nextPrayer.next.time24} ({nextPrayer.formattedCountdown})
              </div>
            </div>
            <div className="text-[11px] text-slate-400">
              Golden Hour Fajr days: <span className="font-mono text-[#F5B041]">{goldenHourDays}</span> · Consistency {metrics.salahConsistencyPct}%
            </div>
          </button>
        );

      case 'school_rank_weakest': {
        const weakPct = weakestSubject && weakestSubject.possiblePointsSoFar > 0
          ? Math.round((weakestSubject.earnedPoints / weakestSubject.possiblePointsSoFar) * 100)
          : 0;
        return (
          <button
            key={id}
            id="v7_widget_school_rank_weakest"
            type="button"
            onClick={() => setActiveView('school')}
            className="glass-panel rounded-2xl p-4 text-left tactile-card space-y-2 border border-[#00F0FF]/25 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#00F0FF]">
                8-Subject Rank Pulse
              </span>
              <span className="font-mono text-xs font-bold text-[#F5B041]">
                Rank #{vault.estimatedClassRank}/{vault.classSize}
              </span>
            </div>
            <div className="font-mono text-2xl font-extrabold text-white tabular-nums">
              {metrics.semesterAvgPct}% <span className="text-xs font-normal text-slate-400">avg</span>
            </div>
            {weakestSubject && (
              <div className="text-[11px] text-amber-200 truncate">
                Priority Focus: <strong className="text-white">{weakestSubject.name}</strong> ({weakPct}% · Target {weakestSubject.targetScore}%)
              </div>
            )}
          </button>
        );
      }

      case 'budget_have_to_buy': {
        const nextPct = nextBuy && nextBuy.estimatedCost > 0
          ? Math.min(100, Math.round((nextBuy.savedSoFar / nextBuy.estimatedCost) * 100))
          : 0;
        return (
          <div key={id} id="v7_widget_budget_have_to_buy" className="glass-panel rounded-2xl p-4 space-y-2 border border-emerald-400/25">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                Safe Spend &amp; Purchase Plan
              </span>
              <button
                type="button"
                onClick={() => setActiveView('finance')}
                className="text-[11px] text-[#00F0FF] hover:underline cursor-pointer"
              >
                Budget →
              </button>
            </div>
            <div className="font-mono text-2xl font-extrabold text-white tabular-nums">
              {metrics.dailySafeToSpendEtb} <span className="text-xs font-normal text-slate-400">ETB / day</span>
            </div>
            {nextBuy ? (
              <button
                type="button"
                onClick={() => setActiveView('have_to_buy')}
                className="w-full text-left space-y-1 cursor-pointer"
              >
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span className="truncate">{nextBuy.itemName}</span>
                  <span className="font-mono text-[#F5B041] shrink-0">{nextPct}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-[#10B981] to-[#F5B041]" style={{ width: `${nextPct}%` }} />
                </div>
              </button>
            ) : (
              <div className="text-[11px] text-slate-400">Remaining budget: {metrics.remainingBudgetEtb.toLocaleString()} ETB</div>
            )}
          </div>
        );
      }

      case 'spruce_quick_ask':
        return (
          <div key={id} id="v7_widget_spruce_quick_ask" className="glass-panel rounded-2xl p-4 space-y-2.5 border border-[#00F0FF]/25">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#00F0FF] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" /> Spruce AI Quick-Ask
              </span>
              <button
                type="button"
                onClick={() => setActiveView('ai')}
                className="text-[11px] text-slate-300 hover:text-white cursor-pointer"
              >
                Full Chat →
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!spruceMiniPrompt.trim() || sending) return;
                const q = spruceMiniPrompt.trim();
                setSpruceMiniPrompt('');
                const rep = await sendMessageToSpruce(q);
                setSpruceMiniReply(rep);
              }}
              className="flex gap-1.5"
            >
              <input
                type="text"
                value={spruceMiniPrompt}
                onChange={(e) => setSpruceMiniPrompt(e.target.value)}
                placeholder="Ask Spruce anything..."
                className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
              <button
                type="submit"
                disabled={sending}
                aria-label="Send to Spruce"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-[#00F0FF] text-slate-950 flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
            {spruceMiniReply && (
              <p className="text-[11px] text-slate-300 line-clamp-2 bg-black/40 p-2 rounded-xl border border-white/10">
                {spruceMiniReply}
              </p>
            )}
          </div>
        );

      case 'music_lyrics_peek':
        return (
          <div key={id} id="v7_widget_music_lyrics_peek" className="glass-panel rounded-2xl p-4 space-y-2.5 border border-[#00F0FF]/25">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#00F0FF] flex items-center gap-1.5">
                <Music2 className="w-3.5 h-3.5" /> Now Playing &amp; Lyrics
              </span>
              <button
                type="button"
                onClick={() => setActiveView('music')}
                className="text-[11px] text-[#F5B041] hover:underline cursor-pointer"
              >
                Music Studio →
              </button>
            </div>
            {currentTrack ? (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">{currentTrack.title}</div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {activeLyricLine?.text || currentTrack.artist}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={togglePlayPause}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-[#00F0FF] text-slate-950 flex items-center justify-center cursor-pointer shrink-0"
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs text-slate-400">
                  {localTracks.length > 0 ? `${localTracks.length} offline song(s) ready` : 'No active track playing'}
                </div>
                {localTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => playTrack(localTracks[0], localTracks)}
                    className="min-h-[40px] px-3 rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF] text-xs font-semibold cursor-pointer"
                  >
                    Play Offline
                  </button>
                )}
              </div>
            )}
          </div>
        );

      case 'xp_self_trust_streak':
        return (
          <div key={id} id="v7_widget_xp_self_trust" className="glass-panel rounded-2xl p-4 space-y-2.5 border border-[#F5B041]/30">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#F5B041] flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5" /> Level {metrics.lifeLevel} &amp; Self-Trust
              </span>
              <span className="font-mono text-xs text-emerald-300">{vault.trophyIds.length} Trophies</span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <div className="font-mono text-2xl font-extrabold text-white tabular-nums">
                {vault.mirror.xp.toLocaleString()} <span className="text-xs text-slate-400 font-normal">XP</span>
              </div>
              <div className="font-mono text-xs text-[#00F0FF]">{metrics.selfTrustPct}% Kept</div>
            </div>
            <button
              type="button"
              id="v7_open_achievement_card_btn"
              onClick={() => {
                SoundFX.click();
                setAchievementOpen(true);
              }}
              className="w-full min-h-[40px] px-3 rounded-xl bg-gradient-to-r from-[#F5B041]/25 to-[#00F0FF]/20 border border-[#F5B041]/40 text-xs font-bold text-white cursor-pointer hover:brightness-110 transition"
            >
              Generate Shareable Achievement PNG
            </button>
          </div>
        );

      case 'daily_quote_question':
        return (
          <button
            key={id}
            id="v7_widget_daily_quote"
            type="button"
            onClick={() => setActiveView('discovery')}
            className="glass-panel rounded-2xl p-4 text-left tactile-card space-y-2 border border-white/15 cursor-pointer"
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#F5B041]">
              Daily Wisdom ({dailyQuote?.lang.toUpperCase() || 'EN'})
            </div>
            <p className="text-xs text-white font-medium line-clamp-2">“{dailyQuote?.text}”</p>
            <div className="text-[11px] text-slate-400 truncate">
              {firstLifeQ ? `Reflect: ${firstLifeQ.question}` : dailyQuote?.author}
            </div>
          </button>
        );

      case 'hydration_focus_pad':
        return (
          <div key={id} id="v7_widget_hydration_focus_pad" className="glass-panel rounded-2xl p-4 space-y-2.5 border border-emerald-400/25">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                <Droplets className="w-3.5 h-3.5" /> Hydration &amp; Focus Pad
              </span>
              <span className="font-mono text-[11px] text-slate-300">
                Deep {deepStudyTodayMin}m · Dist {distractionTodayMin}m
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="font-mono text-lg font-extrabold text-[#00F0FF] tabular-nums">
                {hydrationMl} <span className="text-xs text-slate-400 font-normal">/ 2500 ml</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    SoundFX.chime();
                    mutateWidgetPrefs(
                      (cur) => ({
                        ...cur,
                        hydrationDate: todayStr,
                        hydrationMl: (cur.hydrationDate === todayStr ? cur.hydrationMl : 0) + 250,
                      }),
                      2
                    );
                  }}
                  className="min-h-[38px] px-3 rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF] font-bold text-xs cursor-pointer"
                >
                  +250 ml
                </button>
                {hydrationMl > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      mutateWidgetPrefs((cur) => ({ ...cur, hydrationDate: todayStr, hydrationMl: 0 }))
                    }
                    className="min-h-[38px] px-2.5 rounded-xl bg-white/5 text-[11px] text-slate-400 cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
            <input
              type="text"
              value={widgetPrefs.scratchpad || ''}
              onChange={(e) => {
                const val = sanitizePlainText(e.target.value, 240);
                mutateWidgetPrefs((cur) => ({ ...cur, scratchpad: val }));
              }}
              placeholder="Quick scratchpad note (auto-encrypted)..."
              className="w-full min-h-[38px] px-3 rounded-xl bg-black/45 border border-white/10 text-xs text-white"
            />
          </div>
        );

      case 'top3_no_zero':
        return (
          <div key={id} id="v7_widget_top3_no_zero" className="md:col-span-2 lg:col-span-3 glass-panel rounded-2xl p-5 border border-[#F5B041]/25 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display font-bold text-white text-base flex items-center gap-2">
                  <Target className="w-4 h-4 text-[#F5B041] shrink-0" />
                  Today’s Top 3 Non-Negotiables ({todayStr})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Lock in your 3 highest-leverage outcomes — or switch to No-Zero-Day Rescue Mode if exhausted or unwell.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  id="v7_mvd_toggle_btn"
                  onClick={() => {
                    SoundFX.click();
                    mutateWidgetPrefs((cur) => ({
                      ...cur,
                      minimumViableDayDate: cur.minimumViableDayDate === todayStr ? '' : todayStr,
                      minimumViableChecks: cur.minimumViableDayDate === todayStr ? {} : cur.minimumViableChecks,
                    }));
                  }}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border transition ${
                    isMvdActiveToday
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                      : 'bg-white/5 border-white/15 text-slate-300 hover:text-white'
                  }`}
                >
                  <BatteryCharging className="w-4 h-4 shrink-0" />
                  {isMvdActiveToday ? 'No-Zero Rescue Active' : 'Activate Minimum Viable Day'}
                </button>
                <span className="font-mono text-xs font-bold text-[#00F0FF]">
                  {isMvdActiveToday ? `${mvdDoneCount}/3 Micro` : `${nnCompletedCount}/3 Conquered`}
                </span>
                <button
                  type="button"
                  id="v8_top3_lock_in"
                  onClick={() => {
                    SoundFX.chime();
                    const alreadyRewarded = f8.morningLockDate === todayStr;
                    const lockStamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                    updateVault((prev) => {
                      const prevF6 = prev.featuresV6 || createDefaultFeaturesV6(todayStr);
                      const prevNN =
                        prevF6.dailyNonNegotiables && prevF6.dailyNonNegotiables.date === todayStr
                          ? prevF6.dailyNonNegotiables
                          : createDefaultDailyNonNegotiables(todayStr);
                      const prevF8 = prev.featuresV8 || createDefaultFeaturesV8(todayStr);
                      return {
                        ...prev,
                        mirror: {
                          ...prev.mirror,
                          xp: prev.mirror.xp + (alreadyRewarded ? 0 : 25),
                        },
                        featuresV6: {
                          ...prevF6,
                          dailyNonNegotiables: { ...prevNN, lockedIn: !prevNN.lockedIn },
                        },
                        featuresV8: {
                          ...prevF8,
                          morningLockDate: todayStr,
                          morningLockedAt: prevF8.morningLockedAt || lockStamp,
                        },
                      };
                    });
                  }}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                    morningLockedToday
                      ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                      : 'bg-[#F5B041] text-slate-950'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  {morningLockedToday
                    ? `Locked In${f8.morningLockedAt ? ` (${f8.morningLockedAt})` : ''}`
                    : 'Lock In My Top 3 (+25 XP)'}
                </button>
              </div>
            </div>

            {isMvdActiveToday ? (
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-400/35 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-emerald-300">
                    No-Zero-Day Rescue Mode: Keep your discipline streak alive with 3 tiny wins (2–5 min each).
                  </span>
                  <span className="font-mono text-emerald-200">{mvdDoneCount} / 3 Saved</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {MVD_HABITS.map((hb) => {
                    const checked = Boolean(mvdChecks[hb.id]);
                    return (
                      <button
                        key={hb.id}
                        type="button"
                        onClick={() => {
                          SoundFX.chime();
                          mutateWidgetPrefs(
                            (cur) => ({
                              ...cur,
                              minimumViableDayDate: todayStr,
                              minimumViableChecks: {
                                ...(cur.minimumViableChecks || {}),
                                [hb.id]: !checked,
                              },
                            }),
                            checked ? 0 : 5
                          );
                        }}
                        className={`min-h-[48px] p-3 rounded-xl border text-left flex items-center justify-between gap-2 cursor-pointer transition ${
                          checked
                            ? 'bg-emerald-500/20 border-emerald-400/50 text-white'
                            : 'bg-black/45 border-white/10 text-slate-300'
                        }`}
                      >
                        <span className="text-xs font-semibold">{hb.label}</span>
                        <CheckCircle2 className={`w-4 h-4 shrink-0 ${checked ? 'text-emerald-300' : 'text-slate-600'}`} />
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-[#00F0FF] via-[#F5B041] to-emerald-400 transition-all duration-300"
                    style={{ width: `${nnProgressPct}%` }}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {activeDailyNN.items.map((item) => (
                    <div
                      key={item.id}
                      className={`p-3 rounded-xl border transition space-y-2 ${
                        item.done
                          ? 'bg-emerald-500/12 border-emerald-400/40'
                          : 'bg-black/45 border-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#00F0FF]">
                          {item.slot}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            SoundFX.chime();
                            mutateDailyNN(
                              (cur) => ({
                                ...cur,
                                items: cur.items.map((x) => (x.id === item.id ? { ...x, done: !x.done } : x)),
                              }),
                              item.done ? 0 : 15
                            );
                          }}
                          aria-label={`Mark ${item.slot} complete`}
                          className={`min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center cursor-pointer transition ${
                            item.done
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-white/10 text-slate-400 hover:text-white'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={item.text}
                        onChange={(e) => {
                          const val = sanitizePlainText(e.target.value, 140);
                          mutateDailyNN((cur) => ({
                            ...cur,
                            items: cur.items.map((x) => (x.id === item.id ? { ...x, text: val } : x)),
                          }));
                        }}
                        placeholder={`Set ${item.slot} goal...`}
                        className={`w-full bg-transparent border-b border-white/10 pb-1 text-xs focus:outline-none focus:border-[#00F0FF] ${
                          item.done ? 'line-through text-slate-400' : 'text-white font-medium'
                        }`}
                      />
                    </div>
                  ))}
                </div>

                {nnCompletedCount === 3 && (
                  <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs font-semibold text-emerald-300 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 shrink-0" />
                    All 3 Non-Negotiables Conquered Today! Alhamdulillah — discipline compounded.
                  </div>
                )}
              </>
            )}
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="space-y-6 pb-24">
      {/* Executive Manager Daily Briefing Banner */}
      <div className="glass-panel rounded-3xl p-6 border border-[#00F0FF]/25 bg-gradient-to-br from-[#00F0FF]/10 via-transparent to-[#F5B041]/10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-[#00F0FF]">
            {clockNow.toDateString()} · {ethDate.formatted} · Shashemene (UTC+3)
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            Assalamu Alaikum, {user?.fullName || 'Harun'}
          </h1>
          <p className="text-sm text-slate-300 max-w-2xl">
            Executive Briefing: {metrics.requiredDailyStudyHours}h daily study target across 8 subjects ·{' '}
            {metrics.dailySafeToSpendEtb} ETB safe spend today · {nextPrayer.next.name} Salah at {nextPrayer.next.time24} ·{' '}
            <strong className="text-[#F5B041]">Rank: {rank.title} (Lvl {rank.level})</strong>.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5 shrink-0">
          <button
            type="button"
            onClick={playDailyBriefing}
            className="min-h-[48px] px-5 rounded-2xl bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer hover:opacity-95 transition"
          >
            <PhoneCall className="w-4 h-4" />
            Play 20s Audio Briefing (Spruce)
          </button>
          <button
            type="button"
            id="v8_open_tunnel_btn"
            onClick={() => {
              SoundFX.click();
              setTunnelOpen(true);
            }}
            className="min-h-[48px] px-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Focus className="w-4 h-4" /> Deep Work Tunnel
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.click();
              setAchievementOpen(true);
            }}
            className="min-h-[48px] px-4 rounded-2xl bg-[#F5B041]/15 border border-[#F5B041]/40 text-[#F5B041] font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Award className="w-4 h-4" /> Rank Card PNG
          </button>
        </div>
      </div>

      {/* Discipline Rank Level-Up Milestone Banner */}
      {hasRankLevelUp && (
        <div
          id="v8_rank_level_banner"
          className="glass-panel rounded-2xl p-4 border border-[#F5B041]/50 bg-gradient-to-r from-[#F5B041]/20 via-[#00F0FF]/10 to-emerald-500/15 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <Award className="w-6 h-6 text-[#F5B041] shrink-0" />
            <div>
              <div className="font-display font-extrabold text-sm text-white">
                Level Up Reached: Level {rank.level} — {rank.title}!
              </div>
              <div className="text-xs text-slate-300">
                {vault.mirror.xp.toLocaleString()} XP earned · Next rank ({rank.nextRankTitle}) unlocks at Level {rank.nextRankLevel}.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              SoundFX.chime();
              updateVault((prev) => {
                const cur8 = prev.featuresV8 || createDefaultFeaturesV8(todayStr);
                return { ...prev, featuresV8: { ...cur8, lastCelebratedRankLevel: rank.level } };
              });
            }}
            className="min-h-[38px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
          >
            Acknowledge Milestone
          </button>
        </div>
      )}

      {/* Salah Conflict Warning + 1-Click Shift to Free Slot */}
      {metrics.salahConflicts.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-400/40 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveView('ibada')}
            className="flex items-center gap-2.5 text-left flex-1 min-w-[220px] cursor-pointer"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>Salah Conflict Alert:</strong> {metrics.salahConflicts[0].taskTitle} ({metrics.salahConflicts[0].taskTime}) overlaps{' '}
              {metrics.salahConflicts[0].prayerName} ({metrics.salahConflicts[0].prayerTime}).
            </span>
          </button>
          <button
            type="button"
            id="v8_shift_conflict_btn"
            onClick={() => {
              const conflict = metrics.salahConflicts[0];
              SoundFX.chime();
              updateVault((prev) => ({
                ...prev,
                mirror: { ...prev.mirror, xp: prev.mirror.xp + 5 },
                tasks: prev.tasks.map((t) =>
                  t.id === conflict.taskId ? { ...t, dueTime: conflict.suggestedSlotTime } : t
                ),
              }));
            }}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            Shift to Next Free Slot ({metrics.salahConflicts[0].suggestedSlotTime})
          </button>
        </div>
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

      {/* V9 Pinned Home-Screen Widgets Studio Deck */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold uppercase tracking-wider text-[#00F0FF] flex items-center gap-1.5">
            <LayoutGrid className="w-4 h-4" /> Home-Screen Studio Widgets ({f9.pinnedWidgets.length} Pinned)
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              id="v9_open_widgets_studio_btn"
              onClick={() => setActiveView('widgets_studio')}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#00F0FF]/15 hover:bg-[#00F0FF]/25 border border-[#00F0FF]/40 text-[#00F0FF] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Widget (120 Styles)
            </button>
            <button
              type="button"
              onClick={() => setActiveView('brand_collection')}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#F5B041]/15 hover:bg-[#F5B041]/25 border border-[#F5B041]/40 text-[#F5B041] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" /> Brand Collection
            </button>
          </div>
        </div>

        <div id="v9_pinned_widgets_grid" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {f9.pinnedWidgets.map((pw, idx) => (
            <WidgetRendererV9
              key={pw.instanceId}
              widget={pw}
              clockNow={clockNow}
              onCycleSkin={() => {
                SoundFX.click();
                updateVault((prev) => {
                  const cur9 = prev.featuresV9 || createDefaultFeaturesV9();
                  return {
                    ...prev,
                    featuresV9: {
                      ...cur9,
                      pinnedWidgets: cur9.pinnedWidgets.map((x) =>
                        x.instanceId === pw.instanceId ? { ...x, skinId: cycleSkinId(x.skinId) } : x
                      ),
                    },
                  };
                });
              }}
              onCycleSize={() => {
                SoundFX.click();
                updateVault((prev) => {
                  const cur9 = prev.featuresV9 || createDefaultFeaturesV9();
                  return {
                    ...prev,
                    featuresV9: {
                      ...cur9,
                      pinnedWidgets: cur9.pinnedWidgets.map((x) =>
                        x.instanceId === pw.instanceId ? { ...x, size: cycleWidgetSize(x.size) } : x
                      ),
                    },
                  };
                });
              }}
              onMoveUp={
                idx > 0
                  ? () => {
                      updateVault((prev) => {
                        const cur9 = prev.featuresV9 || createDefaultFeaturesV9();
                        const list = [...cur9.pinnedWidgets];
                        [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
                        return { ...prev, featuresV9: { ...cur9, pinnedWidgets: list } };
                      });
                    }
                  : undefined
              }
              onMoveDown={
                idx < f9.pinnedWidgets.length - 1
                  ? () => {
                      updateVault((prev) => {
                        const cur9 = prev.featuresV9 || createDefaultFeaturesV9();
                        const list = [...cur9.pinnedWidgets];
                        [list[idx], list[idx + 1]] = [list[idx + 1], list[idx]];
                        return { ...prev, featuresV9: { ...cur9, pinnedWidgets: list } };
                      });
                    }
                  : undefined
              }
              onRemove={() => {
                SoundFX.click();
                updateVault((prev) => {
                  const cur9 = prev.featuresV9 || createDefaultFeaturesV9();
                  return {
                    ...prev,
                    featuresV9: {
                      ...cur9,
                      pinnedWidgets: cur9.pinnedWidgets.filter((x) => x.instanceId !== pw.instanceId),
                    },
                  };
                });
              }}
            />
          ))}
        </div>
      </div>

      {/* Customizable 10-Widget Control Strip + Grid */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Interactive Command Widgets ({orderedWidgetIds.length}/10 Active)
          </div>
          <button
            type="button"
            id="v7_customize_widgets_btn"
            onClick={() => {
              SoundFX.click();
              setCustomizerOpen(true);
            }}
            className="min-h-[40px] px-3.5 rounded-xl bg-white/8 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Settings2 className="w-4 h-4 text-[#00F0FF]" /> Customize Widgets
          </button>
        </div>

        <div id="v7_widgets_grid" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {orderedWidgetIds.map((wid) => renderWidget(wid))}
        </div>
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

      {/* 8-Subject Semester Pulse */}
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

      {/* CUSTOMIZE WIDGETS DRAWER MODAL */}
      {customizerOpen && (
        <div
          id="v7_widget_customizer_modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="v7_customizer_title"
          className="auth-modal-overlay"
        >
          <div className="auth-card glass-panel rounded-3xl p-5 sm:p-6 shadow-2xl border border-[#00F0FF]/35 max-w-lg max-h-[86vh] flex flex-col">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 id="v7_customizer_title" className="font-display text-lg font-bold text-white flex items-center gap-2">
                  <Settings2 className="w-5 h-5 text-[#00F0FF]" /> Customize Dashboard Widgets
                </h2>
                <p className="text-xs text-slate-400">
                  Show, hide, or reorder any of your 10 Command Center widgets.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizerOpen(false)}
                aria-label="Close widget customizer"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 overflow-y-auto pr-1 flex-1">
              {(widgetPrefs.order.length ? widgetPrefs.order : DEFAULT_DASHBOARD_WIDGET_ORDER).map((wid, idx, arr) => {
                const visible = widgetPrefs.visibleIds.includes(wid);
                const meta = WIDGET_META[wid];
                return (
                  <div
                    key={wid}
                    className={`p-3 rounded-2xl border flex items-center justify-between gap-2 ${
                      visible ? 'bg-black/45 border-white/15' : 'bg-black/25 border-white/5 opacity-60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{meta.title}</div>
                      <div className="text-[11px] text-slate-400 truncate">{meta.subtitle}</div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveWidgetOrder(wid, -1)}
                        aria-label="Move widget up"
                        className="min-w-[36px] min-h-[36px] rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === arr.length - 1}
                        onClick={() => moveWidgetOrder(wid, 1)}
                        aria-label="Move widget down"
                        className="min-w-[36px] min-h-[36px] rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleWidgetVisibility(wid)}
                        aria-label={visible ? 'Hide widget' : 'Show widget'}
                        className={`min-w-[40px] min-h-[36px] rounded-lg flex items-center justify-center cursor-pointer ${
                          visible ? 'bg-[#00F0FF]/15 text-[#00F0FF]' : 'bg-white/5 text-slate-400'
                        }`}
                      >
                        {visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-4 mt-3 border-t border-white/10 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  SoundFX.click();
                  mutateWidgetPrefs((cur) => ({
                    ...cur,
                    order: [...DEFAULT_DASHBOARD_WIDGET_ORDER],
                    visibleIds: [...DEFAULT_DASHBOARD_WIDGET_ORDER],
                  }));
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-white/10 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                Reset Defaults
              </button>
              <button
                type="button"
                onClick={() => setCustomizerOpen(false)}
                className="min-h-[40px] px-5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <AchievementCardModal open={achievementOpen} onClose={() => setAchievementOpen(false)} />
      <DeepWorkTunnelModal open={tunnelOpen} onClose={() => setTunnelOpen(false)} />
    </div>
  );
};
