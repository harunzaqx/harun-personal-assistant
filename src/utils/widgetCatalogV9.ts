import { WidgetEngineIdV9, WidgetSkinIdV9, WidgetSizeV9 } from '../types/vault';

export type WidgetCategoryV9 =
  | 'All'
  | 'Clocks & Dates'
  | 'School & Study'
  | 'Ibada & Spiritual'
  | 'Finance & Goals'
  | 'Media & AI'
  | 'Health & Life';

export interface WidgetEngineDefV9 {
  id: WidgetEngineIdV9;
  title: string;
  subtitle: string;
  category: Exclude<WidgetCategoryV9, 'All'>;
  defaultSize: WidgetSizeV9;
}

export interface WidgetSkinDefV9 {
  id: WidgetSkinIdV9;
  label: string;
  cardClass: string;
  accentHex: string;
  badgeClass: string;
}

export const WIDGET_CATEGORIES_V9: WidgetCategoryV9[] = [
  'All',
  'Clocks & Dates',
  'School & Study',
  'Ibada & Spiritual',
  'Finance & Goals',
  'Media & AI',
  'Health & Life',
];

export const WIDGET_ENGINES_V9: WidgetEngineDefV9[] = [
  {
    id: 'eat_clock_calendar',
    title: 'Shashemene EAT Clock & Calendar',
    subtitle: 'Real-time UTC+3 clock with Ethiopian & Gregorian calendar sync',
    category: 'Clocks & Dates',
    defaultSize: '2x1',
  },
  {
    id: 'semester_pulse',
    title: '8-Subject Semester Average',
    subtitle: 'Live earned vs possible score + class rank standing',
    category: 'School & Study',
    defaultSize: '1x1',
  },
  {
    id: 'subject_gpa_meter',
    title: 'Weakest Subject Alert Meter',
    subtitle: 'Flags your lowest-scoring subject & distance to target',
    category: 'School & Study',
    defaultSize: '1x1',
  },
  {
    id: 'next_exam_guard',
    title: 'Next Exam Countdown & Readiness',
    subtitle: 'Days left to your next exam + checklist completion pulse',
    category: 'School & Study',
    defaultSize: '2x1',
  },
  {
    id: 'cornell_flashcard_prompt',
    title: 'Active Recall Flashcard Drill',
    subtitle: 'Interactive 1-tap question reveal right on your home grid',
    category: 'School & Study',
    defaultSize: '2x1',
  },
  {
    id: 'next_salah_countdown',
    title: 'Shashemene Next Salah Live',
    subtitle: 'Live countdown to upcoming Fard Salah + daily Fard log',
    category: 'Ibada & Spiritual',
    defaultSize: '1x1',
  },
  {
    id: 'golden_hour_barakah',
    title: 'Fajr Golden Hour Barakah',
    subtitle: 'Tracks blessed pre-sunrise streaks & quick check-in',
    category: 'Ibada & Spiritual',
    defaultSize: '1x1',
  },
  {
    id: 'digital_tasbih_tap',
    title: 'Instant Digital Tasbih',
    subtitle: '1-tap SubhanAllah / Alhamdulillah counter synced to vault',
    category: 'Ibada & Spiritual',
    defaultSize: '1x1',
  },
  {
    id: 'safe_to_spend_daily',
    title: 'Daily Safe-to-Spend (ETB)',
    subtitle: 'Real-time safe allowance today based on remaining month budget',
    category: 'Finance & Goals',
    defaultSize: '1x1',
  },
  {
    id: 'have_to_buy_progress',
    title: 'Top Purchase Goal Tracker',
    subtitle: 'Progress toward your next planned purchase item',
    category: 'Finance & Goals',
    defaultSize: '2x1',
  },
  {
    id: 'music_lyrics_line',
    title: 'Music & Live Lyrics Bar',
    subtitle: 'Current playing song, play/pause toggle & current lyric line',
    category: 'Media & AI',
    defaultSize: '2x1',
  },
  {
    id: 'spruce_instant_ask',
    title: 'Spruce AI Mini Prompt',
    subtitle: 'Send rapid questions directly to Harun AI companion',
    category: 'Media & AI',
    defaultSize: '2x2',
  },
  {
    id: 'hydration_counter',
    title: 'Daily Hydration & Focus Pulse',
    subtitle: '1-tap +250ml water tracker toward 2,500ml goal',
    category: 'Health & Life',
    defaultSize: '1x1',
  },
  {
    id: 'xp_rank_habit_ring',
    title: 'Discipline Rank & XP Progress',
    subtitle: 'Displays RPG rank title, level, XP & challenge streak',
    category: 'Health & Life',
    defaultSize: '2x1',
  },
  {
    id: 'family_care_pulse',
    title: 'Honor & Connect Family Pulse',
    subtitle: 'Tracks days since last check-in with 1-tap care credit',
    category: 'Health & Life',
    defaultSize: '1x1',
  },
];

