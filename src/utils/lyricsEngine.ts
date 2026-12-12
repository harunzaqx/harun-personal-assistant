export interface TimedWord {
  text: string;
  startSec: number;
  endSec: number;
  indexInLine: number;
}

export interface TimedLyricLine {
  timeSec: number;
  endSec: number;
  text: string;
  partTag?: string;
  isSectionHeader?: boolean;
  words: TimedWord[];
}

const LINE_TAG_RE = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const WORD_TAG_RE = /<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>/g;
const SECTION_BRACKET_RE =
  /^\[(Intro|Verse(?:\s*\d+)?|Chorus|Pre-Chorus|Post-Chorus|Hook|Bridge|Outro|Interlude|Refrain|Voice\s*\d+|Solo|Instrumental|አዝማች|ቁጥር\s*\d*)\]$/i;
const INLINE_VOICE_PREFIX_RE = /^(Voice\s*\d+|Chorus|Hook|Verse\s*\d+|Bridge)\s*:\s*/i;

function parseTimestampMatch(minsStr: string, secsStr: string, msStr?: string): number {
  const mins = Number(minsStr) || 0;
  const secs = Number(secsStr) || 0;
  const ms = msStr ? Number(msStr.padEnd(3, '0').slice(0, 3)) / 1000 : 0;
  return mins * 60 + secs + ms;
}

export function formatLrcTimestamp(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = (safe % 60).toFixed(2).padStart(5, '0');
  return `${m}:${s}`;
}

function extractPartTag(rawText: string): { cleanText: string; partTag?: string; isSectionHeader: boolean } {
  const trimmed = rawText.trim();
  if (!trimmed) return { cleanText: '', isSectionHeader: false };

  // Pure header like [Verse 1], [Chorus], [Voice 1]
  const bracketExact = trimmed.match(SECTION_BRACKET_RE);
  if (bracketExact) {
    return { cleanText: bracketExact[1], partTag: bracketExact[1], isSectionHeader: true };
  }

  // Leading [Tag] followed by lyric content
  const leadingBracket = trimmed.match(
    /^\[(Intro|Verse(?:\s*\d+)?|Chorus|Pre-Chorus|Post-Chorus|Hook|Bridge|Outro|Refrain|Voice\s*\d+)\]\s*(.+)$/i
  );
  if (leadingBracket) {
    return {
      cleanText: leadingBracket[2].trim(),
      partTag: leadingBracket[1].trim(),
      isSectionHeader: false,
    };
  }

  // Leading "Voice 1: ..." or "Chorus: ..."
  const voicePrefix = trimmed.match(INLINE_VOICE_PREFIX_RE);
  if (voicePrefix) {
    return {
      cleanText: trimmed.slice(voicePrefix[0].length).trim() || voicePrefix[1],
      partTag: voicePrefix[1].trim(),
      isSectionHeader: trimmed.slice(voicePrefix[0].length).trim().length === 0,
    };
  }

  return { cleanText: trimmed, isSectionHeader: false };
}

