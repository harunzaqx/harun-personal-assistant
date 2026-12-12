import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Compass,
  Download,
  Film,
  GraduationCap,
  Inbox,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  Menu,
  MessageSquareQuote,
  MonitorSmartphone,
  MoonStar,
  Music2,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  UserCheck,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { VaultProvider, useVault } from './context/VaultContext';
import { MusicProvider } from './context/MusicContext';
import { AIProvider } from './context/AIContext';
import { AuthGate } from './components/AuthGate';
import { BrandLogo, DynamicHeadUpdater } from './components/Logo';
import { LiveWallpaper } from './components/LiveWallpaper';
import { MiniPlayer } from './components/MiniPlayer';
import { FloatingAIOrb } from './components/FloatingAIOrb';
import { AdminPanel } from './components/AdminPanel';
import { CommandPalette } from './components/CommandPalette';
import { NotificationCenter } from './components/NotificationCenter';
import { DashboardView } from './views/DashboardView';
import { SchoolView } from './views/SchoolView';
import { IbadaView } from './views/IbadaView';
import { MusicView } from './views/MusicView';
import { EntertainmentView } from './views/EntertainmentView';
import { AIAgentView } from './views/AIAgentView';
import { DiscoveryView } from './views/DiscoveryView';
import { LifeMirrorView } from './views/LifeMirrorView';
import { FinanceStorageView } from './views/FinanceStorageView';
import { WhatTheySayView } from './views/WhatTheySayView';
import { HaveToBuyView } from './views/HaveToBuyView';
import { SettingsView } from './views/SettingsView';
import { WidgetsStudioView } from './views/WidgetsStudioView';
import { BrandCollectionView } from './views/BrandCollectionView';
import { BrainDumpQuickModal } from './components/BrainDumpQuickModal';
import { ViewId } from './types/vault';
import { SoundFX } from './utils/soundfx';
import { usePWAInstall } from './hooks/usePWAInstall';

const NAV_ITEMS: Array<{ id: ViewId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Home OS', icon: LayoutDashboard },
  { id: 'school', label: 'School 100%', icon: GraduationCap },
  { id: 'ibada', label: 'Ibada', icon: MoonStar },
  { id: 'what_they_say', label: 'What They Say', icon: MessageSquareQuote },
  { id: 'have_to_buy', label: 'Have to Buy', icon: ShoppingBag },
  { id: 'music', label: 'Music', icon: Music2 },
  { id: 'entertainment', label: 'Cinema & Games', icon: Film },
  { id: 'ai', label: 'Spruce AI', icon: Bot },
  { id: 'discovery', label: 'For You & Quotes', icon: Compass },
  { id: 'mirror', label: 'Mirror & Vaults', icon: ShieldCheck },
  { id: 'finance', label: 'Budget & Cloud', icon: Wallet },
  { id: 'widgets_studio', label: 'Widgets Studio', icon: LayoutGrid },
  { id: 'brand_collection', label: 'Brand Collection', icon: Layers },
  { id: 'settings', label: 'Customizer', icon: Settings },
];