export const WIDGET_SKINS_V9: WidgetSkinDefV9[] = [
  {
    id: 'obsidian_glass',
    label: 'Obsidian Glass',
    cardClass: 'bg-[#0B1120]/85 backdrop-blur-xl border border-white/15 text-white',
    accentHex: '#00F0FF',
    badgeClass: 'bg-white/10 text-slate-200',
  },
  {
    id: 'cyber_cyan',
    label: 'Cyber Cyan Neon',
    cardClass: 'bg-[#071526]/90 backdrop-blur-xl border border-[#00F0FF]/45 shadow-lg shadow-[#00F0FF]/10 text-white',
    accentHex: '#00F0FF',
    badgeClass: 'bg-[#00F0FF]/20 text-[#00F0FF]',
  },
  {
    id: 'royal_gold',
    label: 'Royal Gold Luxury',
    cardClass: 'bg-gradient-to-br from-[#191308]/95 to-[#0B0E17]/95 border border-[#F5B041]/45 shadow-lg shadow-[#F5B041]/10 text-white',
    accentHex: '#F5B041',
    badgeClass: 'bg-[#F5B041]/20 text-[#F5B041]',
  },
  {
    id: 'emerald_spiritual',
    label: 'Emerald Spiritual',
    cardClass: 'bg-gradient-to-br from-[#071B14]/95 to-[#080F14]/95 border border-[#10B981]/45 shadow-lg shadow-[#10B981]/10 text-white',
    accentHex: '#10B981',
    badgeClass: 'bg-[#10B981]/20 text-emerald-300',
  },
  {
    id: 'minimal_matte',
    label: 'Minimalist Matte',
    cardClass: 'bg-[#0D1119] border border-slate-700/70 text-slate-100',
    accentHex: '#E2E8F0',
    badgeClass: 'bg-slate-800 text-slate-300',
  },
  {
    id: 'holographic_grad',
    label: 'Holographic Gradient',
    cardClass: 'bg-gradient-to-br from-[#0B1C2C]/90 via-[#15122D]/90 to-[#1F150B]/90 border border-[#00F0FF]/35 text-white',
    accentHex: '#38BDF8',
    badgeClass: 'bg-[#00F0FF]/15 text-[#F5B041]',
  },
  {
    id: 'retro_terminal',
    label: 'Retro Terminal',
    cardClass: 'bg-[#040806] border border-emerald-400/50 font-mono text-emerald-200',
    accentHex: '#34D399',
    badgeClass: 'bg-emerald-950 text-emerald-300 border border-emerald-500/40',
  },
  {
    id: 'compact_pill',
    label: 'Compact Pill',
    cardClass: 'bg-white/[0.06] backdrop-blur-md border border-white/20 rounded-full px-5 text-white',
    accentHex: '#F5B041',
    badgeClass: 'bg-white/10 text-white',
  },
];

export const TOTAL_WIDGET_COMBINATIONS_V9 = WIDGET_ENGINES_V9.length * WIDGET_SKINS_V9.length; // 15 * 8 = 120
