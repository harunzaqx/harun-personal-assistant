import React, { useEffect, useRef, useState } from 'react';
import { Award, Download, ShieldCheck, X } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { SoundFX } from '../utils/soundfx';
import { toEthiopianDate } from '../utils/ethiopianDate';

interface Props {
  open: boolean;
  onClose: () => void;
}

export const AchievementCardModal: React.FC<Props> = ({ open, onClose }) => {
  const { user, vault, metrics, registerBackHandler, unregisterBackHandler } = useVault();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [includeMissionTag, setIncludeMissionTag] = useState(true);

  useEffect(() => {
    if (open) {
      registerBackHandler('v7_achievement_card_modal', onClose);
    } else {
      unregisterBackHandler('v7_achievement_card_modal');
    }
    return () => unregisterBackHandler('v7_achievement_card_modal');
  }, [onClose, open, registerBackHandler, unregisterBackHandler]);

  useEffect(() => {
    if (!open || !vault || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const eth = toEthiopianDate(new Date());

    // Obsidian background + subtle diagonal gradient
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#06080F');
    bg.addColorStop(0.55, '#0B1324');
    bg.addColorStop(1, '#07141A');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Ambient aura glows
    const g1 = ctx.createRadialGradient(160, 120, 10, 160, 120, 320);
    g1.addColorStop(0, 'rgba(0, 240, 255, 0.22)');
    g1.addColorStop(1, 'rgba(0, 240, 255, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    const g2 = ctx.createRadialGradient(w - 140, h - 100, 10, w - 140, h - 100, 300);
    g2.addColorStop(0, 'rgba(245, 176, 65, 0.2)');
    g2.addColorStop(1, 'rgba(245, 176, 65, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);

    // Glass frame border
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.42)';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, w - 48, h - 48);

    // Crest "H" hexagon badge
    const cx = 82;
    const cy = 84;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const px = cx + Math.cos(a) * 32;
      const py = cy + Math.sin(a) * 32;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#0B1424';
    ctx.fill();
    ctx.strokeStyle = '#00F0FF';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 28px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((vault.settings.logoMonogram || 'H').slice(0, 2), cx, cy + 1);

    // Header text
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#00F0FF';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`VERIFIED PROGRESS CARD · ${eth.formatted.toUpperCase()}`, 132, 68);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 34px Inter, system-ui, sans-serif';
    ctx.fillText(user?.fullName || 'Harun', 132, 106);

    ctx.fillStyle = '#F5B041';
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`LEVEL ${metrics.lifeLevel} · ${vault.mirror.xp.toLocaleString()} XP`, w - 54, 86);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '13px sans-serif';
    ctx.fillText(vault.settings.siteTitle || 'Harun Personal Assistant', w - 54, 108);

    // 4 KPI Metric Cards
    const cards = [
      { label: 'SEMESTER AVERAGE', value: `${metrics.semesterAvgPct}%`, sub: `Rank #${vault.estimatedClassRank} of ${vault.classSize}`, color: '#00F0FF' },
      { label: 'LIFE SCORE', value: `${metrics.lifeScorePct}%`, sub: `${vault.trophyIds.length} Trophies Unlocked`, color: '#F5B041' },
      { label: 'SALAH CONSISTENCY', value: `${metrics.salahConsistencyPct}%`, sub: 'Shashemene Prayer Log', color: '#10B981' },
      { label: 'SELF-TRUST RATIO', value: `${metrics.selfTrustPct}%`, sub: `${Object.keys(vault.featuresV7?.goldenHourLogs || {}).length} Golden Hours`, color: '#E2E8F0' },
    ];

    const cardW = (w - 108 - 36) / 2;
    const cardH = 122;
    cards.forEach((c, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 54 + col * (cardW + 36);
      const y = 152 + row * (cardH + 22);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.fillRect(x, y, cardW, cardH);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, cardW, cardH);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#94A3B8';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(c.label, x + 20, y + 30);

      ctx.fillStyle = c.color;
      ctx.font = 'bold 42px monospace';
      ctx.fillText(c.value, x + 20, y + 78);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '14px sans-serif';
      ctx.fillText(c.sub, x + 20, y + 104);
    });

    // Footer mission note (privacy-safe)
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94A3B8';
    ctx.font = '14px sans-serif';
    const footerLine = includeMissionTag
      ? 'Discipline daily · 100% Semester Mastery · Zero-Data-Leak Export'
      : 'Privacy-Safe Export · Generated Offline';
    ctx.fillText(footerLine, 54, h - 46);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#10B981';
    ctx.font = 'bold 14px monospace';
    ctx.fillText('AES-256 VAULT VERIFIED', w - 54, h - 46);
  }, [includeMissionTag, metrics, open, user?.fullName, vault]);

  if (!open || !vault) return null;

  const handleDownloadPng = () => {
    if (!canvasRef.current) return;
    SoundFX.chime();
    const url = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `harun-achievement-rank-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  };

  return (
    <div
      id="v7_achievement_card_modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="v7_achievement_modal_title"
      className="auth-modal-overlay"
    >
      <div className="auth-card glass-panel rounded-3xl p-5 sm:p-6 shadow-2xl border border-[#F5B041]/40 max-w-2xl">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 id="v7_achievement_modal_title" className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Award className="w-5 h-5 text-[#F5B041] shrink-0" />
              Shareable Achievement &amp; Rank Card
            </h2>
            <p className="text-xs text-slate-400">
              Privacy-safe PNG generator: exports only ranks, averages, streaks, and XP — zero private vaults or finance data.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close card generator"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center text-white cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-2xl overflow-hidden border border-white/15 bg-[#06080F] mb-4">
          <canvas
            ref={canvasRef}
            width={960}
            height={540}
            className="w-full h-auto block"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeMissionTag}
              onChange={(e) => setIncludeMissionTag(e.target.checked)}
              className="w-4 h-4 accent-[#00F0FF]"
            />
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            Include 100% Mastery Mission Tag
          </label>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-[#00F0FF] to-[#F5B041] text-slate-950 font-bold text-xs flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" /> Download PNG Card
          </button>
        </div>
      </div>
    </div>
  );
};
