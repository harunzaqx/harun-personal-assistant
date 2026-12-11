import React from 'react';
import { Mic, MicOff, Sparkles } from 'lucide-react';
import { useAI } from '../context/AIContext';
import { useVault } from '../context/VaultContext';
import { useMusic } from '../context/MusicContext';

export const FloatingAIOrb: React.FC = () => {
  const { setActiveView, activeView } = useVault();
  const { isVoiceCallActive, isSpeaking, toggleVoiceCall } = useAI();
  const { currentTrack } = useMusic();

  if (activeView === 'ai') return null;

  // Position cleanly above the bottom nav (84px) or docked MiniPlayer (152px)
  const bottomPosClass = currentTrack ? 'bottom-[152px] lg:bottom-24' : 'bottom-[84px] lg:bottom-6';

  return (
    <div className={`fixed ${bottomPosClass} right-4 z-[210] flex items-center gap-2 no-print transition-all duration-200`}>
      <button
        type="button"
        onClick={toggleVoiceCall}
        title={isVoiceCallActive ? 'End Voice Call with Spruce' : 'Quick Voice Call with Spruce'}
        className={`w-[46px] h-[46px] rounded-full shadow-2xl border flex items-center justify-center cursor-pointer transition ${
          isVoiceCallActive
            ? 'bg-rose-500 border-rose-300 text-white scale-110 opacity-100'
            : isSpeaking
            ? 'bg-[#F5B041] border-amber-200 text-slate-950 opacity-100'
            : 'bg-[#0A101F]/90 border-[#00F0FF]/50 text-[#00F0FF] opacity-80 hover:opacity-100 hover:scale-105'
        }`}
      >
        {isVoiceCallActive ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
      </button>
      <button
        type="button"
        onClick={() => setActiveView('ai')}
        title="Open Harun AI (Spruce)"
        className="hidden sm:flex min-h-[44px] px-3.5 rounded-full glass-panel border border-[#00F0FF]/40 text-xs font-semibold text-white items-center gap-1.5 cursor-pointer hover:border-[#00F0FF]"
      >
        <Sparkles className="w-3.5 h-3.5 text-[#00F0FF]" />
        Spruce AI
      </button>
    </div>
  );
};
