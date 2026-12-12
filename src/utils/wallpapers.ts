import { SettingsState, WallpaperId } from '../types/vault';
import { getShashemenePrayerTimes } from './ethiopianDate';

export interface WallpaperCatalogItem {
  id: Exclude<WallpaperId, 'custom'>;
  name: string;
  category: 'Cosmic' | 'Cyber' | 'Serenity' | 'Heritage';
  accentHex: string;
  secondaryHex: string;
  bgGradient: string;
}

export const WALLPAPER_CATALOG: WallpaperCatalogItem[] = [
  {
    id: 'obsidian-aurora',
    name: 'Obsidian Aurora',
    category: 'Cosmic',
    accentHex: '#00F0FF',
    secondaryHex: '#10B981',
    bgGradient: 'linear-gradient(135deg, #06080F 0%, #07232E 50%, #091E1A 100%)',
  },
  {
    id: 'shashemene-night',
    name: 'Shashemene Starfield',
    category: 'Heritage',
    accentHex: '#00F0FF',
    secondaryHex: '#F5B041',
    bgGradient: 'linear-gradient(160deg, #050711 0%, #0E1730 55%, #1D1528 100%)',
  },
  {
    id: 'cyber-grid',
    name: 'Cyber Cyan Grid',
    category: 'Cyber',
    accentHex: '#00F0FF',
    secondaryHex: '#0EA5E9',
    bgGradient: 'linear-gradient(180deg, #06080F 0%, #061D2B 100%)',
  },
  {
    id: 'gold-nebula',
    name: 'Royal Gold Nebula',
    category: 'Cosmic',
    accentHex: '#F5B041',
    secondaryHex: '#D97706',
    bgGradient: 'linear-gradient(135deg, #06080F 0%, #261808 60%, #090C16 100%)',
  },
  {
    id: 'emerald-matrix',
    name: 'Emerald Matrix',
    category: 'Cyber',
    accentHex: '#10B981',
    secondaryHex: '#00F0FF',
    bgGradient: 'linear-gradient(160deg, #040B09 0%, #07291E 60%, #06080F 100%)',
  },
  {
    id: 'rift-valley-sky',
    name: 'Rift Valley Horizon',
    category: 'Heritage',
    accentHex: '#F5B041',
    secondaryHex: '#00F0FF',
    bgGradient: 'linear-gradient(180deg, #070B18 0%, #102038 55%, #2D1D14 100%)',
  },
  {
    id: 'celestial-crescent',
    name: 'Celestial Crescent',
    category: 'Serenity',
    accentHex: '#F5B041',
    secondaryHex: '#E2E8F0',
    bgGradient: 'linear-gradient(145deg, #050814 0%, #111936 60%, #0A0D18 100%)',
  },
  {
    id: 'neural-constellation',
    name: 'Neural Constellation',
    category: 'Cyber',
    accentHex: '#00F0FF',
    secondaryHex: '#38BDF8',
    bgGradient: 'linear-gradient(135deg, #06080F 0%, #0A192F 60%, #060B16 100%)',
  },
  {
    id: 'matrix-data-rain',
    name: 'Obsidian Data Rain',
    category: 'Cyber',
    accentHex: '#10B981',
    secondaryHex: '#00F0FF',
    bgGradient: 'linear-gradient(180deg, #030A08 0%, #071F19 100%)',
  },
  {
    id: 'liquid-gold-silk',
    name: 'Liquid Gold Silk',
    category: 'Serenity',
    accentHex: '#F5B041',
    secondaryHex: '#FDE68A',
    bgGradient: 'linear-gradient(135deg, #09080E 0%, #241908 55%, #0D0B12 100%)',
  },
  {
    id: 'ocean-bioluminescence',
    name: 'Abyssal Biolume',
    category: 'Serenity',
    accentHex: '#00F0FF',
    secondaryHex: '#10B981',
    bgGradient: 'linear-gradient(170deg, #030812 0%, #05202E 60%, #04131E 100%)',
  },
  {
    id: 'solar-eclipse',
    name: 'Solar Eclipse Corona',
    category: 'Cosmic',
    accentHex: '#F5B041',
    secondaryHex: '#00F0FF',
    bgGradient: 'radial-gradient(circle at 50% 42%, #291807 0%, #090C14 55%, #04060B 100%)',
  },
  {
    id: 'midnight-fireflies',
    name: 'Midnight Fireflies',
    category: 'Serenity',
    accentHex: '#F5B041',
    secondaryHex: '#10B981',
    bgGradient: 'linear-gradient(180deg, #05080F 0%, #091716 65%, #06090F 100%)',
  },
  {
    id: 'nebula-shooting-stars',
    name: 'Shooting Star Nebula',
    category: 'Cosmic',
    accentHex: '#00F0FF',
    secondaryHex: '#F5B041',
    bgGradient: 'linear-gradient(140deg, #060713 0%, #161436 52%, #070C18 100%)',
  },
  {
    id: 'zen-ripples',
    name: 'Zen Concentric',
    category: 'Serenity',
    accentHex: '#00F0FF',
    secondaryHex: '#10B981',
    bgGradient: 'linear-gradient(160deg, #050A12 0%, #091C26 55%, #06080F 100%)',
  },
  {
    id: 'cyberpunk-bokeh',
    name: 'Neon Bokeh Drift',
    category: 'Cyber',
    accentHex: '#00F0FF',
    secondaryHex: '#F5B041',
    bgGradient: 'linear-gradient(135deg, #080914 0%, #101D33 50%, #1D1520 100%)',
  },
  {
    id: 'sacred-mandala',
    name: 'Geometric Sacred',
    category: 'Heritage',
    accentHex: '#F5B041',
    secondaryHex: '#00F0FF',
    bgGradient: 'radial-gradient(circle at 50% 50%, #14192E 0%, #080B14 62%, #05070C 100%)',
  },
  {
    id: 'minimal-void',
    name: 'Minimal Obsidian',
    category: 'Serenity',
    accentHex: '#64748B',
    secondaryHex: '#00F0FF',
    bgGradient: 'linear-gradient(180deg, #06080F 0%, #0A0E1A 100%)',
  },
];

export function resolveEffectiveWallpaperId(settings: SettingsState, now: Date = new Date()): WallpaperId {
  if (!settings.wallpaperAutoTimeSync || settings.wallpaperId === 'custom') {
    return settings.wallpaperId;
  }
  try {
    const prayers = getShashemenePrayerTimes(now);
    const fajr = prayers.find((p) => p.name === 'Fajr')?.minutesFromMidnight ?? 300;
    const dhuhr = prayers.find((p) => p.name === 'Dhuhr')?.minutesFromMidnight ?? 740;
    const maghrib = prayers.find((p) => p.name === 'Maghrib')?.minutesFromMidnight ?? 1100;
    const isha = prayers.find((p) => p.name === 'Isha')?.minutesFromMidnight ?? 1175;
    const curMin = now.getHours() * 60 + now.getMinutes();

    if (curMin >= Math.max(0, fajr - 90) && curMin < fajr + 65) {
      return 'celestial-crescent'; // Fajr & Tahajjud
    }
    if (curMin >= fajr + 65 && curMin < dhuhr) {
      return 'rift-valley-sky'; // Morning clarity
    }
    if (curMin >= dhuhr && curMin < maghrib) {
      return 'obsidian-aurora'; // Focus afternoon
    }
    if (curMin >= maghrib && curMin < isha + 45) {
      return 'shashemene-night'; // Evening twilight
    }
    return 'midnight-fireflies'; // Late night stillness
  } catch {
    return settings.wallpaperId;
  }
}