function distributeWordsOverWindow(text: string, startSec: number, endSec: number): TimedWord[] {
  const tokens = text
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
  if (tokens.length === 0) return [];

  const totalSpan = Math.max(0.45, endSec - startSec);
  const weights = tokens.map((w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length + 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || tokens.length;

  let cursor = startSec;
  return tokens.map((token, idx) => {
    const portion = (weights[idx] / totalWeight) * totalSpan;
    const wStart = cursor;
    const wEnd = idx === tokens.length - 1 ? startSec + totalSpan : wStart + portion;
    cursor = wEnd;
    return {
      text: token,
      startSec: wStart,
      endSec: Math.max(wStart + 0.08, wEnd),
      indexInLine: idx,
    };
  });
}

function parseEnhancedWordTaggedLine(rawBody: string, lineStartSec: number, fallbackEndSec: number): TimedWord[] | null {
  WORD_TAG_RE.lastIndex = 0;
  if (!WORD_TAG_RE.test(rawBody)) return null;
  WORD_TAG_RE.lastIndex = 0;

  const matches: Array<{ time: number; index: number; len: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = WORD_TAG_RE.exec(rawBody)) !== null) {
    matches.push({
      time: parseTimestampMatch(m[1], m[2], m[3]),
      index: m.index,
      len: m[0].length,
    });
  }
  if (matches.length === 0) return null;

  const rawWords: Array<{ text: string; startSec: number }> = [];
  for (let i = 0; i < matches.length; i++) {
    const startIdx = matches[i].index + matches[i].len;
    const endIdx = i + 1 < matches.length ? matches[i + 1].index : rawBody.length;
    const slice = rawBody.slice(startIdx, endIdx).trim();
    if (!slice) continue;
    // Handle case where one timestamp covers two words
    const parts = slice.split(/\s+/).filter(Boolean);
    const nextTime = i + 1 < matches.length ? matches[i + 1].time : fallbackEndSec;
    if (parts.length === 1) {
      rawWords.push({ text: parts[0], startSec: matches[i].time });
    } else {
      const sub = distributeWordsOverWindow(slice, matches[i].time, Math.max(matches[i].time + 0.4, nextTime));
      sub.forEach((s) => rawWords.push({ text: s.text, startSec: s.startSec }));
    }
  }

  if (rawWords.length === 0) return null;
  const baseStart = rawWords[0].startSec || lineStartSec;
  return rawWords.map((rw, idx) => {
    const start = Math.max(0, rw.startSec);
    const nextStart = idx + 1 < rawWords.length ? rawWords[idx + 1].startSec : Math.max(fallbackEndSec, start + 0.55);
    return {
      text: rw.text,
      startSec: start,
      endSec: Math.max(start + 0.12, nextStart),
      indexInLine: idx,
    };
  });
}

/**
 * Unified 3-Tier Lyrics Engine:
 * Tier 1: Enhanced Word-Timed LRC (`[mm:ss.xx] <mm:ss.xx>Word ...`)
 * Tier 2: Standard Line LRC (`[mm:ss.xx] Line`) with proportional character-weight word timings
 * Tier 3: Plain Text (EN / አማርኛ / Afaan Oromo) auto-distributed across audio duration
 */
export function buildTimedLyricsTimeline(
  syncedLyrics: string,
  plainLyrics: string,
  durationSec: number
): TimedLyricLine[] {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 10 ? durationSec : 180;
  const rawSynced = (syncedLyrics || '').trim();

  if (rawSynced) {
    const rawLines = rawSynced.split(/\r?\n/);
    const staged: Array<{ timeSec: number; rawBody: string; hasWordTags: boolean }> = [];

    for (const line of rawLines) {
      LINE_TAG_RE.lastIndex = 0;
      const bodyWithoutLineTags = line.replace(LINE_TAG_RE, '').trim();
      LINE_TAG_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      const lineTimestamps: number[] = [];
      while ((match = LINE_TAG_RE.exec(line)) !== null) {
        lineTimestamps.push(parseTimestampMatch(match[1], match[2], match[3]));
      }
      if (lineTimestamps.length === 0) continue;

      WORD_TAG_RE.lastIndex = 0;
      const hasWordTags = WORD_TAG_RE.test(bodyWithoutLineTags);
      for (const ts of lineTimestamps) {
        staged.push({
          timeSec: ts,
          rawBody: bodyWithoutLineTags || '♪',
          hasWordTags,
        });
      }
    }

    staged.sort((a, b) => a.timeSec - b.timeSec);

    if (staged.length > 0) {
      return staged.map((item, idx) => {
        const nextTime = idx + 1 < staged.length ? staged[idx + 1].timeSec : Math.max(item.timeSec + 4.5, safeDuration);
        const endSec = Math.max(item.timeSec + 0.5, Math.min(nextTime, item.timeSec + 14));

        // Remove word tags first when extracting vocal/section part tags
        const cleanForTagCheck = item.rawBody.replace(/<\d{1,2}:\d{2}(?:\.\d{1,3})?>/g, '').trim();
        const { cleanText, partTag, isSectionHeader } = extractPartTag(cleanForTagCheck);

        let words: TimedWord[] = [];
        if (item.hasWordTags) {
          const parsedEnhanced = parseEnhancedWordTaggedLine(item.rawBody, item.timeSec, endSec);
          if (parsedEnhanced && parsedEnhanced.length > 0) {
            words = parsedEnhanced;
          }
        }

        if (words.length === 0 && !isSectionHeader) {
          words = distributeWordsOverWindow(cleanText || '♪', item.timeSec, endSec);
        }

        return {
          timeSec: item.timeSec,
          endSec,
          text: cleanText || item.rawBody,
          partTag,
          isSectionHeader,
          words,
        };
      });
    }
  }

  // Tier 3: Plain text smart distribution across track duration
  const rawPlain = (plainLyrics || syncedLyrics || '').trim();
  if (!rawPlain) return [];

  const nonEmptyLines = rawPlain
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (nonEmptyLines.length === 0) return [];

  const parsedParts = nonEmptyLines.map((l) => extractPartTag(l));
  const weights = parsedParts.map((p) => (p.isSectionHeader ? 4 : Math.max(8, p.cleanText.length)));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || nonEmptyLines.length;

  const introLead = Math.min(3, safeDuration * 0.03);
  const usableSpan = Math.max(15, safeDuration - introLead - 2);
  let cursor = introLead;

  return parsedParts.map((part, idx) => {
    const segDur = Math.max(1.1, (weights[idx] / totalWeight) * usableSpan);
    const start = cursor;
    const end = start + segDur;
    cursor = end;
    const words = part.isSectionHeader ? [] : distributeWordsOverWindow(part.cleanText, start, end);
    return {
      timeSec: start,
      endSec: end,
      text: part.cleanText,
      partTag: part.partTag,
      isSectionHeader: part.isSectionHeader,
      words,
    };
  });
}

export function getWordFillProgress(word: TimedWord, effectiveTimeSec: number): number {
  if (effectiveTimeSec < word.startSec) return 0;
  if (effectiveTimeSec >= word.endSec) return 1;
  const span = Math.max(0.05, word.endSec - word.startSec);
  return Math.max(0, Math.min(1, (effectiveTimeSec - word.startSec) / span));
}

export function getActiveTimedLine(
  lines: TimedLyricLine[],
  effectiveTimeSec: number
): TimedLyricLine | null {
  if (!lines || lines.length === 0) return null;
  let active: TimedLyricLine | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.timeSec <= effectiveTimeSec) {
      active = line;
    } else {
      break;
    }
  }
  return active;
}

