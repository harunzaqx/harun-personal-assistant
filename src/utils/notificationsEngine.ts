import { UserProfile, VaultData, ViewId } from '../types/vault';
import { ExecutiveMetrics } from '../context/VaultContext';
import { getNextPrayerCountdown, getShashemenePrayerTimes } from './ethiopianDate';

export interface SmartNotificationItem {
  id: string;
  category: 'salah' | 'exam' | 'budget' | 'admin' | 'focus';
  severity: 'info' | 'warning' | 'celebration' | 'urgent';
  title: string;
  body: string;
  targetView: ViewId;
  timeLabel: string;
  read: boolean;
}

export function generateSmartNotifications(params: {
  vault: VaultData;
  user: UserProfile | null;
  metrics: ExecutiveMetrics;
  pendingApprovalCount: number;
  activeDevicesCount: number;
  now?: Date;
}): SmartNotificationItem[] {
  const { vault, user, metrics, pendingApprovalCount, activeDevicesCount, now = new Date() } = params;
  const f7 = vault.featuresV7;
  const readSet = new Set(f7?.notificationState?.readIds || []);
  const snoozed = f7?.notificationState?.snoozedUntil || {};
  const nowMs = now.getTime();
  const todayStr = now.toISOString().slice(0, 10);
  const items: SmartNotificationItem[] = [];

  const isSnoozed = (id: string) => typeof snoozed[id] === 'number' && snoozed[id] > nowMs;

  // 1. Shashemene (EAT) Salah & Friday Jumu'ah Reminders
  const prayerTimes = getShashemenePrayerTimes(now);
  const nextInfo = getNextPrayerCountdown(now);
  const curMin = now.getHours() * 60 + now.getMinutes();
  const isFriday = now.getDay() === 5;

  for (const pt of prayerTimes) {
    const diff = pt.minutesFromMidnight - curMin;
    if (diff >= 0 && diff <= 15) {
      const label = isFriday && pt.name === 'Dhuhr' ? "Friday Jumu'ah" : pt.name;
      const id = `salah_${todayStr}_${pt.name}`;
      if (!isSnoozed(id)) {
        items.push({
          id,
          category: 'salah',
          severity: 'urgent',
          title: `${label} in ${diff === 0 ? 'now' : `${diff} min`} (Shashemene ${pt.time24})`,
          body: `Wrap up your study sprint and prepare for Wudu before ${label}.`,
          targetView: 'ibada',
          timeLabel: pt.time24,
          read: readSet.has(id),
        });
      }
    }
  }

  if (items.every((i) => i.category !== 'salah')) {
    const nextLabel = isFriday && nextInfo.next.name === 'Dhuhr' ? "Jumu'ah (Dhuhr)" : nextInfo.next.name;
    const id = `salah_next_${todayStr}_${nextInfo.next.name}`;
    if (!isSnoozed(id)) {
      items.push({
        id,
        category: 'salah',
        severity: 'info',
        title: `Next Salah: ${nextLabel} at ${nextInfo.next.time24}`,
        body: `Countdown in Shashemene (EAT): ${nextInfo.formattedCountdown}. Stay mindful of your prayer schedule.`,
        targetView: 'ibada',
        timeLabel: `In ${nextInfo.formattedCountdown}`,
        read: readSet.has(id),
      });
    }
  }

  // 2. Exam & Assignment Deadlines (48h & 24h)
  const exams = f7?.upcomingExams || [];
  for (const ex of exams) {
    if (!ex.examDate) continue;
    const targetMs = new Date(`${ex.examDate}T08:30:00`).getTime();
    if (Number.isNaN(targetMs)) continue;
    const hoursLeft = Math.round((targetMs - nowMs) / 3600000);
    if (hoursLeft >= -6 && hoursLeft <= 48) {
      const id = `exam_${ex.id}_${hoursLeft <= 24 ? '24h' : '48h'}`;
      if (!isSnoozed(id)) {
        items.push({
          id,
          category: 'exam',
          severity: hoursLeft <= 24 ? 'urgent' : 'warning',
          title: `${ex.subjectName}: ${ex.title} (${hoursLeft <= 0 ? 'Today' : `${hoursLeft}h left`})`,
          body: 'Exam Readiness Checklist activated. Verify ID, calculator, final formulas, and early sleep.',
          targetView: 'school',
          timeLabel: ex.examDate,
          read: readSet.has(id),
        });
      }
    }
  }

  // 3. Budget & "Have to Buy" Alerts
  const todaySpentEtb = vault.finance.transactions
    .filter((tx) => tx.type === 'expense' && tx.date === todayStr)
    .reduce((sum, tx) => sum + (tx.currency === 'USD' ? tx.amount * 125 : tx.amount), 0);

  if (metrics.dailySafeToSpendEtb > 0 && todaySpentEtb >= metrics.dailySafeToSpendEtb * 0.85) {
    const id = `budget_limit_${todayStr}`;
    if (!isSnoozed(id)) {
      const over = todaySpentEtb > metrics.dailySafeToSpendEtb;
      items.push({
        id,
        category: 'budget',
        severity: over ? 'urgent' : 'warning',
        title: over
          ? `Daily Budget Exceeded (${todaySpentEtb} / ${metrics.dailySafeToSpendEtb} ETB)`
          : `Approaching Daily Safe-to-Spend (${todaySpentEtb} / ${metrics.dailySafeToSpendEtb} ETB)`,
        body: 'Pause non-essential impulse spending to protect your monthly savings plan.',
        targetView: 'finance',
        timeLabel: 'Today',
        read: readSet.has(id),
      });
    }
  }

  for (const goal of vault.finance.savingsGoals) {
    if (goal.targetEtb > 0 && goal.savedEtb >= goal.targetEtb) {
      const id = `savings_hit_${goal.id}`;
      if (!isSnoozed(id)) {
        items.push({
          id,
          category: 'budget',
          severity: 'celebration',
          title: `Savings Goal Reached: ${goal.name}!`,
          body: `Alhamdulillah — ${goal.savedEtb.toLocaleString()} / ${goal.targetEtb.toLocaleString()} ETB achieved.`,
          targetView: 'finance',
          timeLabel: 'Goal Met',
          read: readSet.has(id),
        });
      }
    }
  }

  for (const item of vault.haveToBuy || []) {
    if (!item.purchased && item.estimatedCost > 0 && item.savedSoFar >= item.estimatedCost) {
      const id = `buy_ready_${item.id}`;
      if (!isSnoozed(id)) {
        items.push({
          id,
          category: 'budget',
          severity: 'celebration',
          title: `Ready to Buy: ${item.itemName}`,
          body: `Saved 100% (${item.savedSoFar.toLocaleString()} ${item.currency}). Tap to complete purchase.`,
          targetView: 'have_to_buy',
          timeLabel: '100% Funded',
          read: readSet.has(id),
        });
      }
    }
  }

  // 4. Owner Admin Alerts (Harun Only)
  if (user?.role === 'owner' && pendingApprovalCount > 0) {
    const id = `admin_pending_${pendingApprovalCount}`;
    if (!isSnoozed(id)) {
      items.push({
        id,
        category: 'admin',
        severity: 'urgent',
        title: `${pendingApprovalCount} Account Approval Request${pendingApprovalCount > 1 ? 's' : ''} Waiting`,
        body: 'Review and approve or reject new public sign-ups in your Owner Admin Console.',
        targetView: 'admin',
        timeLabel: 'Action Needed',
        read: readSet.has(id),
      });
    }
  }

  if (user?.role === 'owner' && activeDevicesCount > 1) {
    const id = `admin_devices_${todayStr}_${activeDevicesCount}`;
    if (!isSnoozed(id)) {
      items.push({
        id,
        category: 'admin',
        severity: 'info',
        title: `${activeDevicesCount} Active Devices Signed In`,
        body: 'Verify your connected sessions in Devices Manager if you notice any unfamiliar browser.',
        targetView: 'settings',
        timeLabel: 'Security',
        read: readSet.has(id),
      });
    }
  }

  // 5. Distraction Firewall Limit Alert
  const limitMin = f7?.dailyDistractionLimitMin ?? 45;
  const todayDistraction = (f7?.distractionLogs || [])
    .filter((d) => d.date === todayStr)
    .reduce((s, d) => s + d.distractionMin, 0);
  if (todayDistraction > limitMin) {
    const id = `focus_firewall_${todayStr}`;
    if (!isSnoozed(id)) {
      items.push({
        id,
        category: 'focus',
        severity: 'warning',
        title: 'Lock In — Back to Your 100% Goal',
        body: `Logged ${todayDistraction}m distraction today (limit: ${limitMin}m). Switch to Deep Study mode now.`,
        targetView: 'mirror',
        timeLabel: `${todayDistraction}m / ${limitMin}m`,
        read: readSet.has(id),
      });
    }
  }

  // 6. Vital Documents <= 30-Day Expiry Warnings (V8)
  const todayStartMs = new Date(`${todayStr}T00:00:00`).getTime();
  for (const doc of vault.mirror.vitalDocs || []) {
    if (!doc.expiryDate) continue;
    const expMs = new Date(`${doc.expiryDate}T00:00:00`).getTime();
    if (Number.isNaN(expMs)) continue;
    const daysLeft = Math.ceil((expMs - todayStartMs) / 86400000);
    if (daysLeft <= 30) {
      const id = `vital_doc_${doc.id}_${daysLeft <= 0 ? 'expired' : '30d'}`;
      if (!isSnoozed(id)) {
        items.push({
          id,
          category: 'admin',
          severity: daysLeft <= 7 ? 'urgent' : 'warning',
          title:
            daysLeft <= 0
              ? `Vital Doc Expired: ${doc.name}`
              : `Vital Doc Expiring in ${daysLeft}d: ${doc.name}`,
          body: `Expiry date ${doc.expiryDate}. Renew promptly in Family & Vital Docs.`,
          targetView: 'mirror',
          timeLabel: daysLeft <= 0 ? 'Expired' : `${daysLeft}d left`,
          read: readSet.has(id),
        });
      }
    }
  }

  const severityOrder = { urgent: 0, warning: 1, celebration: 2, info: 3 };
  return items.sort((a, b) => Number(a.read) - Number(b.read) || severityOrder[a.severity] - severityOrder[b.severity]);
}