const LifeOSShell: React.FC = () => {
  const {
    user,
    vault,
    activeView,
    setActiveView,
    canGoBack,
    goBack,
    registerBackHandler,
    unregisterBackHandler,
    lockSession,
    updateVault,
    isPrivacyBlurred,
    pendingApprovalCount,
    activeDevicesCount,
    openDevicesManager,
  } = useVault();

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [brainDumpOpen, setBrainDumpOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (brainDumpOpen) {
      registerBackHandler('brain_dump_modal', () => setBrainDumpOpen(false));
    } else {
      unregisterBackHandler('brain_dump_modal');
    }
    return () => unregisterBackHandler('brain_dump_modal');
  }, [brainDumpOpen, registerBackHandler, unregisterBackHandler]);

  useEffect(() => {
    if (mobileMenuOpen) {
      registerBackHandler('mobile_drawer', () => setMobileMenuOpen(false));
    } else {
      unregisterBackHandler('mobile_drawer');
    }
    return () => unregisterBackHandler('mobile_drawer');
  }, [mobileMenuOpen, registerBackHandler, unregisterBackHandler]);

  useEffect(() => {
    if (commandPaletteOpen) {
      registerBackHandler('command_palette', () => setCommandPaletteOpen(false));
    } else {
      unregisterBackHandler('command_palette');
    }
    return () => unregisterBackHandler('command_palette');
  }, [commandPaletteOpen, registerBackHandler, unregisterBackHandler]);

  useEffect(() => {
    if (showIOSGuide) {
      registerBackHandler('ios_pwa_guide', () => setShowIOSGuide(false));
    } else {
      unregisterBackHandler('ios_pwa_guide');
    }
    return () => unregisterBackHandler('ios_pwa_guide');
  }, [showIOSGuide, registerBackHandler, unregisterBackHandler]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    const locked = !vault || !user;
    if (locked) {
      document.body.classList.add('lifeos-print-blocked');
    } else {
      document.body.classList.remove('lifeos-print-blocked');
    }
    return () => {
      document.body.classList.remove('lifeos-print-blocked');
    };
  }, [user, vault]);

  if (!vault || !user) {
    return <AuthGate />;
  }

  const allNavItems =
    user.role === 'owner'
      ? [...NAV_ITEMS, { id: 'admin' as ViewId, label: 'Admin Approvals', icon: UserCheck }]
      : NAV_ITEMS;

  return (
    <div className={`min-h-screen w-full relative text-slate-100 ${isPrivacyBlurred ? 'privacy-blur-active' : ''}`}>
      <DynamicHeadUpdater settings={vault.settings} />
      <LiveWallpaper settings={vault.settings} />

      {/* STICKY TOP QUICK-BAR (z-topbar) */}
      <header className="sticky top-0 z-topbar w-full h-14 px-3 py-2 sm:px-4 lg:px-6 glass-panel border-b border-white/10 flex items-center justify-between gap-2 overflow-hidden no-print">
        <div className="flex items-center gap-1.5 sm:gap-2.5 flex-1 min-w-0 overflow-hidden">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open Navigation Menu"
            className="lg:hidden min-w-[40px] min-h-[40px] rounded-xl bg-white/5 flex items-center justify-center text-white shrink-0 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          {canGoBack && (
            <button
              type="button"
              onClick={goBack}
              aria-label="Go Back"
              title="Go Back"
              className="min-w-[44px] min-h-[44px] px-2 sm:px-3 rounded-xl bg-[#00F0FF]/12 hover:bg-[#00F0FF]/20 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Back</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveView('dashboard')}
            className="flex items-center flex-1 min-w-0 overflow-hidden text-left cursor-pointer"
          >
            <BrandLogo settings={vault.settings} size={30} showWordmark />
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isOnline && (
            <span className="px-2 py-1 rounded-lg bg-[#F5B041]/20 border border-[#F5B041]/40 text-[#F5B041] text-[10px] font-bold whitespace-nowrap">
              Offline
            </span>
          )}

          {!isInstalled && (isInstallable || isIOS) && (
            <button
              type="button"
              onClick={() => (isInstallable ? install() : setShowIOSGuide(true))}
              title="Install App"
              className="min-w-[40px] min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Install App</span>
            </button>
          )}

          {user.role === 'owner' && (
            <button
              type="button"
              onClick={() => setActiveView('admin')}
              title="Approvals Console"
              className={`min-w-[40px] min-h-[40px] px-2.5 sm:px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                pendingApprovalCount > 0
                  ? 'bg-[#F5B041]/20 border-[#F5B041]/50 text-[#F5B041]'
                  : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Approvals</span>
              {pendingApprovalCount > 0 && <span>({pendingApprovalCount})</span>}
            </button>
          )}

          <button
            type="button"
            onClick={openDevicesManager}
            title="Active Devices Manager"
            className="min-w-[40px] min-h-[40px] px-2 sm:px-3 rounded-xl bg-emerald-500/12 border border-emerald-400/35 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap hover:bg-emerald-500/20 transition"
          >
            <MonitorSmartphone className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">Devices:</span>
            <span className="font-mono">{activeDevicesCount}</span>
            <span className="hidden sm:inline">Active</span>
          </button>

          <button
            type="button"
            id="v8_brain_dump_btn"
            onClick={() => {
              SoundFX.click();
              setBrainDumpOpen(true);
            }}
            title="Brain Dump Auto-Sorter"
            className="min-w-[40px] min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-[#00F0FF]/12 hover:bg-[#00F0FF]/20 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition"
          >
            <Inbox className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">Brain Dump</span>
          </button>

          <NotificationCenter />

          <button
            type="button"
            onClick={() =>
              updateVault((p) => ({ ...p, settings: { ...p.settings, soundFxEnabled: !p.settings.soundFxEnabled } }))
            }
            title="Toggle SoundFX"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
          >
            {vault.settings.soundFxEnabled ? <Volume2 className="w-4 h-4 text-[#00F0FF]" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
          </button>

          <button
            type="button"
            onClick={() => lockSession('Locked manually.')}
            title="Lock Vault (ESC)"
            className="min-w-[40px] min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Lock</span>
          </button>
        </div>
      </header>

      {/* DESKTOP SIDEBAR (z-nav) */}
      <aside className="hidden lg:flex fixed top-14 left-0 bottom-0 w-64 z-nav glass-panel border-r border-white/10 flex-col justify-between p-4 no-print">
        <div className="flex flex-col min-h-0 flex-1 space-y-2">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            className="w-full min-h-[38px] px-3 rounded-xl bg-black/45 border border-white/10 hover:border-[#00F0FF]/40 flex items-center justify-between text-xs text-slate-400 cursor-pointer shrink-0"
          >
            <span className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-[#00F0FF]" /> Quick Jump
            </span>
            <kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[10px] text-slate-300">Ctrl+K</kbd>
          </button>

          <nav className="space-y-1 overflow-y-auto pr-1">
            {allNavItems.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  className={`w-full min-h-[42px] px-3.5 rounded-xl flex items-center gap-3 text-xs font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-[#00F0FF]/20 to-transparent text-[#00F0FF] border border-[#00F0FF]/40'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-3 border-t border-white/10 text-[11px] text-slate-400">
          <div className="font-semibold text-white truncate">{user.fullName}</div>
          <div className="truncate font-mono">@{user.username}</div>
        </div>
      </aside>

      {/* SINGLE-ACTIVE-VIEW MAIN CONTENT (z-base) */}
      <main id="mainContent" className="relative z-base lg:pl-64 min-h-[calc(100vh-3.5rem)]">
        <div className="max-w-7xl mx-auto p-4 sm:p-6 min-w-0">
          {activeView === 'dashboard' && <DashboardView />}
          {activeView === 'school' && <SchoolView />}
          {activeView === 'ibada' && <IbadaView />}
          {activeView === 'what_they_say' && <WhatTheySayView />}
          {activeView === 'have_to_buy' && <HaveToBuyView />}
          {activeView === 'music' && <MusicView />}
          {activeView === 'entertainment' && <EntertainmentView />}
          {activeView === 'ai' && <AIAgentView />}
          {activeView === 'discovery' && <DiscoveryView />}
          {activeView === 'mirror' && <LifeMirrorView />}
          {activeView === 'finance' && <FinanceStorageView />}
          {activeView === 'widgets_studio' && <WidgetsStudioView />}
          {activeView === 'brand_collection' && <BrandCollectionView />}
          {activeView === 'settings' && <SettingsView />}
          {activeView === 'admin' && user.role === 'owner' && <AdminPanel />}
        </div>
      </main>

      {/* MOBILE THUMB-ZONE BOTTOM BAR (solid #06080F, z-200) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-[200] h-14 bg-[#06080F] border-t border-white/10 grid grid-cols-5 items-center no-print">
        {[
          { id: 'dashboard' as ViewId, label: 'Home', icon: LayoutDashboard },
          { id: 'school' as ViewId, label: 'School', icon: GraduationCap },
          { id: 'ibada' as ViewId, label: 'Ibada', icon: MoonStar },
          { id: 'music' as ViewId, label: 'Music', icon: Music2 },
          { id: 'ai' as ViewId, label: 'Spruce', icon: Bot },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer ${
                active ? 'text-[#00F0FF]' : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* MOBILE FULL MODULE DRAWER */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-modal bg-black/80 backdrop-blur-md flex no-print">
          <div className="w-72 bg-[#080C17] border-r border-white/10 p-5 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <BrandLogo settings={vault.settings} size={30} showWordmark />
                <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-2 text-slate-400 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setCommandPaletteOpen(true);
                }}
                className="w-full min-h-[40px] px-3 rounded-xl bg-black/45 border border-white/10 flex items-center justify-between text-xs text-slate-300 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 text-[#00F0FF]" /> Quick Search
                </span>
                <span className="font-mono text-[10px] text-slate-400">Ctrl+K</span>
              </button>
              <div className="space-y-1">
                {allNavItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveView(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-xs font-semibold cursor-pointer ${
                        activeView === item.id ? 'bg-[#00F0FF]/20 text-[#00F0FF]' : 'text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* iOS PWA Install Guide */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-modal bg-black/75 flex items-center justify-center p-4 no-print">
          <div className="glass-panel rounded-2xl p-6 max-w-sm w-full space-y-3">
            <h3 className="font-display font-bold text-white">Install Harun Personal Assistant</h3>
            <p className="text-xs text-slate-300">
              1. Tap the <strong>Share</strong> icon in Safari.<br />
              2. Tap <strong>Add to Home Screen</strong> for standalone offline access.
            </p>
            <button type="button" onClick={() => setShowIOSGuide(false)} className="w-full min-h-[42px] rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer">
              Got It
            </button>
          </div>
        </div>
      )}

      <CommandPalette open={commandPaletteOpen} onClose={() => setCommandPaletteOpen(false)} />
      <BrainDumpQuickModal open={brainDumpOpen} onClose={() => setBrainDumpOpen(false)} />
      <FloatingAIOrb />
      <MiniPlayer />
    </div>
  );
};

export default function App() {
  return (
    <VaultProvider>
      <MusicProvider>
        <AIProvider>
          <LifeOSShell />
        </AIProvider>
      </MusicProvider>
    </VaultProvider>
  );
}