export function serializeWordStampedLyrics(
  stampedWords: Array<{ text: string; timeSec: number; lineIndex: number }>
): string {
  const byLine = new Map<number, Array<{ text: string; timeSec: number }>>();
  for (const w of stampedWords) {
    const arr = byLine.get(w.lineIndex) || [];
    arr.push({ text: w.text, timeSec: w.timeSec });
    byLine.set(w.lineIndex, arr);
  }
  const lineIndices = Array.from(byLine.keys()).sort((a, b) => a - b);
  return lineIndices
    .map((li) => {
      const words = (byLine.get(li) || []).sort((a, b) => a.timeSec - b.timeSec);
      if (words.length === 0) return '';
      const lineTag = `[${formatLrcTimestamp(words[0].timeSec)}]`;
      const wordChunks = words.map((w) => `<${formatLrcTimestamp(w.timeSec)}>${w.text}`).join(' ');
      return `${lineTag} ${wordChunks}`;
    })
    .filter(Boolean)
    .join('\n');
}

export function tokenizeLyricsForSongbook(syncedLyrics: string, plainLyrics: string): Array<{
  lineIndex: number;
  partTag?: string;
  isSectionHeader: boolean;
  rawLine: string;
  words: string[];
}> {
  const source = (plainLyrics || syncedLyrics || '').trim();
  if (!source) return [];
  const rawLines = source.split(/\r?\n/);
  const result: Array<{
    lineIndex: number;
    partTag?: string;
    isSectionHeader: boolean;
    rawLine: string;
    words: string[];
  }> = [];

  rawLines.forEach((line, idx) => {
    const stripped = line
      .replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '')
      .replace(/<\d{1,2}:\d{2}(?:\.\d{1,3})?>/g, '')
      .trim();
    if (!stripped) return;
    const { cleanText, partTag, isSectionHeader } = extractPartTag(stripped);
    const words = isSectionHeader
      ? []
      : cleanText
          .split(/\s+/)
          .map((w) => w.trim())
          .filter(Boolean);
    result.push({
      lineIndex: idx,
      partTag,
      isSectionHeader,
      rawLine: cleanText,
      words,
    });
  });

  return result;
}
