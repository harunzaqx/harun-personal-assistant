import { CustomBrandProductV9, ViewId } from '../types/vault';
import { sanitizeHttpUrl, sanitizePlainText } from './sanitize';

export interface BrandProductCatalogItem {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  category: string;
  accentHex: string;
  targetView?: ViewId;
  liveUrl?: string;
  isCustom?: boolean;
  highlights: string[];
}

export const BUILTIN_BRAND_PRODUCTS_V9: BrandProductCatalogItem[] = [
  {
    id: 'bp_harun_os',
    slug: 'harun-os',
    title: 'Harun Personal Assistant OS',
    tagline: 'Midnight Obsidian Executive Brain & Encrypted Sanctuary',
    description:
      'All-in-one private workspace combining academics, Shashemene prayer awareness, personal finance, offline media, and voice-first AI guidance.',
    category: 'Core Ecosystem',
    accentHex: '#00F0FF',
    targetView: 'dashboard',
    highlights: ['AES-256-GCM Encrypted Vault', 'Offline-First IndexedDB Architecture', 'Midnight Obsidian Glassmorphism UI'],
  },
  {
    id: 'bp_semester_100',
    slug: 'semester-100',
    title: '100% Semester & Oral Viva Engine',
    tagline: 'Reason / Out Of / Get / On / By Tracker + Exam Simulator',
    description:
      'Precision 8-subject grade tracker paired with automated next-exam point targets, Cornell notes, and spoken AI Oral Viva grading.',
    category: 'Academic Suite',
    accentHex: '#00F0FF',
    targetView: 'school',
    highlights: ['Automated Exam Grade Simulator', 'Spoken Oral Viva & Mistake Auto-Log', 'Cornell Note & Flashcard Studio'],
  },
  {
    id: 'bp_spruce_ai',
    slug: 'spruce-ai',
    title: 'Spruce American Voice AI Companion',
    tagline: 'Hands-Free Academic Coach, Second-Opinion & Action Agent',
    description:
      'Natural American male voice synthesis with conversational reasoning for quick briefings, decision weighing, and real-time coaching.',
    category: 'Voice Intelligence',
    accentHex: '#F5B041',
    targetView: 'ai',
    highlights: ['Web Speech Voice Synthesis', 'Decision Matrix Second Opinions', 'Briefing & Viva Examiner Modes'],
  },
  {
    id: 'bp_vocal_karaoke',
    slug: 'vocal-karaoke',
    title: 'Pro Music & Vocal Separator Studio',
    tagline: 'Full Mix / Vocal Only / Instrumental + 60fps Synced Lyrics',
    description:
      'Real-time Web Audio mid-channel vocal isolation paired with vocal-band speech sync for Amharic & English synced LRC lyrics.',
    category: 'Audio & Media',
    accentHex: '#00F0FF',
    targetView: 'music',
    highlights: ['Zero-Latency Vocal/Mix Separator', '60fps Vocal-Activity Lyric Sync', 'Offline IndexedDB Audio & Cover Cache'],
  },
  {
    id: 'bp_ibada_eat',
    slug: 'ibada-ethiopian',
    title: 'Shashemene Ibada & Ethiopian Calendar',
    tagline: 'Local EAT Salah Guard, Golden Hour Fajr & Conflict Shield',
    description:
      'Astronomically anchored prayer schedule for Shashemene, including Friday Jumuah conflict detection and one-tap free-slot rescheduling.',
    category: 'Spiritual Growth',
    accentHex: '#10B981',
    targetView: 'ibada',
    highlights: ['Shashemene EAT + Friday Jumuah Guard', 'Golden Hour Pre-Sunrise Tracker', 'Digital Tasbih & Ethiopian Date'],
  },
  {
    id: 'bp_zero_trust',
    slug: 'zero-trust-vault',
    title: 'Zero-Trust AES-256-GCM Security Core',
    tagline: 'Device Approval Gate, Double-Lock Shadow Vault & .lifeos Backup',
    description:
      'Client-side Web Crypto key derivation ensures private thoughts, financial figures, and ICE profiles never leave your device in plaintext.',
    category: 'Cybersecurity',
    accentHex: '#F5B041',
    targetView: 'settings',
    highlights: ['PBKDF2 + AES-256-GCM Cryptography', 'Owner Device Approval Manager', 'Portable .lifeos Vault Backup'],
  },
  {
    id: 'bp_neon_arcade',
    slug: 'neon-arcade',
    title: 'Cinema & 10-Game Neon Arcade',
    tagline: 'Local Video Cinema, Piano Synthesizer & Brain Games',
    description:
      'Offline entertainment lounge featuring custom theater playback, interactive keyboard piano, beat maker, and 10 instant arcade challenges.',
    category: 'Entertainment',
    accentHex: '#10B981',
    targetView: 'entertainment',
    highlights: ['Offline Cinema & Track Bookmarks', 'Web Audio Piano & Beat Studio', '10 Native Arcade Mini-Games'],
  },
  {
    id: 'bp_budget_buy',
    slug: 'smart-budget-buy',
    title: 'Future Harun Finance & Purchase Planner',
    tagline: 'ETB/USD Cashflow, Expense Splitter & Affordability Forecaster',
    description:
      'Combine daily safe-to-spend discipline, shared group expense settlement, and compound wealth forecasting to buy essentials debt-free.',
    category: 'Finance & Wealth',
    accentHex: '#F5B041',
    targetView: 'finance',
    highlights: ['Compound Savings Wealth Canvas', 'Minimum-Transfer Group Splitter', 'Direct Purchase Goal Affordability Dates'],
  },
];

export function mergeBrandProducts(customs: CustomBrandProductV9[] = []): BrandProductCatalogItem[] {
  const customMapped: BrandProductCatalogItem[] = customs.map((c) => ({
    id: c.id,
    slug: c.slug,
    title: c.title,
    tagline: c.tagline,
    description: c.description,
    category: c.category || 'Custom Showcase',
    accentHex: c.accentHex || '#00F0FF',
    liveUrl: sanitizeHttpUrl(c.liveUrl),
    isCustom: true,
    highlights: ['Custom Brand Collection Creation', c.liveUrl ? 'Live External URL Linked' : 'Zero-Trust Showcase'],
  }));
  return [...customMapped, ...BUILTIN_BRAND_PRODUCTS_V9];
}

export function slugifyProductTitle(input: string): string {
  const cleaned = sanitizePlainText(input, 60)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `product-${Date.now()}`;
}

export function encodeProductShareHash(slug: string): string {
  return `#product=${encodeURIComponent(sanitizePlainText(slug, 80))}`;
}

export function parseProductShareHash(hashStr: string): string | null {
  if (!hashStr) return null;
  const trimmed = hashStr.startsWith('#') ? hashStr.slice(1) : hashStr;
  if (!trimmed.startsWith('product=')) return null;
  try {
    const slug = decodeURIComponent(trimmed.slice('product='.length)).trim();
    return sanitizePlainText(slug, 80) || null;
  } catch {
    return null;
  }
}

export function buildProductShareUrl(slug: string): string {
  if (typeof window === 'undefined') return encodeProductShareHash(slug);
  return `${window.location.origin}${window.location.pathname}${encodeProductShareHash(slug)}`;
}

export function resolveProductBySlug(
  slug: string,
  customs: CustomBrandProductV9[] = []
): BrandProductCatalogItem | null {
  const all = mergeBrandProducts(customs);
  const found = all.find((p) => p.slug.toLowerCase() === slug.toLowerCase());
  if (found) return found;
  return BUILTIN_BRAND_PRODUCTS_V9.find((p) => p.slug === slug) || null;
}
