export function escapeHTML(input: string | null | undefined): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/`/g, '&#96;');
}

export function sanitizePlainText(input: string | null | undefined, maxLen = 5000): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, maxLen);
}

export function sanitizeHttpUrl(input: string | null | undefined): string {
  if (!input) return '#';
  try {
    const trimmed = String(input).trim();
    const parsed = new URL(trimmed, 'https://example.invalid');
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
    }
  } catch {
    // invalid url
  }
  return '#';
}

export function sanitizeImageUrl(input: string | null | undefined): string {
  if (!input) return '';
  const trimmed = String(input).trim();
  if (!trimmed) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('blob:')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid url
  }
  return '';
}

export function sanitizeHexColor(input: string | null | undefined, fallback = '#00F0FF'): string {
  if (!input) return fallback;
  const trimmed = String(input).trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function stripDangerousKeys<T>(val: T): T {
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map((item) => stripDangerousKeys(item)) as unknown as T;
  }
  const proto = Object.getPrototypeOf(val);
  if (proto !== Object.prototype && proto !== null) {
    return val;
  }
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(val as Record<string, unknown>)) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) continue;
    clean[key] = stripDangerousKeys((val as Record<string, unknown>)[key]);
  }
  return clean as T;
}

export function safeJsonParse<T>(rawText: string): T {
  return stripDangerousKeys(JSON.parse(rawText) as T);
}

export function sanitizeMediaUrl(input: string | null | undefined): string {
  if (!input) return '';
  const trimmed = String(input).trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('blob:')) return trimmed;
  if (trimmed.startsWith('/api/media/') || trimmed.startsWith('/api/stream')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid media url
  }
  return '';
}
