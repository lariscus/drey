/**
 * Re-anchoring after an edit (ADR-0113, MRSF §7.4): where in the note's
 * current text a comment now points. The order is the spec's — exact
 * `selected_text`, then the old line/columns when the text there is still
 * plausibly the same passage, then a fuzzy search near the old place — and
 * a comment that finds nothing is *detached*, never dropped. MRSF leaves the
 * thresholds to the implementation; Drey's are the constants below.
 */
import { MrsfComment } from './mrsf-types';
import { lineStarts, rangeOf } from './text-positions';

/** How a comment was placed. `document`: it carries no anchor at all (a note-level comment). */
export type AnchorStatus = 'exact' | 'line' | 'fuzzy' | 'detached' | 'document';

export interface ResolvedAnchor {
  readonly status: AnchorStatus;
  /** Text offsets of the anchor; absent for `detached` and `document`. */
  readonly from?: number;
  readonly to?: number;
}

/** The old place still holds the passage when the text there is at least this similar. */
export const LINE_PLAUSIBLE = 0.5;
/** A fuzzy candidate counts from this similarity on. */
export const FUZZY_THRESHOLD = 0.7;
/** The fuzzy search looks this many lines around the old place (the whole note without one). */
export const FUZZY_WINDOW_LINES = 60;
/** Shorter selections are only found exactly — a fuzzy match of three letters means nothing. */
export const FUZZY_MIN_LENGTH = 8;

type Anchor = Pick<MrsfComment, 'selected_text' | 'line' | 'end_line' | 'start_column' | 'end_column'>;

/** Where `comment` points in `text` (LF line ends). */
export function reanchor(text: string, comment: Anchor): ResolvedAnchor {
  const selected = comment.selected_text;
  const old = rangeOf(text, comment);
  if (selected === undefined || selected === '') {
    if (comment.line === undefined) {
      return { status: 'document' };
    }
    return old === null ? { status: 'detached' } : { status: 'line', ...old };
  }
  const exact = closestExact(text, selected, old?.from ?? null);
  if (exact !== null) {
    return { status: 'exact', from: exact, to: exact + selected.length };
  }
  if (old !== null && similarity(text.slice(old.from, old.to), selected) >= LINE_PLAUSIBLE) {
    return { status: 'line', ...old };
  }
  const fuzzy = fuzzyFind(text, selected, comment.line ?? null);
  return fuzzy === null ? { status: 'detached' } : { status: 'fuzzy', ...fuzzy };
}

/** The exact occurrence of `needle` nearest to `near` (the first one without a hint). */
function closestExact(text: string, needle: string, near: number | null): number | null {
  let best: number | null = null;
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
    if (near === null) {
      return at;
    }
    if (best === null || Math.abs(at - near) < Math.abs(best - near)) {
      best = at;
    }
  }
  return best;
}

/**
 * The most similar stretch of the note's length-of-the-selection windows
 * starting at word boundaries, within the line window around `line`.
 */
function fuzzyFind(text: string, needle: string, line: number | null): { from: number; to: number } | null {
  if (needle.length < FUZZY_MIN_LENGTH) {
    return null;
  }
  const starts = lineStarts(text);
  const firstLine = line === null ? 1 : Math.max(1, line - FUZZY_WINDOW_LINES);
  const lastLine = line === null ? starts.length : Math.min(starts.length, line + FUZZY_WINDOW_LINES);
  const windowFrom = starts[firstLine - 1];
  const windowTo = lastLine < starts.length ? starts[lastLine] : text.length;
  const near = line === null ? windowFrom : starts[Math.min(line, starts.length) - 1];
  const target = bigrams(needle);
  let best: { from: number; to: number; score: number } | null = null;
  for (let from = windowFrom; from < windowTo; from++) {
    if (/\s/.test(text[from]) || (from > 0 && /\w/.test(text[from - 1]) && /\w/.test(text[from]))) {
      continue;
    }
    const to = Math.min(text.length, from + needle.length);
    const score = dice(target, bigrams(text.slice(from, to)));
    const closer = best !== null && score === best.score && Math.abs(from - near) < Math.abs(best.from - near);
    if (score >= FUZZY_THRESHOLD && (best === null || score > best.score || closer)) {
      best = { from, to: trimEnd(text, from, to), score };
    }
  }
  return best === null ? null : { from: best.from, to: best.to };
}

function trimEnd(text: string, from: number, to: number): number {
  let end = to;
  while (end > from && /\s/.test(text[end - 1])) {
    end--;
  }
  return end;
}

/** Dice similarity of two texts' character bigrams, 0..1 (case- and whitespace-insensitive). */
export function similarity(a: string, b: string): number {
  return dice(bigrams(a), bigrams(b));
}

function bigrams(value: string): Map<string, number> {
  const norm = value.toLowerCase().replace(/\s+/g, ' ').trim();
  const out = new Map<string, number>();
  for (let i = 0; i < norm.length - 1; i++) {
    const pair = norm.slice(i, i + 2);
    out.set(pair, (out.get(pair) ?? 0) + 1);
  }
  return out;
}

function dice(a: Map<string, number>, b: Map<string, number>): number {
  let total = 0;
  let shared = 0;
  for (const [pair, count] of a) {
    total += count;
    shared += Math.min(count, b.get(pair) ?? 0);
  }
  for (const count of b.values()) {
    total += count;
  }
  return total === 0 ? 0 : (2 * shared) / total;
}
