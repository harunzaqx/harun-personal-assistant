export interface ParsedOfflineTrack {
  artist: string;
  title: string;
  signature: string;
}

const AUDIO_EXT_RE = /\.(mp3|m4a|wav|ogg|flac|aac|opus|wma|webm|alac|aiff)$/i;
const NOISE_BRACKET_RE =
  /\[[^\]]*(kbps|khz|official|audio|video|lyric|lyrics|hd|hq|4k|mp3|flac|aac|remaster|explicit|clean|live|remix|prod\.?|feat\.?)[^\]]*\]/gi;
const NOISE_PAREN_RE =
  /\([^)]*(kbps|khz|official|audio|video|lyric|lyrics|hd|hq|4k|mp3|flac|aac|remaster|explicit|clean|live|remix|audio only)[^)]*\)/gi;
const LEADING_TRACK_NUM_RE = /^\s*(?:#?\d{1,3}\s*[-._)]\s*|\d{2,3}\s+(?=[A-Za-z\u1200-\u137F]))/;
const BITRATE_INLINE_RE = /\b\d{2,3}\s*kbps\b/gi;

export function getOfflineTrackSignature(artist: string, title: string): string {
  const norm = (val: string) =>
    val
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '_')
      .replace(/^_+|_+$/g, '');

  const cleanTitle = norm(title);
  const cleanArtist =
    artist && artist.toLowerCase() !== 'local library' && artist.toLowerCase() !== 'unknown artist'
      ? norm(artist)
      : '';

  if (cleanArtist && cleanTitle) return `${cleanArtist}__${cleanTitle}`;
  return cleanTitle || cleanArtist || 'untitled_track';
}

export function parseOfflineTrackMeta(filename: string): ParsedOfflineTrack {
  let base = filename.replace(AUDIO_EXT_RE, '');
  base = base.replace(/_/g, ' ');
  base = base.replace(NOISE_BRACKET_RE, ' ');
  base = base.replace(NOISE_PAREN_RE, ' ');
  base = base.replace(BITRATE_INLINE_RE, ' ');
  base = base.replace(LEADING_TRACK_NUM_RE, '');
  base = base.replace(/\s+/g, ' ').trim();

  // Support "Artist - Title" or "Artist – Title"
  const dashSplit = base.split(/\s+[-–—]\s+/);
  let artist = '';
  let title = base;

  if (dashSplit.length >= 2) {
    artist = dashSplit[0].replace(LEADING_TRACK_NUM_RE, '').trim();
    title = dashSplit.slice(1).join(' - ').trim();
  } else {
    // Also handle compact "Artist-Title" when underscores were removed or single hyphen separates words
    const compactSplit = base.split('-').map((s) => s.trim()).filter(Boolean);
    if (compactSplit.length === 2 && compactSplit[0].length >= 2 && compactSplit[1].length >= 2) {
      artist = compactSplit[0].replace(LEADING_TRACK_NUM_RE, '').trim();
      title = compactSplit[1];
    }
  }

  title = title.replace(/^[-–—.\s]+|[-–—.\s]+$/g, '').trim() || filename.replace(AUDIO_EXT_RE, '');
  const finalArtist = artist || 'Local Library';

  return {
    artist: finalArtist,
    title,
    signature: getOfflineTrackSignature(finalArtist, title),
  };
}
