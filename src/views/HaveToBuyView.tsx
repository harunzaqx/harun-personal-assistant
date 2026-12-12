import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Coins,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { BuyHorizon, BuyPriority, HaveToBuyItem } from '../types/vault';
import { SoundFX } from '../utils/soundfx';
import { createDefaultFeaturesV7 } from '../data/seedData';

const HORIZON_TABS: Array<{ id: BuyHorizon; label: string; short: string; defaultDays: number; presets: string[] }> = [
  {
    id: 'short_term',
    label: 'Short-Term (Days/Weeks)',
    short: 'Days / Weeks',
    defaultDays: 14,
    presets: ['Within 3 Days', 'Within 1 Week', 'Within 2 Weeks', 'Within 3 Weeks'],
  },
  {
    id: 'within_months',
    label: 'Within Months',
    short: 'Months',
    defaultDays: 120,
    presets: ['In 1 Month', 'In 3 Months', 'In 4 Months', 'In 6 Months'],
  },
  {
    id: 'within_years',
    label: 'Within Years',
    short: 'Years',
    defaultDays: 730,
    presets: ['In 1 Year', 'In 2 Years', 'In 3 Years', 'In 5 Years'],
  },
];

const PRIORITIES: Array<{ value: BuyPriority; badgeClass: string }> = [
  { value: 'Essential Need', badgeClass: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300' },
  { value: 'High Priority', badgeClass: 'bg-[#00F0FF]/15 border-[#00F0FF]/40 text-[#00F0FF]' },
  { value: 'Dream Upgrade', badgeClass: 'bg-[#F5B041]/15 border-[#F5B041]/40 text-[#F5B041]' },
];

const BUY_CATEGORIES = [
  'Books & Study',
  'Tech & Study',
  'Mother & Family',
  'Clothes & Gear',
  'Emergency Gear',
  'Future Business',
  'Food & Daily',
];

function parseTimelineDays(timeline: string, horizon: BuyHorizon, explicitDays?: number): number {
  if (explicitDays && explicitDays > 0) return explicitDays;
  const text = timeline.toLowerCase();
  const match = text.match(/(\d+(?:\.\d+)?)\s*(day|days|week|weeks|wk|wks|month|months|mo|year|years|yr|yrs)/i);
  if (match) {
    const val = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (Number.isFinite(val) && val > 0) {
      if (unit.startsWith('day')) return Math.max(1, Math.round(val));
      if (unit.startsWith('w')) return Math.max(1, Math.round(val * 7));
      if (unit.startsWith('m')) return Math.max(1, Math.round(val * 30));
      if (unit.startsWith('y')) return Math.max(1, Math.round(val * 365));
    }
  }
  return HORIZON_TABS.find((h) => h.id === horizon)?.defaultDays || 30;
}

function formatRate(amount: number, currency: 'ETB' | 'USD'): string {
  if (amount <= 0) return `0 ${currency}`;
  if (amount < 10) return `${amount.toFixed(1)} ${currency}`;
  return `${Math.round(amount).toLocaleString()} ${currency}`;
}

export const HaveToBuyView: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const { vault, updateVault } = useVault();

  const [activeHorizon, setActiveHorizon] = useState<BuyHorizon>('short_term');
  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState('Books & Study');
  const [estimatedCost, setEstimatedCost] = useState(500);
  const [currency, setCurrency] = useState<'ETB' | 'USD'>('ETB');
  const [priority, setPriority] = useState<BuyPriority>('Essential Need');
  const [targetTimeline, setTargetTimeline] = useState('Within 2 Weeks');
  const [howToBuyPlan, setHowToBuyPlan] = useState('');
  const [savedSoFar, setSavedSoFar] = useState(0);

  const [depositMap, setDepositMap] = useState<Record<string, number>>({});
  const [celebrationMsg, setCelebrationMsg] = useState('');

  const items = useMemo(() => vault?.haveToBuy || [], [vault?.haveToBuy]);

  const horizonItems = useMemo(
    () => items.filter((item) => item.horizon === activeHorizon),
    [activeHorizon, items]
  );

  const stats = useMemo(() => {
    const active = items.filter((i) => !i.purchased);
    const purchasedCount = items.filter((i) => i.purchased).length;
    const totalTargetEtb = active.reduce(
      (sum, i) => sum + (i.currency === 'USD' ? i.estimatedCost * 125 : i.estimatedCost),
      0
    );
    const totalSavedEtb = active.reduce(
      (sum, i) => sum + (i.currency === 'USD' ? i.savedSoFar * 125 : i.savedSoFar),
      0
    );
    const remainingEtb = Math.max(0, totalTargetEtb - totalSavedEtb);
    return {
      activeCount: active.length,
      purchasedCount,
      totalTargetEtb: Math.round(totalTargetEtb),
      totalSavedEtb: Math.round(totalSavedEtb),
      remainingEtb: Math.round(remainingEtb),
    };
  }, [items]);

  if (!vault) return null;

  const currentTabConfig = HORIZON_TABS.find((t) => t.id === activeHorizon) || HORIZON_TABS[0];

  const handleHorizonSwitch = (h: BuyHorizon) => {
    SoundFX.click();
    setActiveHorizon(h);
    const tabCfg = HORIZON_TABS.find((t) => t.id === h);
    if (tabCfg) setTargetTimeline(tabCfg.presets[1] || tabCfg.presets[0]);
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedCost = Number(estimatedCost);
    if (!itemName.trim() || !Number.isFinite(parsedCost) || parsedCost <= 0) return;
    SoundFX.chime();
    const safeCost = Math.max(1, Math.round(parsedCost * 100) / 100);
    const parsedSaved = Number(savedSoFar);
    const safeSaved = Math.min(safeCost, Math.max(0, Number.isFinite(parsedSaved) ? parsedSaved : 0));
    const daysEst = parseTimelineDays(targetTimeline, activeHorizon);

    const newItem: HaveToBuyItem = {
      id: `htb_${Date.now()}`,
      horizon: activeHorizon,
      itemName: itemName.trim(),
      category,
      estimatedCost: safeCost,
      currency,
      priority,
      targetTimeline: targetTimeline.trim() || currentTabConfig.presets[0],
      targetDaysEstimate: daysEst,
      howToBuyPlan:
        howToBuyPlan.trim() ||
        `Save ${formatRate(Math.max(1, safeCost - safeSaved) / Math.max(1, daysEst / 7), currency)}/week consistently.`,
      savedSoFar: safeSaved,
      purchased: false,
      createdAt: new Date().toISOString(),
    };

    updateVault((prev) => ({
      ...prev,
      haveToBuy: [newItem, ...(prev.haveToBuy || [])],
    }));

    setItemName('');
    setHowToBuyPlan('');
    setSavedSoFar(0);
  };

  const handleDeposit = (item: HaveToBuyItem, addAmount: number) => {
    if (!Number.isFinite(addAmount) || addAmount <= 0) return;
    SoundFX.chime();
    updateVault((prev) => ({
      ...prev,
      haveToBuy: (prev.haveToBuy || []).map((x) =>
        x.id === item.id
          ? { ...x, savedSoFar: Math.min(x.estimatedCost, Math.round((x.savedSoFar + addAmount) * 100) / 100) }
          : x
      ),
    }));
    setDepositMap((prev) => ({ ...prev, [item.id]: 0 }));
  };

  const handleMarkPurchased = (item: HaveToBuyItem) => {
    if (item.purchased) return;
    SoundFX.chime();
    const today = new Date().toISOString().slice(0, 10);

    updateVault((prev) => {
      const targetWallet =
        prev.finance.wallets.find((w) => w.currency === item.currency) || prev.finance.wallets[0];

      return {
        ...prev,
        haveToBuy: (prev.haveToBuy || []).map((x) =>
          x.id === item.id
            ? {
                ...x,
                savedSoFar: x.estimatedCost,
                purchased: true,
                purchasedAt: today,
              }
            : x
        ),
        finance: {
          ...prev.finance,
          wallets: prev.finance.wallets.map((w) =>
            targetWallet && w.id === targetWallet.id
              ? { ...w, balance: Math.round((w.balance - item.estimatedCost) * 100) / 100 }
              : w
          ),
          transactions: [
            {
              id: `tx_buy_${Date.now()}`,
              type: 'expense',
              amount: item.estimatedCost,
              currency: item.currency,
              category: item.category,
              walletId: targetWallet?.id || 'w_cash',
              note: `Have to Buy Completed: ${item.itemName}`,
              date: today,
            },
            ...prev.finance.transactions,
          ],
        },
        mirror: {
          ...prev.mirror,
          xp: prev.mirror.xp + 25,
          winsGratitude: [
            {
              id: `wg_buy_${Date.now()}`,
              text: `Alhamdulillah — acquired "${item.itemName}" (${item.estimatedCost} ${item.currency}) via planned savings.`,
              date: today,
            },
            ...prev.mirror.winsGratitude,
          ],
        },
      };
    });

    setCelebrationMsg(
      `Alhamdulillah! "${item.itemName}" marked purchased, logged to your Finance Ledger (-${item.estimatedCost} ${item.currency}), and +25 XP awarded!`
    );
  };

  const handleDelete = (id: string) => {
    SoundFX.click();
    updateVault((prev) => ({
      ...prev,
      haveToBuy: (prev.haveToBuy || []).filter((x) => x.id !== id),
    }));
  };

  return (
    <div className={embedded ? 'space-y-5' : 'space-y-6 pb-24'}>
      {!embedded && (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white flex items-center gap-2">
              <ShoppingBag className="w-6 h-6 text-[#F5B041]" /> Have to Buy — Acquisition Planner
            </h1>
            <p className="text-sm text-slate-400">
              Short-Term, Months &amp; Years Purchase Roadmap with Auto-Calculated Savings Rates &amp; Finance Ledger Sync
            </p>
          </div>
        </div>
      )}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Active Purchase Targets</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">{stats.activeCount}</div>
          <div className="text-[11px] text-[#00F0FF] mt-1">Across all 3 horizons</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Remaining Needed</div>
          <div className="font-mono text-2xl font-bold text-[#F5B041] mt-1 tabular-nums">
            {stats.remainingEtb.toLocaleString()} ETB
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Total target: {stats.totalTargetEtb.toLocaleString()} ETB</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Saved Toward Items</div>
          <div className="font-mono text-2xl font-bold text-emerald-400 mt-1 tabular-nums">
            {stats.totalSavedEtb.toLocaleString()} ETB
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Dedicated purchase funds</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Purchased &amp; Completed</div>
          <div className="font-mono text-2xl font-bold text-[#00F0FF] mt-1 tabular-nums">{stats.purchasedCount}</div>
          <div className="text-[11px] text-slate-400 mt-1">Auto-logged to expenses</div>
        </div>
      </div>

      {/* Celebratory Banner */}
      {celebrationMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/45 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-200">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-300 shrink-0" />
            <span>{celebrationMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setCelebrationMsg('')}
            className="px-2.5 py-1 rounded-lg bg-white/10 text-white font-semibold cursor-pointer"
          >
            Nice!
          </button>
        </div>
      )}

      {/* Feature #5: "What If" Daily Cut & Purchase Acceleration Slider */}
      {(() => {
        const f7 = vault.featuresV7 || createDefaultFeaturesV7();
        const dailyCut = f7.budgetWhatIfDailyCutEtb ?? 50;
        const monthlyExtra = dailyCut * 30;
        const nextActive = items.find((i) => !i.purchased);
        const remNextEtb = nextActive
          ? Math.max(0, (nextActive.currency === 'USD' ? nextActive.estimatedCost * 125 : nextActive.estimatedCost) -
              (nextActive.currency === 'USD' ? nextActive.savedSoFar * 125 : nextActive.savedSoFar))
          : 0;
        const origDays = nextActive
          ? parseTimelineDays(nextActive.targetTimeline, nextActive.horizon, nextActive.targetDaysEstimate)
          : 0;
        const origDaily = origDays > 0 ? remNextEtb / origDays : 0;
        const acceleratedDays = dailyCut + origDaily > 0 ? Math.max(1, Math.ceil(remNextEtb / (dailyCut + origDaily))) : origDays;
        const daysSaved = Math.max(0, origDays - acceleratedDays);

        return (
          <div id="v7_have_to_buy_whatif" className="glass-panel rounded-2xl p-4 border border-[#00F0FF]/25 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#00F0FF] flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4" /> “What If” Daily Savings Accelerator
                </div>
                <div className="text-[11px] text-slate-400">
                  Test cutting <strong className="text-white">{dailyCut} ETB/day</strong> (+{monthlyExtra.toLocaleString()} ETB/mo) toward your purchases.
                </div>
              </div>
              <span className="font-mono text-xs font-bold text-emerald-300">
                {nextActive
                  ? `"${nextActive.itemName}": ${daysSaved > 0 ? `${daysSaved} days sooner!` : `${acceleratedDays} days total`}`
                  : `+${(dailyCut * 365).toLocaleString()} ETB / year`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={500}
              step={10}
              value={dailyCut}
              onChange={(e) => {
                const val = Number(e.target.value);
                updateVault((prev) => {
                  const cur = prev.featuresV7 || createDefaultFeaturesV7();
                  return { ...prev, featuresV7: { ...cur, budgetWhatIfDailyCutEtb: val } };
                });
              }}
              className="w-full accent-[#00F0FF]"
            />
          </div>
        );
      })()}

      {/* 3 Time-Horizon Tabs */}
      <div className="flex flex-wrap gap-2">
        {HORIZON_TABS.map((t) => {
          const count = items.filter((i) => i.horizon === t.id && !i.purchased).length;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => handleHorizonSwitch(t.id)}
              className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer transition ${
                activeHorizon === t.id
                  ? 'bg-[#00F0FF] text-slate-950 font-bold'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{t.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] ${
                  activeHorizon === t.id ? 'bg-slate-950/20 text-slate-950' : 'bg-white/10 text-slate-300'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Add Purchase Plan Form */}
        <form onSubmit={handleAddItem} className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-3.5 h-fit">
          <h2 className="font-display font-bold text-white text-base">
            Plan Purchase ({currentTabConfig.short})
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Item Name</label>
              <input
                type="text"
                required
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="e.g. Study Books, Laptop Upgrade"
                className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                {BUY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Est. Cost</label>
              <input
                type="number"
                min={1}
                required
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Currency</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as 'ETB' | 'USD')}
                className="w-full min-h-[42px] px-2.5 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
              >
                <option value="ETB">ETB</option>
                <option value="USD">USD</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Saved So Far</label>
              <input
                type="number"
                min={0}
                value={savedSoFar}
                onChange={(e) => setSavedSoFar(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
              />
            </div>
          </div>

          {/* Priority Level */}
          <div className="space-y-1">
            <label className="block text-[11px] text-slate-400">Priority Level</label>
            <div className="grid grid-cols-3 gap-1.5">
              {PRIORITIES.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => {
                    SoundFX.click();
                    setPriority(p.value);
                  }}
                  className={`min-h-[38px] px-2 rounded-xl text-[11px] font-semibold border cursor-pointer transition ${
                    priority === p.value
                      ? p.badgeClass
                      : 'bg-black/40 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {p.value}
                </button>
              ))}
            </div>
          </div>

          {/* Target Timeline */}
          <div className="space-y-1.5">
            <label className="block text-[11px] text-slate-400">Target Timeline</label>
            <input
              type="text"
              value={targetTimeline}
              onChange={(e) => setTargetTimeline(e.target.value)}
              placeholder="e.g. Within 2 Weeks, In 4 Months, In 2 Years"
              className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <div className="flex flex-wrap gap-1.5">
              {currentTabConfig.presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTargetTimeline(preset)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                    targetTimeline === preset
                      ? 'bg-[#F5B041]/20 border-[#F5B041]/50 text-[#F5B041]'
                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* How to Buy Plan */}
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">“How to Buy” Action Plan</label>
            <textarea
              rows={2}
              value={howToBuyPlan}
              onChange={(e) => setHowToBuyPlan(e.target.value)}
              placeholder="e.g. Save 150 ETB/week from allowance, Side coding income, Compare prices at Shashemene market..."
              className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
          </div>

          <button
            type="submit"
            className="w-full min-h-[44px] rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add to Purchase Roadmap
          </button>
        </form>

        {/* Purchase Roadmap Cards */}
        <div className="lg:col-span-7 space-y-3.5">
          {horizonItems.length === 0 ? (
            <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">
              No items planned under <strong>{currentTabConfig.label}</strong> yet. Add an item on the left to generate your savings roadmap.
            </div>
          ) : (
            horizonItems.map((item) => {
              const remaining = Math.max(0, item.estimatedCost - item.savedSoFar);
              const pct =
                item.estimatedCost > 0
                  ? Math.min(100, Math.round((item.savedSoFar / item.estimatedCost) * 100))
                  : 100;
              const days = parseTimelineDays(item.targetTimeline, item.horizon, item.targetDaysEstimate);
              const dailyRate = remaining / Math.max(1, days);
              const weeklyRate = remaining / Math.max(1, days / 7);
              const monthlyRate = remaining / Math.max(1, days / 30);
              const prioClass =
                PRIORITIES.find((p) => p.value === item.priority)?.badgeClass || 'bg-white/10 text-slate-300';
              const depositVal = depositMap[item.id] ?? 100;

              return (
                <div
                  key={item.id}
                  className={`glass-panel rounded-2xl p-4 sm:p-5 space-y-3 border ${
                    item.purchased ? 'border-emerald-400/40 bg-emerald-500/5 opacity-85' : 'border-white/10'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-display font-bold text-base ${
                            item.purchased ? 'line-through text-emerald-300' : 'text-white'
                          }`}
                        >
                          {item.itemName}
                        </span>
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${prioClass}`}>
                          {item.priority}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-white/10 text-[10px] text-slate-300">
                          {item.category}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        Target: <strong className="text-[#00F0FF]">{item.targetTimeline}</strong> (~{days} days)
                        {item.purchasedAt ? ` · Purchased on ${item.purchasedAt}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <div className="font-mono text-sm font-bold text-white tabular-nums">
                          {item.estimatedCost.toLocaleString()} {item.currency}
                        </div>
                        <div className="text-[10px] font-mono text-emerald-400">
                          Saved: {item.savedSoFar.toLocaleString()} {item.currency} ({pct}%)
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDelete(item.id)}
                        title="Remove item"
                        className="min-w-[34px] min-h-[34px] rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        item.purchased
                          ? 'bg-emerald-400'
                          : 'bg-gradient-to-r from-[#00F0FF] to-[#F5B041]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  {/* Auto-Calculated Purchase Roadmap */}
                  {!item.purchased && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                      <div className="p-2 rounded-xl bg-black/45 border border-white/10">
                        <div className="text-[10px] text-slate-400">Remaining</div>
                        <div className="font-bold text-[#F5B041]">{formatRate(remaining, item.currency)}</div>
                      </div>
                      <div className="p-2 rounded-xl bg-black/45 border border-white/10">
                        <div className="text-[10px] text-slate-400">Need / Day</div>
                        <div className="font-bold text-[#00F0FF]">{formatRate(dailyRate, item.currency)}</div>
                      </div>
                      <div className="p-2 rounded-xl bg-black/45 border border-white/10">
                        <div className="text-[10px] text-slate-400">Need / Week</div>
                        <div className="font-bold text-white">{formatRate(weeklyRate, item.currency)}</div>
                      </div>
                      <div className="p-2 rounded-xl bg-black/45 border border-white/10">
                        <div className="text-[10px] text-slate-400">Need / Month</div>
                        <div className="font-bold text-emerald-300">{formatRate(monthlyRate, item.currency)}</div>
                      </div>
                    </div>
                  )}

                  {/* How to Buy Strategy */}
                  <div className="p-3 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-300">
                    <span className="font-semibold text-[#00F0FF] inline-flex items-center gap-1 mr-1.5">
                      <TrendingUp className="w-3.5 h-3.5" /> How to Buy Plan:
                    </span>
                    {item.howToBuyPlan}
                  </div>

                  {/* Deposit & Mark Purchased Controls */}
                  {!item.purchased ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          value={depositVal}
                          onChange={(e) =>
                            setDepositMap((prev) => ({ ...prev, [item.id]: Number(e.target.value) }))
                          }
                          className="w-24 min-h-[38px] px-2.5 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleDeposit(item, depositVal)}
                          className="min-h-[38px] px-3 rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF] font-semibold text-xs flex items-center gap-1 cursor-pointer hover:bg-[#00F0FF]/25"
                        >
                          <Coins className="w-3.5 h-3.5" /> + Save {item.currency}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleMarkPurchased(item)}
                        className="min-h-[38px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" /> Mark Purchased
                      </button>
                    </div>
                  ) : (
                    <div className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" /> Purchased &amp; Logged to Finance Ledger
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
