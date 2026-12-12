import React, { useEffect, useRef, useState } from 'react';
import { Briefcase, Cloud, CreditCard, DollarSign, HardDrive, Plus, ShieldCheck, ShoppingBag, Smartphone, Sparkles, Trash2, TrendingUp, Wallet } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { PaymentMethodVaultItem, SideHustleEntry } from '../types/vault';
import { HaveToBuyView } from './HaveToBuyView';
import { SoundFX } from '../utils/soundfx';
import { createDefaultFeaturesV7 } from '../data/seedData';
import { sanitizePlainText } from '../utils/sanitize';

export const FinanceStorageView: React.FC = () => {
  const { vault, user, updateVault, metrics, registerBackHandler, unregisterBackHandler } = useVault();
  const [tab, setTab] = useState<'budget' | 'buy' | 'tools' | 'hustles' | 'cloud'>('budget');

  // Side-Hustle form (Feature #11)
  const [shTitle, setShTitle] = useState('');
  const [shClient, setShClient] = useState('');
  const [shCategory, setShCategory] = useState<SideHustleEntry['category']>('Coding');
  const [shAmount, setShAmount] = useState(1200);
  const [shCurrency, setShCurrency] = useState<'ETB' | 'USD'>('ETB');
  const [shStatus, setShStatus] = useState<SideHustleEntry['status']>('Completed');
  const [shCreditWallet, setShCreditWallet] = useState(true);

  // Transaction form
  const [txType, setTxType] = useState<'expense' | 'income'>('expense');
  const [txAmt, setTxAmt] = useState(150);
  const [txCat, setTxCat] = useState('Food & Daily');
  const [txNote, setTxNote] = useState('');

  // Compound Savings Forecaster
  const [monthlySave, setMonthlySave] = useState(1500);
  const [yearsHorizon, setYearsHorizon] = useState(3);
  const [annualRate, setAnnualRate] = useState(8);

  // Debt & Shared Splitter
  const [debtPerson, setDebtPerson] = useState('');
  const [debtAmt, setDebtAmt] = useState(200);
  const [debtDir, setDebtDir] = useState<'owed_to_me' | 'i_owe'>('owed_to_me');
  const [splitTitle, setSplitTitle] = useState('');
  const [splitTotal, setSplitTotal] = useState(400);
  const [splitCount, setSplitCount] = useState(4);

  // Payment Method for Auto-Extend Cloud Storage
  const [pmProvider, setPmProvider] = useState<PaymentMethodVaultItem['provider']>('Telebirr');
  const [pmMask, setPmMask] = useState('');
  const [pmHolder, setPmHolder] = useState('');
  const [pmCap, setPmCap] = useState(1000);

  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (tab !== 'budget' || !vault) return;
    const c = chartCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);

    const cats = vault.finance.envelopes.map((env) => {
      const spent = vault.finance.transactions
        .filter((t) => t.type === 'expense' && t.category === env.category)
        .reduce((a, b) => a + b.amount, 0);
      return { name: env.category.split(' ')[0], limit: env.limitEtb, spent };
    });

    const bw = (c.width - 40) / Math.max(1, cats.length);
    cats.forEach((cat, idx) => {
      const maxVal = Math.max(cat.limit, cat.spent, 500);
      const x = 24 + idx * bw;
      const limitH = (cat.limit / maxVal) * (c.height - 44);
      const spentH = (cat.spent / maxVal) * (c.height - 44);

      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.fillRect(x + 8, c.height - 24 - limitH, bw - 22, limitH);
      ctx.fillStyle = cat.spent > cat.limit ? '#F43F5E' : '#00F0FF';
      ctx.fillRect(x + 12, c.height - 24 - spentH, bw - 30, spentH);

      ctx.fillStyle = '#94A3B8';
      ctx.font = '10px Plus Jakarta Sans';
      ctx.textAlign = 'center';
      ctx.fillText(cat.name, x + bw / 2, c.height - 6);
    });
  }, [tab, vault]);

  useEffect(() => {
    if (tab !== 'budget') {
      registerBackHandler('finance_subtab', () => setTab('budget'));
    } else {
      unregisterBackHandler('finance_subtab');
    }
    return () => unregisterBackHandler('finance_subtab');
  }, [registerBackHandler, tab, unregisterBackHandler]);

  if (!vault) return null;

  // Estimate vault size in MB
  const vaultSizeBytes = new Blob([JSON.stringify(vault)]).size;
  const usedMb = Math.max(0.2, Math.round((vaultSizeBytes / (1024 * 1024)) * 100) / 100);
  const totalQuotaMb = (user?.storageQuotaMb || 1024) + vault.finance.autoExtendCloud.extraGbPurchased * 1024;
  const remainingMb = Math.max(0, Math.round((totalQuotaMb - usedMb) * 100) / 100);

  const months = yearsHorizon * 12;
  const r = annualRate / 100 / 12;
  const futureValueEtb = Math.round(
    r > 0 ? monthlySave * ((Math.pow(1 + r, months) - 1) / r) : monthlySave * months
  );

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Budget Snapshot, Finance & Auto-Extending Cloud</h1>
          <p className="text-sm text-slate-400">Safe-to-Spend auto-math, ETB/USD wallets, Supabase/Cloudinary connectors & Ethiopian payment auto-extension.</p>
        </div>
      </div>

      {/* Top Executive Financial Auto-Math Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Daily Safe-to-Spend</div>
          <div className="font-mono text-2xl font-bold text-[#00F0FF] mt-1 tabular-nums">{metrics.dailySafeToSpendEtb} ETB</div>
          <div className="text-[11px] text-slate-400 mt-1">{metrics.daysLeftInMonth} days left in month</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Total Net Worth</div>
          <div className="font-mono text-2xl font-bold text-emerald-400 mt-1 tabular-nums">{metrics.netWorthEtb} ETB</div>
          <div className="text-[11px] text-slate-400 mt-1">Savings Rate: {metrics.savingsRatePct}%</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Projected Month-End</div>
          <div className="font-mono text-2xl font-bold text-[#F5B041] mt-1 tabular-nums">{metrics.projectedMonthEndEtb} ETB</div>
          <div className="text-[11px] text-slate-400 mt-1">Runway: {metrics.daysUntilBroke} days</div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-xs text-slate-400">Cloud Storage Remaining</div>
          <div className="font-mono text-2xl font-bold text-white mt-1 tabular-nums">{remainingMb} MB</div>
          <div className="text-[11px] text-[#00F0FF] mt-1">Used: {usedMb} MB / {totalQuotaMb} MB</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'budget', label: 'Budget, Wallets & Chart', icon: Wallet },
          { id: 'buy', label: 'Have to Buy Roadmap', icon: ShoppingBag },
          { id: 'hustles', label: 'Side-Hustles & What-If', icon: Briefcase },
          { id: 'tools', label: 'Savings, Debts & Splitter', icon: DollarSign },
          { id: 'cloud', label: 'Cloud Storage & Auto-Extend', icon: Cloud },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => { SoundFX.click(); setTab(t.id as typeof tab); }}
              className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                tab === t.id ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: BUDGET, WALLETS & ENVELOPES */}
      {tab === 'budget' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <h3 className="font-display font-bold text-white text-sm">Log Transaction</h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTxType('expense')}
                  className={`min-h-[40px] rounded-xl text-xs font-bold cursor-pointer ${txType === 'expense' ? 'bg-rose-500 text-white' : 'bg-white/5 text-slate-300'}`}
                >
                  Expense
                </button>
                <button
                  type="button"
                  onClick={() => setTxType('income')}
                  className={`min-h-[40px] rounded-xl text-xs font-bold cursor-pointer ${txType === 'income' ? 'bg-emerald-500 text-slate-950' : 'bg-white/5 text-slate-300'}`}
                >
                  Income
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" value={txAmt} onChange={(e) => setTxAmt(Number(e.target.value))} placeholder="Amount (ETB)" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white" />
                <select value={txCat} onChange={(e) => setTxCat(e.target.value)} className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white">
                  {vault.finance.envelopes.map((e) => <option key={e.category} value={e.category}>{e.category}</option>)}
                  <option>Monthly Allowance / Income</option>
                </select>
              </div>
              <input type="text" value={txNote} onChange={(e) => setTxNote(e.target.value)} placeholder="Description..." className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
              <button
                type="button"
                onClick={() => {
                  SoundFX.chime();
                  updateVault((p) => {
                    const delta = txType === 'income' ? txAmt : -txAmt;
                    return {
                      ...p,
                      finance: {
                        ...p.finance,
                        wallets: p.finance.wallets.map((w, idx) => (idx === 0 ? { ...w, balance: w.balance + delta } : w)),
                        transactions: [
                          { id: `tx_${Date.now()}`, type: txType, amount: txAmt, currency: 'ETB', category: txCat, walletId: p.finance.wallets[0]?.id || 'w_cash', note: txNote || txCat, date: new Date().toISOString().slice(0, 10) },
                          ...p.finance.transactions,
                        ],
                      },
                    };
                  });
                  setTxNote('');
                }}
                className="w-full min-h-[42px] rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
              >
                Record {txType === 'expense' ? 'Expense' : 'Income'}
              </button>
            </div>

            <div className="glass-panel rounded-2xl p-5 space-y-3">
              <h3 className="font-display font-bold text-white text-sm">Envelope Spending vs Limits</h3>
              <canvas ref={chartCanvasRef} width={440} height={190} className="w-full h-44 rounded-xl bg-black/40 border border-white/10" />
            </div>
          </div>

          {/* Multi-Wallets + Recent Ledger */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {vault.finance.wallets.map((w) => (
              <div key={w.id} className="glass-panel rounded-2xl p-4 flex justify-between items-center">
                <div>
                  <div className="text-xs text-slate-400">{w.name}</div>
                  <div className="font-mono text-xl font-bold text-white mt-0.5 tabular-nums">{w.balance} {w.currency}</div>
                </div>
                <Wallet className="w-5 h-5 text-[#F5B041]" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: HAVE TO BUY ACQUISITION PLANNER */}
      {tab === 'buy' && <HaveToBuyView embedded />}

      {/* TAB: SIDE-HUSTLES (FEATURE #11) & WHAT-IF BUDGET SLIDER (FEATURE #5) */}
      {tab === 'hustles' && (() => {
        const f7 = vault.featuresV7 || createDefaultFeaturesV7();
        const hustles = f7.sideHustles || [];
        const dailyCut = f7.budgetWhatIfDailyCutEtb ?? 50;
        const extraMonthlyEtb = dailyCut * 30;
        const simMonthlySave = monthlySave + extraMonthlyEtb;
        const simFutureEtb = Math.round(
          r > 0 ? simMonthlySave * ((Math.pow(1 + r, months) - 1) / r) : simMonthlySave * months
        );

        const completedSkillEtb = hustles
          .filter((h) => h.status === 'Completed')
          .reduce((sum, h) => sum + (h.currency === 'USD' ? h.amount * 125 : h.amount), 0);
        const pipelineEtb = hustles
          .filter((h) => h.status === 'In Progress')
          .reduce((sum, h) => sum + (h.currency === 'USD' ? h.amount * 125 : h.amount), 0);

        const allowanceEtb = vault.finance.transactions
          .filter((tx) => tx.type === 'income' && tx.category.toLowerCase().includes('allowance'))
          .reduce((sum, tx) => sum + (tx.currency === 'USD' ? tx.amount * 125 : tx.amount), 0);

        const nextBuyItem = (vault.haveToBuy || []).find((i) => !i.purchased);
        const remBuyEtb = nextBuyItem
          ? Math.max(
              0,
              (nextBuyItem.currency === 'USD' ? nextBuyItem.estimatedCost * 125 : nextBuyItem.estimatedCost) -
                (nextBuyItem.currency === 'USD' ? nextBuyItem.savedSoFar * 125 : nextBuyItem.savedSoFar)
            )
          : 0;
        const origBuyDays = nextBuyItem?.targetDaysEstimate || 30;
        const origBuyDaily = origBuyDays > 0 ? remBuyEtb / origBuyDays : 0;
        const simBuyDays =
          dailyCut + origBuyDaily > 0 ? Math.max(1, Math.ceil(remBuyEtb / (dailyCut + origBuyDaily))) : origBuyDays;

        return (
          <div id="v7_hustles_whatif_tab" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Feature #11: Side-Hustle & Freelance Income Tracker */}
            <div className="glass-panel rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                    <Briefcase className="w-4 h-4 text-[#00F0FF]" />
                    Side-Hustle &amp; Freelance Income Tracker
                  </h3>
                  <p className="text-xs text-slate-400">
                    Tracked separately from family allowance to measure true Earned Skill Income.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/30">
                  <div className="text-[10px] text-slate-400">Earned Skill Income</div>
                  <div className="font-mono text-sm sm:text-base font-bold text-emerald-300 mt-0.5 tabular-nums">
                    {Math.round(completedSkillEtb).toLocaleString()} ETB
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#F5B041]/10 border border-[#F5B041]/30">
                  <div className="text-[10px] text-slate-400">In-Progress Pipeline</div>
                  <div className="font-mono text-sm sm:text-base font-bold text-[#F5B041] mt-0.5 tabular-nums">
                    {Math.round(pipelineEtb).toLocaleString()} ETB
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-black/45 border border-white/10">
                  <div className="text-[10px] text-slate-400">Allowance Baseline</div>
                  <div className="font-mono text-sm sm:text-base font-bold text-slate-200 mt-0.5 tabular-nums">
                    {Math.round(allowanceEtb).toLocaleString()} ETB
                  </div>
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!shTitle.trim() || shAmount <= 0) return;
                  SoundFX.chime();
                  const today = new Date().toISOString().slice(0, 10);
                  const cleanTitle = sanitizePlainText(shTitle.trim(), 120);
                  const cleanClient = sanitizePlainText(shClient.trim() || 'Direct Client', 100);
                  const entry: SideHustleEntry = {
                    id: `sh_${Date.now()}`,
                    title: cleanTitle,
                    clientOrPlatform: cleanClient,
                    category: shCategory,
                    amount: Number(shAmount),
                    currency: shCurrency,
                    status: shStatus,
                    date: today,
                  };

                  updateVault((prev) => {
                    const curF7 = prev.featuresV7 || createDefaultFeaturesV7(today);
                    const shouldCredit = shStatus === 'Completed' && shCreditWallet;
                    const targetWallet =
                      prev.finance.wallets.find((w) => w.currency === shCurrency) || prev.finance.wallets[0];

                    return {
                      ...prev,
                      mirror: { ...prev.mirror, xp: prev.mirror.xp + (shStatus === 'Completed' ? 20 : 5) },
                      finance: shouldCredit
                        ? {
                            ...prev.finance,
                            wallets: prev.finance.wallets.map((w) =>
                              targetWallet && w.id === targetWallet.id
                                ? { ...w, balance: Math.round((w.balance + Number(shAmount)) * 100) / 100 }
                                : w
                            ),
                            transactions: [
                              {
                                id: `tx_gig_${Date.now()}`,
                                type: 'income',
                                amount: Number(shAmount),
                                currency: shCurrency,
                                category: `Skill Income (${shCategory})`,
                                walletId: targetWallet?.id || 'w_cash',
                                note: `${cleanTitle} — ${cleanClient}`,
                                date: today,
                              },
                              ...prev.finance.transactions,
                            ],
                          }
                        : prev.finance,
                      featuresV7: {
                        ...curF7,
                        sideHustles: [entry, ...(curF7.sideHustles || [])],
                      },
                    };
                  });
                  setShTitle('');
                  setShClient('');
                }}
                className="space-y-2.5 p-3.5 rounded-2xl bg-black/40 border border-white/10"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={shTitle}
                    onChange={(e) => setShTitle(e.target.value)}
                    placeholder="Gig / Project (e.g. Python Tutoring, Web UI)"
                    className="min-h-[42px] px-3 rounded-xl bg-black/55 border border-white/15 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={shClient}
                    onChange={(e) => setShClient(e.target.value)}
                    placeholder="Client / Platform"
                    className="min-h-[42px] px-3 rounded-xl bg-black/55 border border-white/15 text-xs text-white"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <select
                    value={shCategory}
                    onChange={(e) => setShCategory(e.target.value as SideHustleEntry['category'])}
                    className="min-h-[40px] px-2.5 rounded-xl bg-black/55 border border-white/15 text-xs text-white"
                  >
                    <option value="Coding">Coding</option>
                    <option value="Tutoring">Tutoring</option>
                    <option value="Creative">Creative</option>
                    <option value="Other">Other</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    required
                    value={shAmount}
                    onChange={(e) => setShAmount(Number(e.target.value))}
                    className="min-h-[40px] px-2.5 rounded-xl bg-black/55 border border-white/15 font-mono text-xs text-white"
                  />
                  <select
                    value={shCurrency}
                    onChange={(e) => setShCurrency(e.target.value as 'ETB' | 'USD')}
                    className="min-h-[40px] px-2.5 rounded-xl bg-black/55 border border-white/15 font-mono text-xs text-white"
                  >
                    <option value="ETB">ETB</option>
                    <option value="USD">USD</option>
                  </select>
                  <select
                    value={shStatus}
                    onChange={(e) => setShStatus(e.target.value as SideHustleEntry['status'])}
                    className="min-h-[40px] px-2.5 rounded-xl bg-black/55 border border-white/15 text-xs text-white"
                  >
                    <option value="Completed">Completed</option>
                    <option value="In Progress">In Progress</option>
                  </select>
                </div>
                {shStatus === 'Completed' && (
                  <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={shCreditWallet}
                      onChange={(e) => setShCreditWallet(e.target.checked)}
                      className="w-4 h-4 accent-[#10B981]"
                    />
                    Auto-deposit payout to matching Wallet &amp; Finance Ledger
                  </label>
                )}
                <button
                  type="submit"
                  className="w-full min-h-[42px] rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Log Skill Project (+XP)
                </button>
              </form>

              <div className="space-y-2 max-h-60 overflow-y-auto">
                {hustles.length === 0 ? (
                  <div className="p-4 rounded-xl bg-black/35 border border-white/10 text-xs text-slate-400 text-center">
                    No freelance/side-hustle projects logged yet. Record your first skill-earned income above!
                  </div>
                ) : (
                  hustles.map((h) => (
                    <div
                      key={h.id}
                      className="p-3 rounded-xl bg-black/45 border border-white/10 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {h.title} <span className="text-[10px] text-[#00F0FF]">({h.category})</span>
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {h.clientOrPlatform} · {h.date} · {h.status}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono font-bold ${
                            h.status === 'Completed' ? 'text-emerald-300' : 'text-[#F5B041]'
                          }`}
                        >
                          +{h.amount.toLocaleString()} {h.currency}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateVault((prev) => {
                              const curF7 = prev.featuresV7 || createDefaultFeaturesV7();
                              return {
                                ...prev,
                                featuresV7: {
                                  ...curF7,
                                  sideHustles: (curF7.sideHustles || []).filter((x) => x.id !== h.id),
                                },
                              };
                            })
                          }
                          aria-label="Delete project"
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Feature #5: Interactive "What If" Monthly Budget & Savings Goal Slider */}
            <div className="glass-panel rounded-2xl p-5 space-y-4">
              <div>
                <h3 className="font-display font-bold text-white text-base flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#F5B041]" />
                  Interactive “What If” Budget &amp; Savings Slider
                </h3>
                <p className="text-xs text-slate-400">
                  Simulate how cutting small daily expenses accelerates both your compound net worth and Have-to-Buy targets.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-black/45 border border-[#00F0FF]/30 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">If I cut daily impulse spend by:</span>
                  <span className="font-mono text-lg font-extrabold text-[#00F0FF]">{dailyCut} ETB / day</span>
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
                      const curF7 = prev.featuresV7 || createDefaultFeaturesV7();
                      return { ...prev, featuresV7: { ...curF7, budgetWhatIfDailyCutEtb: val } };
                    });
                  }}
                  className="w-full accent-[#00F0FF]"
                />
                <div className="flex justify-between text-[10px] font-mono text-slate-400">
                  <span>0 ETB/day</span>
                  <span>250 ETB/day</span>
                  <span>500 ETB/day</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30">
                  <div className="text-[11px] text-slate-300">Extra Monthly Saved</div>
                  <div className="font-mono text-xl font-extrabold text-emerald-300 mt-1 tabular-nums">
                    +{extraMonthlyEtb.toLocaleString()} ETB
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">+{(dailyCut * 365).toLocaleString()} ETB / year</div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#F5B041]/10 border border-[#F5B041]/30">
                  <div className="text-[11px] text-slate-300">Projected {yearsHorizon}-Yr Wealth</div>
                  <div className="font-mono text-xl font-extrabold text-[#F5B041] mt-1 tabular-nums">
                    {simFutureEtb.toLocaleString()} ETB
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Baseline: {futureValueEtb.toLocaleString()} ETB
                  </div>
                </div>
              </div>

              {nextBuyItem && (
                <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                  <div className="text-xs font-bold text-white">
                    Impact on Top Purchase Goal: <span className="text-[#00F0FF]">{nextBuyItem.itemName}</span>
                  </div>
                  <div className="text-xs text-slate-300">
                    Baseline completion: <span className="font-mono">{origBuyDays} days</span> → With +{dailyCut} ETB/day:{' '}
                    <strong className="text-emerald-300 font-mono">{simBuyDays} days</strong>
                    {origBuyDays > simBuyDays ? ` (${origBuyDays - simBuyDays} days faster!)` : ''}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* TAB 2: COMPOUND FORECASTER, DEBTS, TELECOM & SPLITTER */}
      {tab === 'tools' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-[#00F0FF]" /> Compound Savings & Tuition Forecaster
            </h3>
            <div className="grid grid-cols-3 gap-2">
              <label className="text-[11px] text-slate-400">
                Monthly (ETB)
                <input type="number" value={monthlySave} onChange={(e) => setMonthlySave(Number(e.target.value))} className="w-full mt-1 min-h-[38px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-white" />
              </label>
              <label className="text-[11px] text-slate-400">
                Years
                <input type="number" value={yearsHorizon} onChange={(e) => setYearsHorizon(Number(e.target.value))} className="w-full mt-1 min-h-[38px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-white" />
              </label>
              <label className="text-[11px] text-slate-400">
                Annual %
                <input type="number" value={annualRate} onChange={(e) => setAnnualRate(Number(e.target.value))} className="w-full mt-1 min-h-[38px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-white" />
              </label>
            </div>
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-400/30 font-mono text-lg font-bold text-emerald-300">
              Projected Value: {futureValueEtb.toLocaleString()} ETB
            </div>

            <div className="pt-3 border-t border-white/10 space-y-2">
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-[#F5B041]" /> Ethio Telecom / Data-Bundle Tracker
              </div>
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>{vault.finance.telecomDataUsedGb} GB / {vault.finance.telecomDataLimitGb} GB Used</span>
                <button
                  type="button"
                  onClick={() =>
                    updateVault((p) => ({
                      ...p,
                      finance: { ...p.finance, telecomDataUsedGb: Math.round((p.finance.telecomDataUsedGb + 0.5) * 10) / 10 },
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg bg-white/10 text-xs cursor-pointer"
                >
                  +0.5 GB
                </button>
              </div>
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <h3 className="font-display font-bold text-white text-sm">Debt / Loan Ledger & Shared-Expense Splitter</h3>
            <div className="flex flex-wrap gap-2">
              <input type="text" value={debtPerson} onChange={(e) => setDebtPerson(e.target.value)} placeholder="Person" className="flex-1 min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
              <input type="number" value={debtAmt} onChange={(e) => setDebtAmt(Number(e.target.value))} className="w-24 min-h-[40px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white" />
              <select value={debtDir} onChange={(e) => setDebtDir(e.target.value as typeof debtDir)} className="min-h-[40px] px-2 rounded-xl bg-black/50 border border-white/15 text-xs text-white">
                <option value="owed_to_me">Owed to me</option>
                <option value="i_owe">I owe</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!debtPerson.trim()) return;
                  updateVault((p) => ({
                    ...p,
                    finance: {
                      ...p.finance,
                      debts: [{ id: `d_${Date.now()}`, person: debtPerson, direction: debtDir, amountEtb: debtAmt, note: '', settled: false }, ...p.finance.debts],
                    },
                  }));
                  setDebtPerson('');
                }}
                className="min-h-[40px] px-3 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            {vault.finance.debts.map((d) => (
              <div key={d.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 flex justify-between text-xs">
                <span>{d.person} ({d.direction === 'owed_to_me' ? 'Owes me' : 'I owe'})</span>
                <span className="font-mono text-[#F5B041]">{d.amountEtb} ETB</span>
              </div>
            ))}

            <div className="pt-2 border-t border-white/10 space-y-2">
              <div className="text-xs font-semibold text-white">Group Shared-Expense Splitter</div>
              <div className="flex flex-wrap gap-2">
                <input type="text" value={splitTitle} onChange={(e) => setSplitTitle(e.target.value)} placeholder="Dinner / Taxi" className="flex-1 min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
                <input type="number" value={splitTotal} onChange={(e) => setSplitTotal(Number(e.target.value))} className="w-24 min-h-[40px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white" />
                <input type="number" min={2} value={splitCount} onChange={(e) => setSplitCount(Number(e.target.value))} className="w-16 min-h-[40px] px-2 rounded-xl bg-black/50 border border-white/15 font-mono text-xs text-white" />
                <button
                  type="button"
                  onClick={() => {
                    if (!splitTitle.trim()) return;
                    updateVault((p) => ({
                      ...p,
                      finance: {
                        ...p.finance,
                        sharedExpenses: [{ id: `sp_${Date.now()}`, title: splitTitle, totalEtb: splitTotal, participants: splitCount, paidByMe: true, date: new Date().toISOString().slice(0, 10) }, ...p.finance.sharedExpenses],
                      },
                    }));
                    setSplitTitle('');
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Split ({Math.round(splitTotal / Math.max(1, splitCount))} ea)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CLOUD CONNECTORS & AUTO-EXTEND CLOUD STORAGE */}
      {tab === 'cloud' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Free Cloud Connectors */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
              <HardDrive className="w-4 h-4 text-[#00F0FF]" /> Free Cloud Connectors (Supabase 1GB & Cloudinary 25GB)
            </h3>
            <input
              type="text"
              value={vault.finance.cloudConnectors.supabaseUrl}
              onChange={(e) => updateVault((p) => ({ ...p, finance: { ...p.finance, cloudConnectors: { ...p.finance.cloudConnectors, supabaseUrl: e.target.value } } }))}
              placeholder="Supabase Project URL (1 GB Free Encrypted Vault Sync)"
              className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <input
              type="password"
              value={vault.finance.cloudConnectors.supabaseAnonKey}
              onChange={(e) => updateVault((p) => ({ ...p, finance: { ...p.finance, cloudConnectors: { ...p.finance.cloudConnectors, supabaseAnonKey: e.target.value } } }))}
              placeholder="Supabase Anon Public Key"
              className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <input
              type="text"
              value={vault.finance.cloudConnectors.cloudinaryCloudName}
              onChange={(e) => updateVault((p) => ({ ...p, finance: { ...p.finance, cloudConnectors: { ...p.finance.cloudConnectors, cloudinaryCloudName: e.target.value } } }))}
              placeholder="Cloudinary Cloud Name (25 GB Free Media Storage)"
              className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <input
              type="text"
              value={vault.finance.cloudConnectors.customStreamProxyUrl}
              onChange={(e) => updateVault((p) => ({ ...p, finance: { ...p.finance, cloudConnectors: { ...p.finance.cloudConnectors, customStreamProxyUrl: e.target.value } } }))}
              placeholder="Custom Backend Stream Worker / Proxy URL (Optional)"
              className="w-full min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
          </div>

          {/* Auto-Extend Cloud Storage Engine (Visa & Ethiopian Banks) */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-[#F5B041]" /> Auto-Extend Storage Payment Vault
              </h3>
              <button
                type="button"
                onClick={() =>
                  updateVault((p) => ({
                    ...p,
                    finance: {
                      ...p.finance,
                      autoExtendCloud: { ...p.finance.autoExtendCloud, enabled: !p.finance.autoExtendCloud.enabled },
                    },
                  }))
                }
                className={`min-h-[36px] px-3 rounded-xl text-xs font-bold cursor-pointer ${
                  vault.finance.autoExtendCloud.enabled ? 'bg-emerald-500 text-slate-950' : 'bg-white/10 text-slate-300'
                }`}
              >
                {vault.finance.autoExtendCloud.enabled ? 'Auto-Extend ON' : 'Auto-Extend OFF'}
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Encrypted AES-256-GCM payment rail supporting Visa/Mastercard & Ethiopian Banking (Telebirr, CBE, Abyssinia, Awash, Dashen/Coopay) with strict monthly spending cap.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={pmProvider}
                onChange={(e) => setPmProvider(e.target.value as PaymentMethodVaultItem['provider'])}
                className="min-h-[42px] px-2.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              >
                <option>Telebirr</option>
                <option>CBE (Commercial Bank of Ethiopia)</option>
                <option>Bank of Abyssinia</option>
                <option>Awash Bank</option>
                <option>Dashen / Coopay</option>
                <option>Visa / Mastercard</option>
              </select>
              <input type="text" value={pmMask} onChange={(e) => setPmMask(e.target.value)} placeholder="Last 4 digits / Phone mask" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
              <input type="text" value={pmHolder} onChange={(e) => setPmHolder(e.target.value)} placeholder="Account Holder" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
              <input type="number" value={pmCap} onChange={(e) => setPmCap(Number(e.target.value))} placeholder="Monthly Cap (ETB)" className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs font-mono text-white" />
            </div>
            <button
              type="button"
              onClick={() => {
                if (!pmMask.trim()) return;
                SoundFX.chime();
                updateVault((p) => ({
                  ...p,
                  finance: {
                    ...p.finance,
                    autoExtendCloud: {
                      ...p.finance.autoExtendCloud,
                      monthlyCapEtb: pmCap,
                      paymentMethods: [
                        ...p.finance.autoExtendCloud.paymentMethods,
                        { id: `pm_${Date.now()}`, provider: pmProvider, accountMask: pmMask.trim(), holderName: pmHolder, monthlyCapEtb: pmCap, autoExtendEnabled: true },
                      ],
                    },
                  },
                }));
                setPmMask('');
              }}
              className="w-full min-h-[42px] rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" /> Bind Encrypted Payment Method
            </button>
            <div className="space-y-1.5">
              {vault.finance.autoExtendCloud.paymentMethods.map((pm) => (
                <div key={pm.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 flex justify-between text-xs">
                  <span className="text-white font-semibold">{pm.provider} · •••• {pm.accountMask}</span>
                  <span className="font-mono text-emerald-400">Cap: {pm.monthlyCapEtb} ETB/mo</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
