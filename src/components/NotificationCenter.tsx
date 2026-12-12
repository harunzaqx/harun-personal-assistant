import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Clock,
  GraduationCap,
  MoonStar,
  ShieldAlert,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { generateSmartNotifications, SmartNotificationItem } from '../utils/notificationsEngine';
import { createDefaultFeaturesV7 } from '../data/seedData';
import { SoundFX } from '../utils/soundfx';

export const NotificationCenter: React.FC = () => {
  const {
    user,
    vault,
    metrics,
    pendingApprovalCount,
    activeDevicesCount,
    setActiveView,
    updateVault,
    registerBackHandler,
    unregisterBackHandler,
  } = useVault();

  const [open, setOpen] = useState(false);
  const [nowTick, setNowTick] = useState(() => new Date());
  const [pushStatusMsg, setPushStatusMsg] = useState('');
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (open) {
      registerBackHandler('v7_notification_drawer', () => setOpen(false));
    } else {
      unregisterBackHandler('v7_notification_drawer');
    }
    return () => unregisterBackHandler('v7_notification_drawer');
  }, [open, registerBackHandler, unregisterBackHandler]);

  const notifications = useMemo(() => {
    if (!vault) return [];
    return generateSmartNotifications({
      vault,
      user,
      metrics,
      pendingApprovalCount,
      activeDevicesCount,
      now: nowTick,
    });
  }, [activeDevicesCount, metrics, nowTick, pendingApprovalCount, user, vault]);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const nativePushEnabled = Boolean(vault?.featuresV7?.notificationState?.nativePushEnabled);

  useEffect(() => {
    if (!nativePushEnabled || typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    for (const item of notifications) {
      if (!item.read && (item.severity === 'urgent' || item.severity === 'celebration') && !notifiedIdsRef.current.has(item.id)) {
        notifiedIdsRef.current.add(item.id);
        try {
          new Notification(item.title, { body: item.body });
        } catch {
          // ignore native notification error in restricted iframes
        }
      }
    }
  }, [nativePushEnabled, notifications]);

  if (!vault) return null;

  const mutateNotifState = (
    updater: (cur: ReturnType<typeof createDefaultFeaturesV7>['notificationState']) => ReturnType<typeof createDefaultFeaturesV7>['notificationState']
  ) => {
    updateVault((prev) => {
      const f7 = prev.featuresV7 || createDefaultFeaturesV7();
      return {
        ...prev,
        featuresV7: {
          ...f7,
          notificationState: updater(f7.notificationState),
        },
      };
    });
  };

  const markRead = (id: string) => {
    mutateNotifState((cur) => ({
      ...cur,
      readIds: cur.readIds.includes(id) ? cur.readIds : [...cur.readIds.slice(-120), id],
    }));
  };

  const snoozeFor = (id: string, minutes: number) => {
    SoundFX.click();
    const until = Date.now() + minutes * 60_000;
    mutateNotifState((cur) => ({
      ...cur,
      snoozedUntil: { ...cur.snoozedUntil, [id]: until },
    }));
  };

  const markAllRead = () => {
    SoundFX.chime();
    const allIds = notifications.map((n) => n.id);
    mutateNotifState((cur) => ({
      ...cur,
      readIds: Array.from(new Set([...cur.readIds, ...allIds])).slice(-150),
    }));
  };

  const clearAll = () => {
    SoundFX.click();
    const allIds = notifications.map((n) => n.id);
    const tomorrow = Date.now() + 12 * 3600_000;
    const snoozedPatch: Record<string, number> = {};
    allIds.forEach((id) => {
      snoozedPatch[id] = tomorrow;
    });
    mutateNotifState((cur) => ({
      ...cur,
      readIds: Array.from(new Set([...cur.readIds, ...allIds])).slice(-150),
      snoozedUntil: { ...cur.snoozedUntil, ...snoozedPatch },
      clearedBeforeTs: Date.now(),
    }));
  };

  const handleToggleNativePush = async () => {
    SoundFX.click();
    setPushStatusMsg('');
    if (nativePushEnabled) {
      mutateNotifState((cur) => ({ ...cur, nativePushEnabled: false }));
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPushStatusMsg('Browser notifications are unavailable in this environment.');
      return;
    }
    try {
      const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (perm === 'granted') {
        mutateNotifState((cur) => ({ ...cur, nativePushEnabled: true }));
        setPushStatusMsg('Browser push alerts enabled for urgent Salah & exam reminders.');
      } else {
        setPushStatusMsg('Notification permission was declined by browser.');
      }
    } catch {
      setPushStatusMsg('Could not request native notification permission.');
    }
  };

  const categoryIcon = (cat: SmartNotificationItem['category']) => {
    switch (cat) {
      case 'salah':
        return MoonStar;
      case 'exam':
        return GraduationCap;
      case 'budget':
        return Wallet;
      case 'admin':
        return ShieldAlert;
      default:
        return AlertTriangle;
    }
  };

  return (
    <div className="relative">
      <button
        id="v7_notification_bell_btn"
        type="button"
        onClick={() => {
          SoundFX.click();
          setOpen((v) => !v);
        }}
        title="Smart Notification Center"
        aria-label={`Smart Notification Center (${unreadCount} unread)`}
        className="relative min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-slate-200 cursor-pointer transition"
      >
        <Bell className={`w-4 h-4 ${unreadCount > 0 ? 'text-[#F5B041]' : 'text-slate-300'}`} />
        {unreadCount > 0 && (
          <span
            id="v7_notification_badge"
            className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#00F0FF] text-slate-950 font-mono text-[10px] font-extrabold flex items-center justify-center shadow"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-modal bg-black/45"
            onClick={() => setOpen(false)}
          />
          <div
            id="v7_notification_drawer"
            role="dialog"
            aria-label="Smart Notification Center"
            className="fixed top-16 right-2 sm:right-6 z-modal w-[calc(100vw-1rem)] max-w-md glass-panel rounded-3xl border border-[#00F0FF]/35 shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
          >
            <div className="p-4 border-b border-white/10 flex items-center justify-between gap-2 bg-[#06080F]/90">
              <div className="min-w-0">
                <h2 className="font-display font-bold text-white text-sm flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#00F0FF] shrink-0" />
                  Smart Notification Center
                </h2>
                <p className="text-[11px] text-slate-400">
                  {unreadCount} unread · Shashemene EAT, Exams, Budget &amp; Focus
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center text-white cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 py-2.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 bg-black/35">
              <button
                type="button"
                onClick={handleToggleNativePush}
                className={`min-h-[34px] px-3 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer border ${
                  nativePushEnabled
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                    : 'bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                {nativePushEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                {nativePushEnabled ? 'Desktop Alerts On' : 'Enable Browser Alerts'}
              </button>

              <div className="flex items-center gap-1.5">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" /> Read All
                  </button>
                )}
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={clearAll}
                    className="min-h-[34px] px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 text-[11px] font-semibold cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>
            </div>

            {pushStatusMsg && (
              <div className="px-4 py-2 bg-[#00F0FF]/10 border-b border-[#00F0FF]/25 text-[11px] text-[#00F0FF]">
                {pushStatusMsg}
              </div>
            )}

            <div className="p-3 overflow-y-auto space-y-2.5 flex-1">
              {notifications.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <Sparkles className="w-6 h-6 text-[#00F0FF] mx-auto opacity-80" />
                  <div className="text-xs font-semibold text-white">All Clear &amp; Locked In</div>
                  <p className="text-[11px] text-slate-400 px-6">
                    No urgent alerts right now. Upcoming Salah times, 48h exam readiness checks, budget warnings, and focus guards appear here automatically.
                  </p>
                </div>
              ) : (
                notifications.map((item) => {
                  const Icon = categoryIcon(item.category);
                  const borderCls =
                    item.severity === 'urgent'
                      ? 'border-rose-400/45 bg-rose-500/10'
                      : item.severity === 'warning'
                        ? 'border-[#F5B041]/45 bg-[#F5B041]/10'
                        : item.severity === 'celebration'
                          ? 'border-emerald-400/45 bg-emerald-500/10'
                          : 'border-white/10 bg-black/45';
                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl p-3 border transition ${borderCls} ${item.read ? 'opacity-65' : ''}`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          SoundFX.click();
                          markRead(item.id);
                          setActiveView(item.targetView);
                          setOpen(false);
                        }}
                        className="w-full text-left flex items-start gap-2.5 cursor-pointer"
                      >
                        <div className="w-9 h-9 rounded-xl bg-black/50 border border-white/10 flex items-center justify-center shrink-0 text-[#00F0FF]">
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white truncate">{item.title}</span>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">{item.timeLabel}</span>
                          </div>
                          <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">{item.body}</p>
                        </div>
                      </button>

                      <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-end gap-1.5">
                        {!item.read && (
                          <button
                            type="button"
                            onClick={() => {
                              SoundFX.click();
                              markRead(item.id);
                            }}
                            className="min-h-[30px] px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-[10px] font-semibold text-white flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3 h-3" /> Read
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => snoozeFor(item.id, 15)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-[10px] text-slate-300 flex items-center gap-1 cursor-pointer"
                        >
                          <Clock className="w-3 h-3" /> 15m
                        </button>
                        <button
                          type="button"
                          onClick={() => snoozeFor(item.id, 60)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-[10px] text-slate-300 cursor-pointer"
                        >
                          1h
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
