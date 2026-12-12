import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Compass,
  Film,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  MessageSquareQuote,
  MonitorSmartphone,
  MoonStar,
  Music2,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  UserCheck,
  Volume2,
  Wallet,
  X,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { useAI } from '../context/AIContext';
import { ViewId } from '../types/vault';
import { SoundFX } from '../utils/soundfx';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

interface PaletteCommand {
  id: string;
  label: string;
  subtitle: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onClose }) => {
  const { user, vault, setActiveView, openDevicesManager, lockSession } = useVault();
  const { playDailyBriefing } = useAI();
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const commands = useMemo<PaletteCommand[]>(() => {
    const go = (id: ViewId) => {
      setActiveView(id);
      onClose();
    };

    const list: PaletteCommand[] = [
      {
        id: 'nav_dashboard',
        label: 'Home OS Dashboard',
        subtitle: 'Executive KPIs, Tasks & Daily Briefing',
        keywords: 'home dashboard tasks brief',
        icon: LayoutDashboard,
        run: () => go('dashboard'),
      },
      {
        id: 'nav_school',
        label: 'School 100% Tracker',
        subtitle: '8 Core Subjects, Inline Score Calc & Study Suite',
        keywords: 'school math grades calculator exam quiz study',
        icon: GraduationCap,
        run: () => go('school'),
      },
      {
        id: 'nav_what_they_say',
        label: 'What They Say to Me',
        subtitle: 'Encrypted Log of Words, Promises & Person Timelines',
        keywords: 'what they say quotes words promises actions people mother teacher reflection',
        icon: MessageSquareQuote,
        run: () => go('what_they_say'),
      },
      {
        id: 'nav_have_to_buy',
        label: 'Have to Buy Planner',
        subtitle: 'Short-Term, Months & Years Acquisition Roadmap',
        keywords: 'have to buy purchase shopping plan savings target',
        icon: ShoppingBag,
        run: () => go('have_to_buy'),
      },
      {
        id: 'nav_finance',
        label: 'Budget, Wallets & Cloud',
        subtitle: 'Safe-to-Spend, Envelopes, Debts & Have to Buy Roadmap',
        keywords: 'finance money budget etb usd wallet cloud',
        icon: Wallet,
        run: () => go('finance'),
      },
      {
        id: 'nav_ibada',
        label: 'Ibada Tracker (Shashemene)',
        subtitle: 'Salah Timings, Quran Hifz, Tasbih & Adhkar',
        keywords: 'ibada salah prayer quran tasbih muslim',
        icon: MoonStar,
        run: () => go('ibada'),
      },
      {
        id: 'nav_ai',
        label: 'Harun AI (“Spruce”)',
        subtitle: 'Voice Companion & Action Agent',
        keywords: 'ai spruce voice chat assistant',
        icon: Bot,
        run: () => go('ai'),
      },
      {
        id: 'nav_music',
        label: 'Pro Music Player',
        subtitle: 'Online Streaming, Offline Folder & Synced Lyrics',
        keywords: 'music songs lyrics offline audio',
        icon: Music2,
        run: () => go('music'),
      },
      {
        id: 'nav_entertainment',
        label: 'Cinema & 10 Arcade Games',
        subtitle: 'Video Player, Piano & Games',
        keywords: 'cinema video games arcade',
        icon: Film,
        run: () => go('entertainment'),
      },
      {
        id: 'nav_discovery',
        label: 'For You & Quotes (አማርኛ / Afaan Oromo)',
        subtitle: 'Wisdom Library & Live Discovery',
        keywords: 'quotes discovery amharic oromo wisdom',
        icon: Compass,
        run: () => go('discovery'),
      },
      {
        id: 'nav_mirror',
        label: 'Mirror of Myself & Shadow Vault',
        subtitle: 'Promises, Skills, Shame Vault & Passwords',
        keywords: 'mirror vault passwords shame diary roadmap',
        icon: ShieldCheck,
        run: () => go('mirror'),
      },
      {
        id: 'nav_widgets_studio',
        label: 'Widgets Studio (120 Combinations)',
        subtitle: '15 Live Engines × 8 Designer Skins — Pin to Home Grid',
        keywords: 'widgets studio skins clock salah budget customize grid',
        icon: LayoutGrid,
        run: () => go('widgets_studio'),
      },
      {
        id: 'nav_brand_collection',
        label: 'Harun Brand Collection',
        subtitle: 'Showcase Gallery, QR Deep Links & Promo Card PNGs',
        keywords: 'brand collection products share qr promo card showcase',
        icon: Layers,
        run: () => go('brand_collection'),
      },
      {
        id: 'nav_settings',
        label: 'Customizer & Devices',
        subtitle: 'Logo, Wallpaper, Security & Backups',
        keywords: 'settings customizer backup security theme',
        icon: Settings,
        run: () => go('settings'),
      },
      {
        id: 'act_briefing',
        label: 'Play 20s Daily Audio Briefing',
        subtitle: 'Spruce reads grades, budget & next prayer',
        keywords: 'briefing audio voice spruce',
        icon: Volume2,
        run: () => {
          playDailyBriefing();
          onClose();
        },
      },
      {
        id: 'act_devices',
        label: 'Open Active Devices Manager',
        subtitle: 'Review active sessions & trusted devices',
        keywords: 'devices sessions security',
        icon: MonitorSmartphone,
        run: () => {
          openDevicesManager();
          onClose();
        },
      },
      {
        id: 'act_lock',
        label: 'Lock Vault Immediately',
        subtitle: 'Clear decrypted session from memory',
        keywords: 'lock logout panic',
        icon: Lock,
        run: () => {
          onClose();
          lockSession('Locked via Command Palette.');
        },
      },
    ];

    // Dynamically index categorized Laws of Wisdom & Wisdom Rules (Ctrl+K search)
    (vault?.featuresV8?.lawsOfWisdom || []).forEach((law) => {
      list.push({
        id: `low_${law.id}`,
        label: `Law of Wisdom (${law.category}): ${law.rule.slice(0, 68)}${law.rule.length > 68 ? '…' : ''}`,
        subtitle: 'Jump to Mirror -> Wisdom & Focus Board',
        keywords: `law wisdom rule principle ${law.category} ${law.rule}`.toLowerCase(),
        icon: Scale,
        run: () => go('mirror'),
      });
    });

    (vault?.featuresV7?.wisdomRules || []).forEach((wr) => {
      list.push({
        id: `wr_${wr.id}`,
        label: `Codex Rule: ${wr.rule.slice(0, 72)}${wr.rule.length > 72 ? '…' : ''}`,
        subtitle: `Source: ${wr.source} — Jump to Mirror`,
        keywords: `codex rule wisdom ${wr.source} ${wr.rule}`.toLowerCase(),
        icon: Scale,
        run: () => go('mirror'),
      });
    });

    if (user?.role === 'owner') {
      list.splice(14, 0, {
        id: 'nav_admin',
        label: 'Admin Approvals Console',
        subtitle: 'Approve or manage registered users',
        keywords: 'admin approvals users owner',
        icon: UserCheck,
        run: () => go('admin'),
      });
    }

    return list;
  }, [lockSession, onClose, openDevicesManager, playDailyBriefing, setActiveView, user?.role, vault?.featuresV7?.wisdomRules, vault?.featuresV8?.lawsOfWisdom]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.keywords.toLowerCase().includes(q)
    );
  }, [commands, query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => (filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[selectedIdx]) {
      e.preventDefault();
      SoundFX.click();
      filtered[selectedIdx].run();
    }
  };

  return (
    <div
      className="fixed inset-0 z-modal bg-black/80 backdrop-blur-md flex items-start justify-center p-4 pt-16 sm:pt-24 no-print"
      onClick={onClose}
    >
      <div
        className="glass-panel rounded-3xl w-full max-w-lg border border-[#00F0FF]/35 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-white/10 bg-[#06080F]/70">
          <Search className="w-4 h-4 text-[#00F0FF] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            placeholder="Jump to module or action (e.g. What They Say, Have to Buy, School)..."
            className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-white outline-none placeholder:text-slate-500"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Command Palette"
            className="min-w-[34px] min-h-[34px] rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">No matching commands found.</div>
          ) : (
            filtered.map((cmd, idx) => {
              const Icon = cmd.icon;
              const selected = idx === selectedIdx;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onClick={() => {
                    SoundFX.click();
                    cmd.run();
                  }}
                  className={`w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-left cursor-pointer transition ${
                    selected
                      ? 'bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-white'
                      : 'border border-transparent text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center text-[#00F0FF] shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white truncate">{cmd.label}</div>
                    <div className="text-[11px] text-slate-400 truncate">{cmd.subtitle}</div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
