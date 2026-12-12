import React, { useMemo, useState } from 'react';
import { Check, Layers, LayoutGrid, Plus, Search, Sparkles } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { createDefaultFeaturesV9 } from '../data/seedData';
import { WidgetSizeV9, WidgetSkinIdV9 } from '../types/vault';
import {
  TOTAL_WIDGET_COMBINATIONS_V9,
  WIDGET_CATEGORIES_V9,
  WIDGET_ENGINES_V9,
  WIDGET_SKINS_V9,
  WidgetCategoryV9,
} from '../utils/widgetCatalogV9';
import { WidgetRendererV9 } from '../components/WidgetRendererV9';
import { SoundFX } from '../utils/soundfx';

export const WidgetsStudioView: React.FC = () => {
  const { vault, updateVault, setActiveView } = useVault();
  const [category, setCategory] = useState<WidgetCategoryV9>('All');
  const [search, setSearch] = useState('');
  const [selectedSkin, setSelectedSkin] = useState<WidgetSkinIdV9>('obsidian_glass');
  const [selectedSize, setSelectedSize] = useState<WidgetSizeV9>('1x1');
  const [pinnedToast, setPinnedToast] = useState('');

  const pinnedList = vault?.featuresV9?.pinnedWidgets || [];

  const combinations = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list: Array<{
      engine: (typeof WIDGET_ENGINES_V9)[number];
      skin: (typeof WIDGET_SKINS_V9)[number];
    }> = [];
    for (const engine of WIDGET_ENGINES_V9) {
      if (category !== 'All' && engine.category !== category) continue;
      for (const skin of WIDGET_SKINS_V9) {
        if (selectedSkin !== skin.id && q.length === 0 && category === 'All') {
          // Still include all 120 when viewing All if no search? Actually show all matching!
        }
        if (
          q &&
          !engine.title.toLowerCase().includes(q) &&
          !engine.subtitle.toLowerCase().includes(q) &&
          !skin.label.toLowerCase().includes(q) &&
          !engine.category.toLowerCase().includes(q)
        ) {
          continue;
        }
        list.push({ engine, skin });
      }
    }
    return list;
  }, [category, search, selectedSkin]);

  if (!vault) return null;

  const handlePinCombo = (engineId: (typeof WIDGET_ENGINES_V9)[number]['id'], skinId: WidgetSkinIdV9) => {
    SoundFX.chime();
    updateVault((prev) => {
      const v9 = prev.featuresV9 || createDefaultFeaturesV9();
      const exists = v9.pinnedWidgets.some(
        (p) => p.engineId === engineId && p.skinId === skinId && p.size === selectedSize
      );
      if (exists) return prev;
      return {
        ...prev,
        featuresV9: {
          ...v9,
          pinnedWidgets: [
            ...v9.pinnedWidgets,
            {
              instanceId: `v9p_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              engineId,
              skinId,
              size: selectedSize,
            },
          ],
        },
      };
    });
    const engTitle = WIDGET_ENGINES_V9.find((e) => e.id === engineId)?.title || engineId;
    const skLabel = WIDGET_SKINS_V9.find((s) => s.id === skinId)?.label || skinId;
    setPinnedToast(`Pinned "${engTitle}" (${skLabel} · ${selectedSize}) to Home Screen!`);
  };

  return (
    <div id="v9_widgets_studio" className="space-y-6 pb-24">
      <div className="glass-panel rounded-3xl p-6 border border-[#00F0FF]/25 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[#00F0FF] flex items-center gap-1.5">
            <LayoutGrid className="w-4 h-4" /> Interactive Widget Engine
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1">
            Widgets Studio ({TOTAL_WIDGET_COMBINATIONS_V9} Combinations)
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 mt-1">
            15 real live engines × 8 designer skins across 3 grid sizes. Pin your favorite widgets directly to your Home Dashboard.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setActiveView('dashboard')}
          className="min-h-[44px] px-5 rounded-2xl bg-[#00F0FF] text-slate-950 font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer"
        >
          View Home Grid ({pinnedList.length} Pinned)
        </button>
      </div>

      {/* Category Filter Tabs + Search + Skin/Size Controls */}
      <div className="glass-panel rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap gap-2">
          {WIDGET_CATEGORIES_V9.map((cat) => {
            const count =
              cat === 'All'
                ? TOTAL_WIDGET_COMBINATIONS_V9
                : WIDGET_ENGINES_V9.filter((e) => e.category === cat).length * WIDGET_SKINS_V9.length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  SoundFX.click();
                  setCategory(cat);
                }}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer transition ${
                  category === cat
                    ? 'bg-[#00F0FF] text-slate-950 font-bold'
                    : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {cat} ({count})
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search widget engine or skin..."
              className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
          </div>

          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#F5B041] shrink-0" />
            <select
              value={selectedSkin}
              onChange={(e) => setSelectedSkin(e.target.value as WidgetSkinIdV9)}
              className="flex-1 min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            >
              {WIDGET_SKINS_V9.map((s) => (
                <option key={s.id} value={s.id}>
                  Quick Pin Skin: {s.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400 shrink-0">Pin Size:</span>
            {(['1x1', '2x1', '2x2'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setSelectedSize(sz)}
                className={`flex-1 min-h-[42px] rounded-xl font-mono text-xs font-bold cursor-pointer ${
                  selectedSize === sz ? 'bg-[#F5B041] text-slate-950' : 'bg-white/5 text-slate-300'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>
        </div>
      </div>

      {pinnedToast && (
        <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-300 flex items-center gap-2">
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{pinnedToast}</span>
        </div>
      )}

      {/* Engine Strip for Quick-Pin with Chosen Skin */}
      <div className="space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-300">
          Showing {combinations.length} Styled Combinations ({WIDGET_ENGINES_V9.length} Engines × {WIDGET_SKINS_V9.length} Skins)
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {combinations.map(({ engine, skin }) => {
            const isPinned = pinnedList.some(
              (p) => p.engineId === engine.id && p.skinId === skin.id && p.size === selectedSize
            );
            return (
              <div
                key={`${engine.id}__${skin.id}`}
                className="glass-panel rounded-2xl p-4 border border-white/10 space-y-3 flex flex-col justify-between"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#F5B041]">
                      {engine.category} · {skin.label}
                    </div>
                    <h3 className="font-display font-bold text-white text-sm truncate mt-0.5">{engine.title}</h3>
                    <p className="text-[11px] text-slate-400 line-clamp-1">{engine.subtitle}</p>
                  </div>
                </div>

                <WidgetRendererV9
                  compactPreview
                  widget={{
                    instanceId: `preview_${engine.id}_${skin.id}`,
                    engineId: engine.id,
                    skinId: skin.id,
                    size: '1x1',
                  }}
                />

                <button
                  type="button"
                  onClick={() => handlePinCombo(engine.id, skin.id)}
                  className={`w-full min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                    isPinned
                      ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                      : 'bg-[#00F0FF]/15 hover:bg-[#00F0FF]/25 border border-[#00F0FF]/40 text-[#00F0FF]'
                  }`}
                >
                  {isPinned ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  {isPinned ? `Pinned (${selectedSize})` : `Pin ${skin.label} (${selectedSize})`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
