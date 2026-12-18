/**
 * Cinema / karaoke-style line-by-line subtitle segmentation & timing engine.
 * Splits long Chinese / English replies into clean, balanced single-line cues
 * with weighted progress ratios for Qwen3-TTS audio synchronization and
 * estimated per-line durations for timer-based fallback.
 */

export interface SubtitleCue {
  index: number;
  text: string;
  startRatio: number;
  endRatio: number;
  durationMs: number;
}

const SHORT_FRAGMENT_MAX_UNITS = 5;
const MIN_DURATION_MS = 850;
const MAX_DURATION_MS = 2900;
const BASE_MS_PER_UNIT = 155;

const HARD_END_RE = /[。！？!?…]+["'”’」』）)】》\]]*$/;
const SOFT_END_RE = /[，,；;：:、]+["'”’」』）)】》\]]*$/;
const LEADING_PUNCT_RE = /^[，。！？；：、”’）」』】》.,!?;:)\]]$/;
const SOFT_BREAK_CHAR_RE = /[、：:—–·\s]/;
const TRAILING_CLOSER_RE = /^["'”’」』）)】》\]]/;

/**
 * Computes visual width units of a single character:
 * - ASCII (0x00..0x7F): 0.55
 * - CJK / full-width / emoji / other non-ASCII: 1.0
 */
function charVisualUnits(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  return code <= 0x7f ? 0.55 : 1.0;
}

/**
 * Computes total visual width units of a string (surrogate-pair safe).
 */
export function measureVisualUnits(text: string): number {
  let total = 0;
  for (const ch of text) {
    total += charVisualUnits(ch);
  }
  return total;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Strips redundant markdown syntax and normalizes whitespace while keeping newlines.
 */
function sanitizeText(rawText: string): string {
  if (!rawText) return '';
  return rawText
    .replace(/\r\n?/g, '\n')
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?|```/g, ''))
    .replace(/[*#`]+/g, '')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/**
 * Joins two adjacent fragments cleanly (adds a space between ASCII words/punctuation if needed).
 */
function joinFragments(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  const lastA = a[a.length - 1];
  const firstB = b[0];
  const aIsAscii = lastA.charCodeAt(0) <= 0x7f;
  const bIsAscii = firstB.charCodeAt(0) <= 0x7f;
  if (aIsAscii && bIsAscii && !/\s/.test(lastA) && !/\s/.test(firstB)) {
    return `${a} ${b}`;
  }
  return `${a}${b}`;
}

/**
 * Primary pass: split by natural Chinese & English punctuation boundaries,
 * keeping punctuation and any immediately trailing closing quotes/brackets attached.
 */
function splitByPunctuation(cleaned: string): string[] {
  const rawLines = cleaned.split('\n');
  const clauses: string[] = [];

  // Matches punctuation boundary (Chinese/English) plus any consecutive boundary marks
  // and trailing closing quotes/brackets. English period only splits before whitespace or EOL.
  const boundaryRe = /(?:[。！？；，,!?;]+|\.(?=\s|$))["'”’」』）)】》\]]*/g;

  for (const line of rawLines) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;

    let lastIdx = 0;
    boundaryRe.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = boundaryRe.exec(trimmedLine)) !== null) {
      const endIdx = match.index + match[0].length;
      const chunk = trimmedLine.slice(lastIdx, endIdx).trim();
      if (chunk) clauses.push(chunk);
      lastIdx = endIdx;
    }

    const tail = trimmedLine.slice(lastIdx).trim();
    if (tail) clauses.push(tail);
  }

  return clauses;
}

/**
 * Merges ultra-short adjacent fragments (<= 5 visual units) when the combined line
 * fits within maxUnitsPerLine so tiny words never flash awkwardly.
 */
