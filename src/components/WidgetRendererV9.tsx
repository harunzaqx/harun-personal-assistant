import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Award,
  BookOpen,
  Clock,
  Compass,
  Droplets,
  GraduationCap,
  HeartHandshake,
  Music2,
  Palette,
  Pause,
  Play,
  Send,
  ShoppingBag,
  Sparkles,
  Sun,
  Trash2,
  Wallet,
} from 'lucide-react';
import { PinnedWidgetV9, WidgetSizeV9, WidgetSkinIdV9 } from '../types/vault';
import { WIDGET_ENGINES_V9, WIDGET_SKINS_V9 } from '../utils/widgetCatalogV9';
import { useVault } from '../context/VaultContext';
import { useMusic } from '../context/MusicContext';
import { useAI } from '../context/AIContext';
import { getNextPrayerCountdown, toEthiopianDate } from '../utils/ethiopianDate';
import { getDisciplineRank, createDefaultFeaturesV7, createDefaultFeaturesV8 } from '../data/seedData';
import { SoundFX } from '../utils/soundfx';
import { getActiveTimedLine } from '../utils/lyricsEngine';

interface WidgetRendererV9Props {
  widget: PinnedWidgetV9;
  clockNow?: Date;
  compactPreview?: boolean;
  onCycleSkin?: () => void;
  onCycleSize?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onRemove?: () => void;
}

