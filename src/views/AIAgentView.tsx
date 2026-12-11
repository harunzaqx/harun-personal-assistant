import React, { useEffect, useRef, useState } from 'react';
import { Brain, Mic, MicOff, PhoneCall, Plus, Send, Trash2, Volume2, VolumeX } from 'lucide-react';
import { useAI } from '../context/AIContext';
import { useVault } from '../context/VaultContext';
import { AIVibeMode } from '../types/vault';
import { SoundFX } from '../utils/soundfx';

export const AIAgentView: React.FC = () => {
  const { vault, updateVault } = useVault();
  const {
    isSpeaking,
    isVoiceCallActive,
    availableVoices,
    selectedSpruceVoice,
    speakAsSpruce,
    stopSpeaking,
    playDailyBriefing,
    toggleVoiceCall,
    sendMessageToSpruce,
    sending,
    lastTranscript,
  } = useAI();

  const [input, setInput] = useState('');
  const [newMemoryFact, setNewMemoryFact] = useState('');
  const orbCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [vault?.aiChatHistory.length]);

  // Animated Spruce Waveform Orb
  useEffect(() => {
    const canvas = orbCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let rafId = 0;
    let phase = 0;

    const render = () => {
      if (!document.hidden) {
        phase += isSpeaking || isVoiceCallActive ? 0.09 : 0.025;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const cx = canvas.width / 2;
        const cy = canvas.height / 2;
        const baseR = 46;

        for (let ring = 0; ring < 3; ring++) {
          ctx.beginPath();
          for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.1) {
            const amp = isSpeaking ? 9 : isVoiceCallActive ? 6 : 2;
            const r = baseR + ring * 10 + Math.sin(a * 4 + phase + ring) * amp;
            const x = cx + Math.cos(a) * r;
            const y = cy + Math.sin(a) * r;
            if (a === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = ring === 0 ? '#00F0FF' : ring === 1 ? '#F5B041' : 'rgba(16,185,129,0.5)';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
      rafId = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(rafId);
  }, [isSpeaking, isVoiceCallActive]);

  if (!vault) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || sending) return;
    const txt = input.trim();
    setInput('');
    SoundFX.click();
    const reply = await sendMessageToSpruce(txt);
    if (reply) speakAsSpruce(reply);
  };

  const vibes: Array<{ id: AIVibeMode; label: string }> = [
    { id: 'adaptive', label: 'Adaptive Blend' },
    { id: 'bro', label: 'Real Bro & Street-Smart' },
    { id: 'friend', label: 'Real Friend' },
    { id: 'executive', label: 'Executive Manager' },
  ];

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Harun AI — “Spruce” Voice Companion</h1>
          <p className="text-sm text-slate-400">
            Voice: <span className="text-[#00F0FF]">{selectedSpruceVoice?.name || 'System US English Male'}</span> · Live 2-way voice, memory & action executor.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => speakAsSpruce('Hey Harun, Spruce here. Locked in and ready to build with you today.')}
            className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Volume2 className="w-4 h-4 text-[#00F0FF]" /> Test Spruce Voice
          </button>
          <button
            type="button"
            onClick={playDailyBriefing}
            className="min-h-[44px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <PhoneCall className="w-4 h-4" /> Play 20s Daily Briefing
          </button>
          {isSpeaking && (
            <button
              type="button"
              onClick={stopSpeaking}
              className="min-h-[44px] px-3 rounded-xl bg-rose-500/20 text-rose-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <VolumeX className="w-4 h-4" /> Mute
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Waveform Orb + Vibe Switcher + Voice Selector + Long-Term Memory */}
        <div className="lg:col-span-5 space-y-5">
          <div className="glass-panel rounded-3xl p-6 flex flex-col items-center text-center gap-4">
            <canvas ref={orbCanvasRef} width={180} height={180} className="w-40 h-40" />
            <button
              type="button"
              onClick={toggleVoiceCall}
              className={`min-h-[48px] px-6 rounded-2xl font-bold text-sm flex items-center gap-2 cursor-pointer transition ${
                isVoiceCallActive
                  ? 'bg-rose-500 text-white'
                  : 'bg-gradient-to-r from-[#00F0FF] to-[#0EA5E9] text-slate-950'
              }`}
            >
              {isVoiceCallActive ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              {isVoiceCallActive ? 'End Live Voice Call' : 'Start Two-Way Voice Call'}
            </button>
            {lastTranscript && (
              <div className="text-xs text-slate-400">Last heard: “{lastTranscript}”</div>
            )}

            <div className="w-full pt-3 border-t border-white/10 space-y-2 text-left">
              <div className="text-xs font-semibold text-slate-300">Personality Vibe Mode</div>
              <div className="grid grid-cols-2 gap-1.5">
                {vibes.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      SoundFX.click();
                      updateVault((prev) => ({ ...prev, settings: { ...prev.settings, aiVibe: v.id } }));
                    }}
                    className={`min-h-[40px] px-2.5 rounded-xl text-xs font-semibold cursor-pointer ${
                      vault.settings.aiVibe === v.id ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <div className="pt-2">
                <label className="block text-[11px] text-slate-400 mb-1">Override Device Voice (en-US Male recommended)</label>
                <select
                  value={vault.settings.spruceVoiceName}
                  onChange={(e) =>
                    updateVault((prev) => ({ ...prev, settings: { ...prev.settings, spruceVoiceName: e.target.value } }))
                  }
                  className="w-full min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                >
                  <option value="">Auto-Select Best Spruce Male Voice</option>
                  {availableVoices.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* What My AI Remembers About Me */}
          <div className="glass-panel rounded-3xl p-5 space-y-3">
            <div className="flex items-center gap-2 font-display font-bold text-white text-sm">
              <Brain className="w-4 h-4 text-[#F5B041]" /> What My AI Remembers About Me
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newMemoryFact.trim()) return;
                updateVault((prev) => ({
                  ...prev,
                  aiMemory: [
                    { id: `mem_${Date.now()}`, fact: newMemoryFact.trim(), category: 'Personal', createdAt: new Date().toISOString().slice(0, 10) },
                    ...prev.aiMemory,
                  ],
                }));
                setNewMemoryFact('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newMemoryFact}
                onChange={(e) => setNewMemoryFact(e.target.value)}
                placeholder="Teach Spruce a fact, goal, or preference..."
                className="flex-1 min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
              <button type="submit" className="min-h-[40px] px-3 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer">
                <Plus className="w-4 h-4" />
              </button>
            </form>
            <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
              {vault.aiMemory.map((m) => (
                <div key={m.id} className="p-2.5 rounded-xl bg-black/40 border border-white/10 text-xs flex items-start justify-between gap-2">
                  <span className="text-slate-200">{m.fact}</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateVault((prev) => ({
                        ...prev,
                        aiMemory: prev.aiMemory.filter((x) => x.id !== m.id),
                      }))
                    }
                    className="text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Conversational Chat & Action Executor */}
        <div className="lg:col-span-7 glass-panel rounded-3xl p-4 sm:p-5 flex flex-col min-h-[440px] h-[540px] sm:h-[640px] min-w-0">
          <div className="flex flex-wrap gap-1.5 pb-3 border-b border-white/10 shrink-0">
            {[
              'How are my grades and rank?',
              'What is my safe-to-spend today?',
              'When is the next prayer?',
              'Add task Solve 10 Economics graphs',
              'Log expense 120 ETB for coffee',
            ].map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => setInput(prompt)}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-[11px] text-slate-300 cursor-pointer"
              >
                {prompt}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 py-4 pr-1">
            {vault.aiChatHistory.length === 0 ? (
              <div className="text-center text-sm text-slate-400 py-16">
                Ask Spruce anything about your grades, Shashemene prayer schedule, budget, or say “Add task ...” / “Mark Asr”.
              </div>
            ) : (
              vault.aiChatHistory.map((msg, i) => (
                <div
                  key={`${msg.ts}_${i}`}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#00F0FF] text-slate-950 font-medium'
                        : 'bg-white/10 text-slate-100 border border-white/10'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={handleSend} className="flex gap-2 pt-3 border-t border-white/10 shrink-0">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Talk to Spruce (or command: Add task..., Log expense..., Mark Fajr)..."
              className="flex-1 min-h-[46px] px-4 rounded-xl bg-black/50 border border-white/15 text-sm text-white focus:border-[#00F0FF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending}
              className="min-h-[46px] px-5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-4 h-4" /> {sending ? 'Thinking...' : 'Send'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