function mergeShortFragments(clauses: string[], maxUnitsPerLine: number): string[] {
  if (clauses.length <= 1) return clauses;

  const merged: string[] = [];
  let i = 0;

  while (i < clauses.length) {
    let current = clauses[i];
    i += 1;

    while (i < clauses.length && measureVisualUnits(current) <= SHORT_FRAGMENT_MAX_UNITS) {
      const candidate = joinFragments(current, clauses[i]);
      if (measureVisualUnits(candidate) <= maxUnitsPerLine) {
        current = candidate;
        i += 1;
      } else {
        break;
      }
    }

    merged.push(current);
  }

  // Also fold a tiny trailing fragment back into the previous line if it fits comfortably.
  if (merged.length >= 2) {
    const last = merged[merged.length - 1];
    if (measureVisualUnits(last) <= SHORT_FRAGMENT_MAX_UNITS) {
      const prev = merged[merged.length - 2];
      const combined = joinFragments(prev, last);
      if (measureVisualUnits(combined) <= maxUnitsPerLine) {
        merged[merged.length - 2] = combined;
        merged.pop();
      }
    }
  }

  return merged;
}

/**
 * Balanced wrap for a single long clause that exceeds maxUnitsPerLine.
 * Prefers word spaces for English and balanced splits (no 1-char orphan tail) for Chinese.
 */
function wrapLongClause(clause: string, maxUnitsPerLine: number): string[] {
  const totalUnits = measureVisualUnits(clause);
  if (totalUnits <= maxUnitsPerLine) return [clause];

  // If the clause has spaces (primarily English / mixed space-delimited text), wrap on spaces first
  if (clause.includes(' ')) {
    const tokens = clause.split(/\s+/).filter(Boolean);
    if (tokens.length > 1) {
      const numLines = Math.max(2, Math.ceil(totalUnits / maxUnitsPerLine));
      const targetUnits = totalUnits / numLines;
      const spaceWrapped: string[] = [];
      let current = '';

      for (let t = 0; t < tokens.length; t++) {
        const tok = tokens[t];
        if (!current) {
          current = tok;
          continue;
        }
        const candidate = `${current} ${tok}`;
        const candUnits = measureVisualUnits(candidate);
        const curUnits = measureVisualUnits(current);

        // Break early if adding token exceeds max OR if current is already balanced near target
        // and adding token would overshoot noticeably while enough tokens remain.
        const remainingTokens = tokens.length - t;
        const shouldBalanceBreak =
          candUnits > targetUnits + 1.5 &&
          curUnits >= targetUnits * 0.72 &&
          remainingTokens >= 1 &&
          spaceWrapped.length + 1 < numLines;

        if (candUnits > maxUnitsPerLine || shouldBalanceBreak) {
          spaceWrapped.push(current);
          current = tok;
        } else {
          current = candidate;
        }
      }
      if (current) spaceWrapped.push(current);

      // Recursively ensure no single overlong token exceeds maxUnitsPerLine
      const finalPieces: string[] = [];
      for (const piece of spaceWrapped) {
        if (measureVisualUnits(piece) <= maxUnitsPerLine) {
          finalPieces.push(piece);
        } else {
          finalPieces.push(...wrapByCharactersBalanced(piece, maxUnitsPerLine));
        }
      }
      return finalPieces;
    }
  }

  return wrapByCharactersBalanced(clause, maxUnitsPerLine);
}

/**
 * Balanced character-level wrap for long Chinese phrases or unspaced strings.
 * Prevents orphan 1-character tails and avoids starting a line with punctuation.
 */
