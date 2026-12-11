import React, { useEffect, useRef, useState } from 'react';
import { Cloud, CreditCard, DollarSign, HardDrive, Plus, ShieldCheck, ShoppingBag, Smartphone, TrendingUp, Wallet } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { PaymentMethodVaultItem } from '../types/vault';
import { HaveToBuyView } from './HaveToBuyView';
import { SoundFX } from '../utils/soundfx';

export const FinanceStorageView: React.FC = () => {
  const { vault, user, updateVault, metrics } = useVault();
  const [tab, setTab] = useState<'budget' | 'buy' | 'tools' | 'cloud'>('budget');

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
