import React, { useEffect, useState } from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, Clock, Compass, HeartHandshake, Moon, Sparkles, Sun } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { getNextPrayerCountdown, getShashemenePrayerTimes } from '../utils/ethiopianDate';
import { SoundFX } from '../utils/soundfx';
import { createDefaultFeaturesV7 } from '../data/seedData';

const TASBIH_PRESETS = [
  'SubhanAllah (33x)',
  'Alhamdulillah (33x)',
  'Allahu Akbar (34x)',
  'Astaghfirullah (100x)',
  'La ilaha illAllah (100x)',
];

export const IbadaView: React.FC = () => {
  const { vault, updateVault, metrics } = useVault();
  const [now, setNow] = useState(new Date());
  const [surah, setSurah] = useState('');
  const [ayah, setAyah] = useState('');
  const [juz, setJuz] = useState(1);
  const [pages, setPages] = useState(2);
  const [hifzStatus, setHifzStatus] = useState<'New' | 'Revising' | 'Strong'>('Revising');
  const [sadAmt, setSadAmt] = useState(50);
  const [sadNote, setSadNote] = useState('');

  // Pomodoro + Salah Study Break Scheduler
  const [pomoMin, setPomoMin] = useState(25);
  const [pomoActive, setPomoActive] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

  if (!vault) return null;

  const today = now.toISOString().slice(0, 10);
  const prayerTimes = getShashemenePrayerTimes(now);
  const nextPrayer = getNextPrayerCountdown(now);
  const todayLog = vault.ibada.logs[today] || {
    date: today,
    fajr: { fard: false, sunnah: false, jamaah: false },
    dhuhr: { fard: false, sunnah: false, jamaah: false },
    asr: { fard: false, sunnah: false, jamaah: false },
    maghrib: { fard: false, sunnah: false, jamaah: false },
    isha: { fard: false, sunnah: false, jamaah: false },
    jumuahCompleted: false,
    fasting: false,
  };

  const togglePrayerField = (
    p: 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha',
    field: 'fard' | 'sunnah' | 'jamaah'
  ) => {
    SoundFX.chime();
    updateVault((prev) => {
      const cur = prev.ibada.logs[today] || todayLog;
      const nextVal = !cur[p][field];
      const updated = { ...cur, [p]: { ...cur[p], [field]: nextVal } };
      const xpGain = nextVal ? (field === 'fard' ? 20 : 10) : 0;
      return {
        ...prev,
        ibada: { ...prev.ibada, logs: { ...prev.ibada.logs, [today]: updated } },
        mirror: { ...prev.mirror, xp: prev.mirror.xp + xpGain },
      };
    });
  };

  const tapTasbih = () => {
    SoundFX.tasbih();
    updateVault((prev) => ({
      ...prev,
      ibada: { ...prev.ibada, tasbihCount: prev.ibada.tasbihCount + 1 },
      mirror: { ...prev.mirror, xp: prev.mirror.xp + 1 },
    }));
  };

  const juzPct = Math.round((vault.ibada.juzCompleted.length / 30) * 100);
  const juzStroke = 251 - (251 * juzPct) / 100;

  return (
    <div className="space-y-6 pb-24">
      {/* Shashemene Prayer Hero Banner */}
      <div className="glass-panel rounded-3xl p-6 border border-[#F5B041]/30 bg-gradient-to-br from-[#F5B041]/10 via-transparent to-emerald-500/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold text-[#F5B041] flex items-center gap-1.5">
            <Compass className="w-4 h-4" /> Shashemene, Ethiopia (EAT UTC+3)
          </div>
          <h1 className="font-display text-2xl font-bold text-white mt-1">Ibada & Spiritual Sanctuary</h1>
          <p className="text-sm text-slate-300 mt-0.5">
            Next Salah: <strong className="text-[#00F0FF]">{nextPrayer.next.name}</strong> at{' '}
            <span className="font-mono text-[#F5B041]">{nextPrayer.next.time24}</span> (in {nextPrayer.formattedCountdown})
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="px-4 py-2.5 rounded-2xl bg-black/40 border border-white/10 text-center">
            <div className="text-[11px] text-slate-400">Salah Consistency</div>
            <div className="font-mono text-xl font-bold text-emerald-400">{metrics.salahConsistencyPct}%</div>
          </div>
          <div className="px-4 py-2.5 rounded-2xl bg-black/40 border border-white/10 text-center">
            <div className="text-[11px] text-slate-400">Quran Juz Ring</div>
            <div className="font-mono text-xl font-bold text-[#F5B041]">{vault.ibada.juzCompleted.length}/30</div>
          </div>
        </div>
      </div>

      {/* Feature #1: Daily "Golden Hour" Fajr-to-Sunrise Productivity & Barakah Tracker */}
      {(() => {
        const f7 = vault.featuresV7 || createDefaultFeaturesV7(today);
        const goldenLogs = f7.goldenHourLogs || {};
        const todayGolden = goldenLogs[today] || {
          date: today,
          wokeForFajr: Boolean(todayLog.fajr.fard),
          usedBeforeSunrise: false,
          activity: 'Quran' as const,
          minutes: 30,
        };
        const streakCount = Object.values(goldenLogs).filter((g) => g.wokeForFajr && g.usedBeforeSunrise).length;

        const saveGolden = (patch: Partial<typeof todayGolden>, bonusXp = 0) => {
          updateVault((prev) => {
            const curF7 = prev.featuresV7 || createDefaultFeaturesV7(today);
            const curEntry = curF7.goldenHourLogs?.[today] || todayGolden;
            return {
              ...prev,
              mirror: bonusXp > 0 ? { ...prev.mirror, xp: prev.mirror.xp + bonusXp } : prev.mirror,
              featuresV7: {
                ...curF7,
                goldenHourLogs: {
                  ...(curF7.goldenHourLogs || {}),
                  [today]: { ...curEntry, ...patch, date: today },
                },
              },
            };
          });
        };

        return (
          <div id="v7_golden_hour_tracker" className="glass-panel rounded-2xl p-5 border border-[#F5B041]/30 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-bold text-white text-base flex items-center gap-2">
                  <Sun className="w-4 h-4 text-[#F5B041]" />
                  Daily “Golden Hour” (Fajr-to-Sunrise Barakah Tracker)
                </h2>
                <p className="text-xs text-slate-400">
                  Own the blessed first hour after Fajr before the world wakes up.
                </p>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-[#F5B041]/15 border border-[#F5B041]/40 font-mono text-xs font-bold text-[#F5B041]">
                {streakCount} Blessed Dawn{streakCount === 1 ? '' : 's'}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-center">
              <button
                type="button"
                onClick={() => {
                  SoundFX.chime();
                  saveGolden({ wokeForFajr: !todayGolden.wokeForFajr }, todayGolden.wokeForFajr ? 0 : 10);
                }}
                className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                  todayGolden.wokeForFajr
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                    : 'bg-black/40 border-white/15 text-slate-300'
                }`}
              >
                {todayGolden.wokeForFajr ? '✓ Woke for Fajr On-Time' : 'Mark Woke for Fajr'}
              </button>

              <button
                type="button"
                onClick={() => {
                  SoundFX.chime();
                  saveGolden(
                    { usedBeforeSunrise: !todayGolden.usedBeforeSunrise },
                    todayGolden.usedBeforeSunrise ? 0 : 15
                  );
                }}
                className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                  todayGolden.usedBeforeSunrise
                    ? 'bg-[#00F0FF]/20 border-[#00F0FF]/50 text-[#00F0FF]'
                    : 'bg-black/40 border-white/15 text-slate-300'
                }`}
              >
                {todayGolden.usedBeforeSunrise ? '✓ Golden Hour Secured (+15 XP)' : 'Secured Pre-Sunrise Hour'}
              </button>

              <select
                value={todayGolden.activity}
                onChange={(e) => {
                  SoundFX.click();
                  saveGolden({ activity: e.target.value as typeof todayGolden.activity });
                }}
                className="min-h-[44px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                <option value="Quran">Quran Hifz &amp; Tilawah</option>
                <option value="Revision">School Problem Revision</option>
                <option value="Deep Planning">Top 3 Deep Planning</option>
                <option value="Dhikr">Morning Adhkar &amp; Dhikr</option>
              </select>

              <div className="flex items-center gap-2 bg-black/45 border border-white/15 rounded-xl px-3 min-h-[44px]">
                <span className="text-[11px] text-slate-400">Minutes:</span>
                <input
                  type="number"
                  min={5}
                  max={180}
                  step={5}
                  value={todayGolden.minutes}
                  onChange={(e) => saveGolden({ minutes: Math.max(5, Number(e.target.value) || 15) })}
                  className="w-full bg-transparent font-mono text-xs font-bold text-[#F5B041] focus:outline-none"
                />
              </div>
            </div>
          </div>
        );
      })()}

      {/* Salah Conflict Detector + 1-Click Free-Slot Rescheduler */}
      {metrics.salahConflicts.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-400/40 text-xs text-amber-200 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>Salah &amp; Schedule Conflict Detected (incl. Friday Jumu&apos;ah):</strong>{' '}
              {metrics.salahConflicts.map((c) => `"${c.taskTitle}" (${c.taskTime}) overlaps ${c.prayerName} (${c.prayerTime})`).join(' · ')}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {metrics.salahConflicts.map((c) => (
              <button
                key={`${c.taskId}_${c.prayerName}`}
                type="button"
                onClick={() => {
                  SoundFX.chime();
                  updateVault((prev) => ({
                    ...prev,
                    mirror: { ...prev.mirror, xp: prev.mirror.xp + 5 },
                    tasks: prev.tasks.map((t) =>
                      t.id === c.taskId ? { ...t, dueTime: c.suggestedSlotTime } : t
                    ),
                  }));
                }}
                className="min-h-[36px] px-3 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
              >
                Shift &ldquo;{c.taskTitle}&rdquo; → {c.suggestedSlotTime}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 5 Daily Fard Salah + Sunnah + Jama'ah */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display font-bold text-white text-base">5 Daily Fard Salah, Sunnah & Jama’ah</h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                SoundFX.chime();
                updateVault((prev) => ({
                  ...prev,
                  ibada: {
                    ...prev.ibada,
                    logs: { ...prev.ibada.logs, [today]: { ...todayLog, fasting: !todayLog.fasting } },
                  },
                }));
              }}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold cursor-pointer border ${
                todayLog.fasting ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300' : 'border-white/15 text-slate-300'
              }`}
            >
              {todayLog.fasting ? '✓ Fasting Today (Mon/Thu/Ramadan)' : 'Log Fasting Today'}
            </button>
            <button
              type="button"
              onClick={() => {
                SoundFX.chime();
                updateVault((prev) => ({
                  ...prev,
                  ibada: {
                    ...prev.ibada,
                    logs: { ...prev.ibada.logs, [today]: { ...todayLog, jumuahCompleted: !todayLog.jumuahCompleted } },
                  },
                }));
              }}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold cursor-pointer border ${
                todayLog.jumuahCompleted ? 'bg-[#F5B041]/20 border-[#F5B041] text-[#F5B041]' : 'border-white/15 text-slate-300'
              }`}
            >
              {todayLog.jumuahCompleted ? '✓ Jumu’ah Checklist Done' : 'Friday Jumu’ah Checklist'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {prayerTimes.map((pt) => {
            const key = pt.name.toLowerCase() as 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
            const state = todayLog[key];
            return (
              <div
                key={pt.name}
                className={`p-4 rounded-2xl border transition space-y-3 ${
                  state.fard ? 'bg-emerald-500/10 border-emerald-400/40' : 'bg-black/40 border-white/10'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-white">{pt.name}</span>
                  <span className="font-mono text-xs text-[#F5B041]">{pt.time24}</span>
                </div>
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => togglePrayerField(key, 'fard')}
                    className={`w-full min-h-[38px] rounded-xl text-xs font-bold cursor-pointer ${
                      state.fard ? 'bg-emerald-500 text-slate-950' : 'bg-white/10 text-slate-200'
                    }`}
                  >
                    {state.fard ? '✓ Fard Prayed' : 'Mark Fard'}
                  </button>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => togglePrayerField(key, 'sunnah')}
                      className={`min-h-[34px] rounded-lg text-[11px] font-semibold cursor-pointer ${
                        state.sunnah ? 'bg-[#F5B041] text-slate-950' : 'bg-white/5 text-slate-400'
                      }`}
                    >
                      Sunnah
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePrayerField(key, 'jamaah')}
                      className={`min-h-[34px] rounded-lg text-[11px] font-semibold cursor-pointer ${
                        state.jamaah ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-400'
                      }`}
                    >
                      Jama’ah
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Digital Tasbih + Adhkar + Pomodoro-Salah Scheduler */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Tap-Anywhere Glowing Tasbih */}
        <div className="glass-panel rounded-2xl p-5 flex flex-col items-center text-center gap-3">
          <div className="w-full flex items-center justify-between">
            <span className="font-display font-bold text-white text-sm">Digital Tasbih</span>
            <button
              type="button"
              onClick={() => updateVault((p) => ({ ...p, ibada: { ...p.ibada, tasbihCount: 0 } }))}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Reset
            </button>
          </div>
          <select
            value={vault.ibada.tasbihPreset}
            onChange={(e) => updateVault((p) => ({ ...p, ibada: { ...p.ibada, tasbihPreset: e.target.value } }))}
            className="w-full min-h-[38px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-[#F5B041]"
          >
            {TASBIH_PRESETS.map((pr) => (
              <option key={pr} value={pr}>{pr}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={tapTasbih}
            className="w-36 h-36 rounded-full bg-gradient-to-br from-[#F5B041]/25 to-emerald-500/20 border-2 border-[#F5B041] flex flex-col items-center justify-center shadow-xl active:scale-95 transition cursor-pointer"
          >
            <span className="font-mono text-4xl font-extrabold text-white tabular-nums">{vault.ibada.tasbihCount}</span>
            <span className="text-[11px] text-[#F5B041] mt-1">Tap Dhikr</span>
          </button>
        </div>

        {/* Morning / Evening / Sleep Adhkar + Qada Counter */}
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <h3 className="font-display font-bold text-white text-sm">Daily Adhkar & Qada Make-Up</h3>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'morning', label: 'Morning', icon: Sun },
              { id: 'evening', label: 'Evening', icon: Sparkles },
              { id: 'sleep', label: 'Sleep', icon: Moon },
            ].map((item) => {
              const Icon = item.icon;
              const active = vault.ibada.adhkarToday[item.id as 'morning' | 'evening' | 'sleep'] && vault.ibada.adhkarToday.date === today;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    SoundFX.chime();
                    updateVault((prev) => ({
                      ...prev,
                      ibada: {
                        ...prev.ibada,
                        adhkarToday: {
                          ...prev.ibada.adhkarToday,
                          date: today,
                          [item.id]: !active,
                        },
                      },
                    }));
                  }}
                  className={`min-h-[56px] rounded-xl border flex flex-col items-center justify-center gap-1 text-xs font-semibold cursor-pointer ${
                    active ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300' : 'bg-black/40 border-white/10 text-slate-300'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <div className="text-xs font-semibold text-slate-300">Qada (Missed Prayer) Make-Up Counter</div>
            <div className="grid grid-cols-5 gap-1.5">
              {(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const).map((p) => (
                <div key={p} className="p-2 rounded-xl bg-black/40 border border-white/10 text-center">
                  <div className="text-[10px] uppercase text-slate-400">{p}</div>
                  <div className="font-mono text-sm font-bold text-white my-1">{vault.ibada.qadaRemaining[p]}</div>
                  <div className="flex justify-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        updateVault((prev) => ({
                          ...prev,
                          ibada: {
                            ...prev.ibada,
                            qadaRemaining: { ...prev.ibada.qadaRemaining, [p]: Math.max(0, prev.ibada.qadaRemaining[p] - 1) },
                          },
                        }))
                      }
                      className="px-1.5 rounded bg-emerald-500/20 text-emerald-300 text-xs cursor-pointer"
                    >
                      -1
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateVault((prev) => ({
                          ...prev,
                          ibada: {
                            ...prev.ibada,
                            qadaRemaining: { ...prev.ibada.qadaRemaining, [p]: prev.ibada.qadaRemaining[p] + 1 },
                          },
                        }))
                      }
                      className="px-1.5 rounded bg-white/10 text-slate-300 text-xs cursor-pointer"
                    >
                      +1
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Pomodoro + Salah Smart Break Scheduler & Sadaqah */}
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="font-display font-bold text-white text-sm flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[#00F0FF]" /> Pomodoro + Salah Block
            </span>
            <span className="text-xs font-mono text-[#00F0FF]">{Math.min(pomoMin, Math.max(5, nextPrayer.minutesUntil - 5))}m safe</span>
          </div>
          <p className="text-xs text-slate-300">
            Next Salah ({nextPrayer.next.name}) is in <strong>{nextPrayer.formattedCountdown}</strong>. Recommended focus sprint before Wudu:{' '}
            <strong>{Math.min(pomoMin, Math.max(10, nextPrayer.minutesUntil - 8))} minutes</strong>.
          </p>
          <div className="flex gap-2">
            {[25, 45].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => { setPomoMin(m); setPomoActive(true); SoundFX.click(); }}
                className="flex-1 min-h-[38px] rounded-xl bg-white/10 text-xs font-semibold text-white cursor-pointer"
              >
                {m}m Sprint
              </button>
            ))}
          </div>
          {pomoActive && <div className="text-xs text-emerald-400">✓ Study sprint aligned cleanly before {nextPrayer.next.name} adhan.</div>}

          <div className="pt-2 border-t border-white/10 space-y-2">
            <div className="text-xs font-semibold text-white flex items-center gap-1.5">
              <HeartHandshake className="w-4 h-4 text-emerald-400" /> Quick Sadaqah Log
            </div>
            <div className="flex gap-1.5">
              <input type="number" min={1} value={sadAmt} onChange={(e) => setSadAmt(Math.max(0, Number(e.target.value)))} className="w-20 min-h-[38px] px-2 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
              <input type="text" value={sadNote} onChange={(e) => setSadNote(e.target.value)} placeholder="Charity note..." className="flex-1 min-h-[38px] px-2.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
              <button
                type="button"
                onClick={() => {
                  const safeAmt = Math.round(Number(sadAmt) * 100) / 100;
                  if (!Number.isFinite(safeAmt) || safeAmt <= 0) return;
                  SoundFX.chime();
                  updateVault((prev) => ({
                    ...prev,
                    ibada: {
                      ...prev.ibada,
                      sadaqahLogs: [{ id: `sad_${Date.now()}`, amountEtb: safeAmt, note: sadNote || 'Sadaqah', date: today }, ...prev.ibada.sadaqahLogs],
                    },
                  }));
                  setSadNote('');
                }}
                className="min-h-[38px] px-3 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Log
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Holy Quran & Hifz 30-Juz Ring Tracker */}
      <div className="glass-panel rounded-2xl p-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-4 flex flex-col items-center gap-3">
          <svg width="110" height="110" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="8" />
            <circle
              cx="50"
              cy="50"
              r="40"
              fill="none"
              stroke="#F5B041"
              strokeWidth="8"
              strokeDasharray="251"
              strokeDashoffset={juzStroke}
              strokeLinecap="round"
              transform="rotate(-90 50 50)"
            />
            <text x="50" y="54" textAnchor="middle" fill="#FFFFFF" fontSize="14" fontWeight="800" fontFamily="JetBrains Mono">
              {vault.ibada.juzCompleted.length}/30
            </text>
          </svg>
          <div className="grid grid-cols-10 gap-1">
            {Array.from({ length: 30 }, (_, i) => i + 1).map((j) => {
              const done = vault.ibada.juzCompleted.includes(j);
              return (
                <button
                  key={j}
                  type="button"
                  onClick={() => {
                    SoundFX.click();
                    updateVault((prev) => ({
                      ...prev,
                      ibada: {
                        ...prev.ibada,
                        juzCompleted: done
                          ? prev.ibada.juzCompleted.filter((x) => x !== j)
                          : [...prev.ibada.juzCompleted, j],
                      },
                    }));
                  }}
                  className={`w-6 h-6 rounded text-[10px] font-mono cursor-pointer ${
                    done ? 'bg-[#F5B041] text-slate-950 font-bold' : 'bg-white/5 text-slate-400'
                  }`}
                >
                  {j}
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-8 space-y-3">
          <h3 className="font-display font-bold text-white flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#F5B041]" /> Holy Quran Reading & Hifz Log
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <input type="text" value={surah} onChange={(e) => setSurah(e.target.value)} placeholder="Surah (e.g. Al-Kahf)" className="sm:col-span-2 min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <input type="text" value={ayah} onChange={(e) => setAyah(e.target.value)} placeholder="Ayahs (1-20)" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <input type="number" min={1} max={30} value={juz} onChange={(e) => setJuz(Math.max(1, Math.min(30, Math.round(Number(e.target.value) || 1))))} placeholder="Juz" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <select value={hifzStatus} onChange={(e) => setHifzStatus(e.target.value as typeof hifzStatus)} className="min-h-[42px] px-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white">
              <option value="New">New</option>
              <option value="Revising">Revising</option>
              <option value="Strong">Strong</option>
            </select>
          </div>
          <div className="flex items-center gap-3">
            <label className="text-xs text-slate-400 flex items-center gap-2">
              Pages Read:
              <input type="number" min={1} value={pages} onChange={(e) => setPages(Math.max(1, Math.round(Number(e.target.value) || 1)))} className="w-16 min-h-[38px] px-2 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
            </label>
            <button
              type="button"
              onClick={() => {
                if (!surah.trim()) return;
                const safeJuz = Math.max(1, Math.min(30, Math.round(Number(juz) || 1)));
                const safePages = Math.max(1, Math.round(Number(pages) || 1));
                SoundFX.chime();
                updateVault((prev) => ({
                  ...prev,
                  ibada: {
                    ...prev.ibada,
                    quranEntries: [
                      { id: `q_${Date.now()}`, surah: surah.trim(), ayahRange: ayah || 'Full', juz: safeJuz, pagesRead: safePages, hifzStatus, date: today },
                      ...prev.ibada.quranEntries,
                    ],
                  },
                }));
                setSurah(''); setAyah('');
              }}
              className="min-h-[40px] px-5 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
            >
              Log Quran Session
            </button>
          </div>
          <div className="space-y-1.5 max-h-36 overflow-y-auto">
            {vault.ibada.quranEntries.map((q) => (
              <div key={q.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 flex justify-between text-xs">
                <span className="text-white font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> {q.surah} ({q.ayahRange}) · Juz {q.juz}
                </span>
                <span className="text-slate-400 font-mono">{q.pagesRead} pages · {q.hifzStatus}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