export const WidgetRendererV9: React.FC<WidgetRendererV9Props> = ({
  widget,
  clockNow: propNow,
  compactPreview = false,
  onCycleSkin,
  onCycleSize,
  onMoveUp,
  onMoveDown,
  onRemove,
}) => {
  const { vault, metrics, updateVault, setActiveView } = useVault();
  const { currentTrack, isPlaying, togglePlayPause, currentTime, timedLyrics, lyricOffsetSec } = useMusic();
  const { sendMessageToSpruce, sending } = useAI();

  const [revealCardAnswer, setRevealCardAnswer] = useState(false);
  const [sprucePrompt, setSprucePrompt] = useState('');
  const [spruceReply, setSpruceReply] = useState('');

  const now = useMemo(() => propNow || new Date(), [propNow]);
  const todayStr = now.toISOString().slice(0, 10);
  const ethDate = useMemo(() => toEthiopianDate(now), [now]);
  const nextPrayer = useMemo(() => getNextPrayerCountdown(now), [now]);

  if (!vault) return null;

  const skin = WIDGET_SKINS_V9.find((s) => s.id === widget.skinId) || WIDGET_SKINS_V9[0];
  const engine = WIDGET_ENGINES_V9.find((e) => e.id === widget.engineId) || WIDGET_ENGINES_V9[0];

  const isPill = skin.id === 'compact_pill';
  const sizeSpanClass = compactPreview
    ? ''
    : widget.size === '2x2'
    ? 'md:col-span-2 lg:col-span-2 row-span-2'
    : widget.size === '2x1'
    ? 'md:col-span-2'
    : '';

  const renderBody = () => {
    switch (widget.engineId) {
      case 'eat_clock_calendar': {
        const eatTime = now.toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        });
        return (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: skin.accentHex }}>
              <span className="font-bold uppercase tracking-wider flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> Shashemene (EAT)
              </span>
              <span className="font-mono text-slate-300">UTC+3</span>
            </div>
            <div className="font-mono text-2xl font-extrabold tabular-nums text-white">{eatTime}</div>
            <div className="text-xs text-slate-300">{ethDate.formatted} · {now.toDateString()}</div>
          </div>
        );
      }

      case 'semester_pulse':
        return (
          <button type="button" onClick={() => setActiveView('school')} className="w-full text-left space-y-1.5 cursor-pointer">
            <div className="flex items-center justify-between text-[11px]" style={{ color: skin.accentHex }}>
              <span className="font-bold uppercase tracking-wider flex items-center gap-1">
                <GraduationCap className="w-3.5 h-3.5" /> 8-Subject Avg
              </span>
              <span className="font-mono">Rank #{vault.estimatedClassRank}</span>
            </div>
            <div className="font-mono text-2xl font-extrabold tabular-nums text-white">{metrics.semesterAvgPct}%</div>
            <div className="text-[11px] text-slate-400">
              {metrics.semesterEarned} / {metrics.semesterPossibleSoFar} pts earned · Max {metrics.maxPossibleTotal}
            </div>
          </button>
        );

      case 'subject_gpa_meter': {
        const sorted = [...vault.subjects].sort((a, b) => {
          const ap = a.possiblePointsSoFar > 0 ? a.earnedPoints / a.possiblePointsSoFar : 1;
          const bp = b.possiblePointsSoFar > 0 ? b.earnedPoints / b.possiblePointsSoFar : 1;
          return ap - bp;
        });
        const weak = sorted[0];
        const pct = weak && weak.possiblePointsSoFar > 0 ? Math.round((weak.earnedPoints / weak.possiblePointsSoFar) * 100) : 100;
        return (
          <button type="button" onClick={() => setActiveView('school')} className="w-full text-left space-y-1.5 cursor-pointer">
            <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: skin.accentHex }}>
              Priority Academic Focus
            </div>
            <div className="font-display text-lg font-extrabold text-white truncate">{weak?.name || 'All Subjects'}</div>
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="text-amber-300">{pct}% current</span>
              <span className="text-slate-400">Target {weak?.targetScore || 95}%</span>
            </div>
          </button>
        );
      }

      case 'next_exam_guard': {
        const exams = [...(vault.featuresV7?.upcomingExams || [])].sort((a, b) => a.examDate.localeCompare(b.examDate));
        const nextEx = exams[0];
        const daysLeft = nextEx
          ? Math.max(0, Math.ceil((new Date(`${nextEx.examDate}T08:00:00`).getTime() - now.getTime()) / 86400000))
          : null;
        return (
          <button type="button" onClick={() => setActiveView('school')} className="w-full text-left space-y-1.5 cursor-pointer">
            <div className="flex items-center justify-between text-[11px]" style={{ color: skin.accentHex }}>
              <span className="font-bold uppercase tracking-wider flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5" /> Exam Guard
              </span>
              {daysLeft !== null && <span className="font-mono">{daysLeft}d left</span>}
            </div>
            <div className="font-display text-base font-bold text-white truncate">
              {nextEx ? `${nextEx.subjectName}: ${nextEx.title}` : 'No exams queued yet'}
            </div>
            <div className="text-[11px] text-slate-400">
              {nextEx ? `Scheduled ${nextEx.examDate}` : 'Tap School Tracker to schedule exam targets'}
            </div>
          </button>
        );
      }

      case 'cornell_flashcard_prompt': {
        const card = vault.flashcards[0];
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px]" style={{ color: skin.accentHex }}>
              <span className="font-bold uppercase tracking-wider">Active Recall Drill</span>
              <span className="text-slate-400">{card?.subject || 'Study'}</span>
            </div>
            <div className="text-xs font-semibold text-white line-clamp-2">
              {card ? (revealCardAnswer ? card.back : card.front) : 'Create flashcards in Study Suite to drill daily.'}
            </div>
            {card && (
              <button
                type="button"
                onClick={() => {
                  SoundFX.click();
                  setRevealCardAnswer((r) => !r);
                }}
                className="min-h-[32px] px-3 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold text-white cursor-pointer"
              >
                {revealCardAnswer ? 'Show Question' : 'Reveal Answer'}
              </button>
            )}
          </div>
        );
      }

      case 'next_salah_countdown': {
        const log = vault.ibada.logs[todayStr];
        const fards = log
          ? [log.fajr.fard, log.dhuhr.fard, log.asr.fard, log.maghrib.fard, log.isha.fard].filter(Boolean).length
          : 0;
        return (
          <button type="button" onClick={() => setActiveView('ibada')} className="w-full text-left space-y-1.5 cursor-pointer">
            <div className="flex items-center justify-between text-[11px]" style={{ color: skin.accentHex }}>
              <span className="font-bold uppercase tracking-wider flex items-center gap-1">
                <Compass className="w-3.5 h-3.5" /> Next Salah
              </span>
              <span className="font-mono text-emerald-300">{fards}/5 Fard</span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-display text-xl font-extrabold text-white">{nextPrayer.next.name}</span>
              <span className="font-mono text-sm font-bold tabular-nums" style={{ color: skin.accentHex }}>
                {nextPrayer.next.time24} · in {nextPrayer.formattedCountdown}
              </span>
            </div>
          </button>
        );
      }

      case 'golden_hour_barakah': {
        const goldenDays = Object.values(vault.featuresV7?.goldenHourLogs || {}).filter((g) => g.wokeForFajr).length;
        const loggedToday = Boolean(vault.featuresV7?.goldenHourLogs?.[todayStr]?.wokeForFajr);
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px]" style={{ color: skin.accentHex }}>
              <span className="font-bold uppercase tracking-wider flex items-center gap-1">
                <Sun className="w-3.5 h-3.5" /> Golden Hour Fajr
              </span>
              <span className="font-mono">{goldenDays} days</span>
            </div>
            <button
              type="button"
              onClick={() => {
                SoundFX.chime();
                updateVault((prev) => {
                  const v7 = prev.featuresV7 || createDefaultFeaturesV7(todayStr);
                  const cur = v7.goldenHourLogs?.[todayStr];
                  const nextVal = !cur?.wokeForFajr;
                  return {
                    ...prev,
                    mirror: { ...prev.mirror, xp: prev.mirror.xp + (nextVal ? 15 : 0) },
                    featuresV7: {
                      ...v7,
                      goldenHourLogs: {
                        ...(v7.goldenHourLogs || {}),
                        [todayStr]: {
                          date: todayStr,
                          wokeForFajr: nextVal,
                          usedBeforeSunrise: nextVal,
                          activity: cur?.activity || 'Quran',
                          minutes: cur?.minutes || 30,
                        },
                      },
                    },
                  };
                });
              }}
              className={`w-full min-h-[38px] rounded-xl text-xs font-bold cursor-pointer ${
                loggedToday ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300' : 'bg-white/10 text-white'
              }`}
            >
              {loggedToday ? 'Golden Hour Logged Today ✓' : 'Check In Pre-Sunrise Fajr (+15 XP)'}
            </button>
          </div>
        );
      }

      case 'digital_tasbih_tap':
        return (
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: skin.accentHex }}>
                Digital Tasbih
              </div>
              <div className="font-mono text-2xl font-extrabold tabular-nums text-white mt-0.5">
                {vault.ibada.tasbihCount.toLocaleString()}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                SoundFX.click();
                updateVault((prev) => ({
                  ...prev,
                  ibada: { ...prev.ibada, tasbihCount: prev.ibada.tasbihCount + 1 },
                }));
              }}
              className="min-w-[56px] min-h-[44px] px-3 rounded-xl font-mono text-xs font-extrabold text-slate-950 cursor-pointer"
              style={{ backgroundColor: skin.accentHex }}
            >
              +1
            </button>
          </div>
        );

      case 'safe_to_spend_daily':
        return (
          <button type="button" onClick={() => setActiveView('finance')} className="w-full text-left space-y-1.5 cursor-pointer">
            <div className="flex items-center justify-between text-[11px]" style={{ color: skin.accentHex }}>
              <span className="font-bold uppercase tracking-wider flex items-center gap-1">
                <Wallet className="w-3.5 h-3.5" /> Safe Spend / Day
              </span>
              <span className="font-mono">{metrics.daysLeftInMonth}d left</span>
            </div>
            <div className="font-mono text-2xl font-extrabold tabular-nums text-white">
              {metrics.dailySafeToSpendEtb.toLocaleString()} <span className="text-xs font-normal text-slate-400">ETB</span>
            </div>
            <div className="text-[11px] text-slate-400">Net worth: {metrics.netWorthEtb.toLocaleString()} ETB</div>
          </button>
        );

      case 'have_to_buy_progress': {
        const nextBuy = (vault.haveToBuy || []).find((i) => !i.purchased);
        const pct =
          nextBuy && nextBuy.estimatedCost > 0
            ? Math.min(100, Math.round((nextBuy.savedSoFar / nextBuy.estimatedCost) * 100))
            : 0;
        return (
          <button type="button" onClick={() => setActiveView('have_to_buy')} className="w-full text-left space-y-2 cursor-pointer">
            <div className="flex items-center justify-between text-[11px]" style={{ color: skin.accentHex }}>
              <span className="font-bold uppercase tracking-wider flex items-center gap-1">
                <ShoppingBag className="w-3.5 h-3.5" /> Priority Purchase Goal
              </span>
              <span className="font-mono">{pct}%</span>
            </div>
            <div className="text-xs font-bold text-white truncate">{nextBuy ? nextBuy.itemName : 'All Planned Items Bought'}</div>
            {nextBuy && (
              <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full" style={{ width: `${pct}%`, backgroundColor: skin.accentHex }} />
              </div>
            )}
          </button>
        );
      }

      case 'music_lyrics_line': {
        const line = currentTrack && timedLyrics.length > 0 ? getActiveTimedLine(timedLyrics, currentTime - lyricOffsetSec) : null;
        return (
          <div className="flex items-center justify-between gap-3">
            <button type="button" onClick={() => setActiveView('music')} className="min-w-0 text-left flex-1 cursor-pointer">
              <div className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1" style={{ color: skin.accentHex }}>
                <Music2 className="w-3.5 h-3.5" /> Live Lyrics Bar
              </div>
              <div className="text-xs font-bold text-white truncate mt-1">
                {currentTrack ? currentTrack.title : 'Music Studio Standby'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {line?.text || currentTrack?.artist || 'Tap to open Pro Music Studio'}
              </div>
            </button>
            {currentTrack && (
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="min-w-[42px] min-h-[42px] rounded-xl text-slate-950 flex items-center justify-center cursor-pointer shrink-0"
                style={{ backgroundColor: skin.accentHex }}
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
            )}
          </div>
        );
      }

      case 'spruce_instant_ask':
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px]" style={{ color: skin.accentHex }}>
              <span className="font-bold uppercase tracking-wider flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" /> Spruce AI Quick Ask
              </span>
              <button type="button" onClick={() => setActiveView('ai')} className="text-[11px] underline cursor-pointer">
                Open Chat
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!sprucePrompt.trim() || sending) return;
                const q = sprucePrompt.trim();
                setSprucePrompt('');
                const rep = await sendMessageToSpruce(q);
                setSpruceReply(rep);
              }}
              className="flex gap-1.5"
            >
              <input
                type="text"
                value={sprucePrompt}
                onChange={(e) => setSprucePrompt(e.target.value)}
                placeholder="Ask Spruce..."
                className="flex-1 min-w-0 min-h-[38px] px-3 rounded-xl bg-black/45 border border-white/15 text-xs text-white"
              />
              <button
                type="submit"
                disabled={sending}
                className="min-w-[38px] min-h-[38px] rounded-xl text-slate-950 flex items-center justify-center cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: skin.accentHex }}
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
            {spruceReply && (
              <p className="text-[11px] text-slate-300 line-clamp-3 bg-black/40 p-2 rounded-xl border border-white/10">
                {spruceReply}
              </p>
            )}
          </div>
        );

      case 'hydration_counter': {
        const wPrefs = vault.featuresV7?.dashboardWidgets;
        const ml = wPrefs?.hydrationDate === todayStr ? wPrefs.hydrationMl : 0;
        return (
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1" style={{ color: skin.accentHex }}>
                <Droplets className="w-3.5 h-3.5" /> Hydration
              </div>
              <div className="font-mono text-xl font-extrabold tabular-nums text-white mt-0.5">
                {ml} <span className="text-[11px] text-slate-400 font-normal">/ 2500 ml</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                SoundFX.chime();
                updateVault((prev) => {
                  const v7 = prev.featuresV7 || createDefaultFeaturesV7(todayStr);
                  return {
                    ...prev,
                    mirror: { ...prev.mirror, xp: prev.mirror.xp + 2 },
                    featuresV7: {
                      ...v7,
                      dashboardWidgets: {
                        ...v7.dashboardWidgets,
                        hydrationDate: todayStr,
                        hydrationMl: (v7.dashboardWidgets.hydrationDate === todayStr ? v7.dashboardWidgets.hydrationMl : 0) + 250,
                      },
                    },
                  };
                });
              }}
              className="min-h-[38px] px-3 rounded-xl text-slate-950 font-bold text-xs cursor-pointer shrink-0"
              style={{ backgroundColor: skin.accentHex }}
            >
              +250ml
            </button>
          </div>
        );
      }

      case 'xp_rank_habit_ring': {
        const rank = getDisciplineRank(metrics.lifeLevel, vault.mirror.xp);
        const topChallenge = vault.featuresV8?.challenges?.[0];
        return (
          <button type="button" onClick={() => setActiveView('mirror')} className="w-full text-left space-y-2 cursor-pointer">
            <div className="flex items-center justify-between text-[11px]" style={{ color: skin.accentHex }}>
              <span className="font-bold uppercase tracking-wider flex items-center gap-1">
                <Award className="w-3.5 h-3.5" /> Rank: {rank.title}
              </span>
              <span className="font-mono">Lvl {rank.level} · {vault.mirror.xp} XP</span>
            </div>
            <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full"
                style={{ width: `${Math.min(100, Math.round((rank.xpIntoLevel / 250) * 100))}%`, backgroundColor: skin.accentHex }}
              />
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {topChallenge ? `${topChallenge.title}: ${topChallenge.checkedDays.length}/30 days` : `${rank.xpNeededForNext} XP to Level ${rank.level + 1}`}
            </div>
          </button>
        );
      }

      case 'family_care_pulse': {
        const contact = vault.featuresV8?.familyContacts?.[0];
        const daysSince = contact?.lastCheckedInDate
          ? Math.max(0, Math.floor((now.getTime() - new Date(`${contact.lastCheckedInDate}T08:00:00`).getTime()) / 86400000))
          : 0;
        return (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1" style={{ color: skin.accentHex }}>
                <HeartHandshake className="w-3.5 h-3.5" /> Honor &amp; Connect
              </div>
              <div className="text-xs font-bold text-white truncate mt-0.5">{contact?.name || 'Mother'}</div>
              <div className="text-[11px] text-slate-400">{daysSince === 0 ? 'Checked in today' : `${daysSince}d ago`}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!contact) return;
                SoundFX.chime();
                updateVault((prev) => {
                  const v8 = prev.featuresV8 || createDefaultFeaturesV8(todayStr);
                  return {
                    ...prev,
                    mirror: { ...prev.mirror, xp: prev.mirror.xp + 15 },
                    featuresV8: {
                      ...v8,
                      familyContacts: v8.familyContacts.map((fc) =>
                        fc.id === contact.id ? { ...fc, lastCheckedInDate: todayStr } : fc
                      ),
                    },
                  };
                });
              }}
              className="min-h-[36px] px-2.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[11px] font-bold cursor-pointer shrink-0"
            >
              Checked In
            </button>
          </div>
        );
      }

      default:
        return <div className="text-xs text-slate-400">{engine.title}</div>;
    }
  };

  return (
    <div
      id={`v9_widget_${widget.instanceId}`}
      className={`${isPill ? 'rounded-3xl py-3.5 px-5' : 'rounded-2xl p-4'} ${skin.cardClass} ${sizeSpanClass} transition flex flex-col justify-between gap-3`}
    >
      {renderBody()}

      {!compactPreview && (onCycleSkin || onCycleSize || onMoveUp || onMoveDown || onRemove) && (
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10 text-[10px]">
          <span className={`px-2 py-0.5 rounded-md font-semibold ${skin.badgeClass}`}>{skin.label}</span>
          <div className="flex items-center gap-1">
            {onCycleSkin && (
              <button
                type="button"
                title="Cycle Skin"
                onClick={onCycleSkin}
                className="min-w-[28px] min-h-[28px] rounded-lg bg-white/8 hover:bg-white/15 text-slate-200 flex items-center justify-center cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5" />
              </button>
            )}
            {onCycleSize && (
              <button
                type="button"
                title="Toggle Size (1x1 / 2x1 / 2x2)"
                onClick={onCycleSize}
                className="min-h-[28px] px-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-slate-200 font-mono cursor-pointer"
              >
                {widget.size}
              </button>
            )}
            {onMoveUp && (
              <button
                type="button"
                aria-label="Move widget up"
                onClick={onMoveUp}
                className="min-w-[28px] min-h-[28px] rounded-lg bg-white/8 hover:bg-white/15 text-slate-200 flex items-center justify-center cursor-pointer"
              >
                <ArrowUp className="w-3 h-3" />
              </button>
            )}
            {onMoveDown && (
              <button
                type="button"
                aria-label="Move widget down"
                onClick={onMoveDown}
                className="min-w-[28px] min-h-[28px] rounded-lg bg-white/8 hover:bg-white/15 text-slate-200 flex items-center justify-center cursor-pointer"
              >
                <ArrowDown className="w-3 h-3" />
              </button>
            )}
            {onRemove && (
              <button
                type="button"
                aria-label="Unpin widget"
                onClick={onRemove}
                className="min-w-[28px] min-h-[28px] rounded-lg bg-white/8 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export function cycleSkinId(cur: WidgetSkinIdV9): WidgetSkinIdV9 {
  const idx = WIDGET_SKINS_V9.findIndex((s) => s.id === cur);
  return WIDGET_SKINS_V9[(idx + 1) % WIDGET_SKINS_V9.length].id;
}

export function cycleWidgetSize(cur: WidgetSizeV9): WidgetSizeV9 {
  const sizes: WidgetSizeV9[] = ['1x1', '2x1', '2x2'];
  return sizes[(sizes.indexOf(cur) + 1) % sizes.length];
}