function wrapByCharactersBalanced(text: string, maxUnitsPerLine: number): string[] {
  const chars = Array.from(text);
  const out: string[] = [];
  let start = 0;

  while (start < chars.length) {
    const restChars = chars.slice(start);
    const restUnits = restChars.reduce((acc, ch) => acc + charVisualUnits(ch), 0);

    if (restUnits <= maxUnitsPerLine) {
      const chunk = restChars.join('').trim();
      if (chunk) out.push(chunk);
      break;
    }

    const remainingLines = Math.max(2, Math.ceil(restUnits / maxUnitsPerLine));
    const targetUnits = Math.min(maxUnitsPerLine, restUnits / remainingLines);

    // Find max valid end index (within maxUnitsPerLine) and index closest to targetUnits
    let acc = 0;
    let maxIdx = 0;
    let bestIdx = 1;
    let bestDiff = Infinity;
    let softBreakIdx = -1;
    let softBreakDiff = Infinity;

    for (let i = 0; i < restChars.length; i++) {
      acc += charVisualUnits(restChars[i]);
      if (acc > maxUnitsPerLine) break;
      maxIdx = i + 1;

      const diff = Math.abs(acc - targetUnits);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i + 1;
      }

      if (SOFT_BREAK_CHAR_RE.test(restChars[i]) && diff <= 2.5 && diff < softBreakDiff) {
        softBreakDiff = diff;
        softBreakIdx = i + 1;
      }
    }

    let cut = softBreakIdx > 0 ? softBreakIdx : bestIdx;
    cut = Math.max(1, Math.min(cut, Math.max(1, maxIdx)));

    // Keep trailing closing quote/bracket attached if possible
    if (cut < restChars.length && TRAILING_CLOSER_RE.test(restChars[cut]) && cut < maxIdx) {
      cut += 1;
    }

    // Avoid starting the next line with forbidden leading punctuation
    if (cut < restChars.length && LEADING_PUNCT_RE.test(restChars[cut])) {
      if (cut < maxIdx) {
        cut += 1;
      } else if (cut > 2) {
        cut -= 1;
      }
    }

    // Avoid leaving a 1-char orphan tail on the next line
    const remainingCount = restChars.length - cut;
    if (remainingCount === 1 && cut > 2) {
      cut -= 1;
    }

    const piece = restChars.slice(0, cut).join('').trim();
    if (piece) out.push(piece);
    start += cut;
  }

  return out;
}

/**
 * Splits raw assistant text into cinema-style single-line SubtitleCue items
 * with proportional speech timing ratios and fallback durations.
 */
export function splitIntoSubtitleLines(rawText: string, maxUnitsPerLine = 17): SubtitleCue[] {
  const cleaned = sanitizeText(rawText);
  if (!cleaned) return [];

  const safeMax = Math.max(6, maxUnitsPerLine);
  const rawClauses = splitByPunctuation(cleaned);
  if (rawClauses.length === 0) return [];

  const mergedClauses = mergeShortFragments(rawClauses, safeMax);

  const lines: string[] = [];
  for (const clause of mergedClauses) {
    lines.push(...wrapLongClause(clause, safeMax));
  }

  if (lines.length === 0) return [];

  // Calculate weighted speech ratios & timer-fallback durations
  const weights: number[] = [];
  const durations: number[] = [];

  for (const line of lines) {
    const units = measureVisualUnits(line);
    let pauseWeight = 0.2;
    let pauseMs = 0;

    if (HARD_END_RE.test(line)) {
      pauseWeight = 1.15;
      pauseMs = 150;
    } else if (SOFT_END_RE.test(line)) {
      pauseWeight = 0.45;
      pauseMs = 65;
    }

    weights.push(Math.max(2.0, units) + pauseWeight);
    durations.push(
      Math.round(clamp(units * BASE_MS_PER_UNIT + pauseMs, MIN_DURATION_MS, MAX_DURATION_MS))
    );
  }

  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
  let cursor = 0;

  return lines.map((text, index) => {
    const startRatio = index === 0 ? 0 : cursor;
    cursor = index === lines.length - 1 ? 1 : Math.min(1, cursor + weights[index] / totalWeight);
    const endRatio = index === lines.length - 1 ? 1 : cursor;

    return {
      index,
      text,
      startRatio,
      endRatio,
      durationMs: durations[index],
    };
  });
}
