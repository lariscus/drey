/**
 * A rewritten sentence is one place (D-280, ADR-0124): the **units** of a note's
 * text — its sentences in prose and list items, a heading, a table row, a line of a code fence or of the
 * frontmatter — and the rule that folds the word-level cuts of one change that fall into the same unit into one
 * place over the whole unit. One swapped word, or one contiguous run, stays a word-level place. Pure.
 *
 * A sentence ends at `.`, `!`, `?` or `:` followed by whitespace (closing brackets and quotes may stand between);
 * a `.` after a number, a single letter or a common abbreviation does not end one. A unit never crosses a blank
 * line, into another list item, a heading, a table row, a code fence or the frontmatter; a list item's continuation
 * lines and the lines of one quote are cut together, so a hard-wrapped sentence there is one. The whitespace between
 * two sentences belongs to neither. Known and accepted: a sentence ending in a number ("im Jahr 2026. Danach") is
 * joined with the next.
 */

import { frontmatterLineCount } from '../frontmatter-end';

/** A stretch `[from, to)` of the note that is changed as a whole once more than one cut falls into it. */
export interface Unit {
  readonly from: number;
  readonly to: number;
}

/** One changed run: `[from, to)` of the base becomes `proposed`. */
export interface Cut {
  from: number;
  to: number;
  proposed: string;
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const HEADING = /^\s{0,3}#{1,6}(?:\s+|$)/;
const TABLE = /^\s*\|/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?/;
const QUOTE = /^\s*(?:>\s?)+/;
const ENDS = '.!?:';
const CLOSERS = ')]}"\'»«“”’*_';
const ABBREVIATIONS = new Set(
  'bzw usw etc ca vgl evtl ggf inkl zzgl bspw dr nr st vs eg ie mr mrs ms prof abs approx resp jan feb mar apr jun jul aug sep sept oct okt nov dec dez'.split(' '),
);

/** Whether the `.` at `at` ends a sentence: not after a number, a single letter or an abbreviation. */
function endsWithDot(text: string, from: number, at: number): boolean {
  let start = at;
  while (start > from && /[\p{L}\p{N}]/u.test(text[start - 1])) {
    start--;
  }
  const word = text.slice(start, at);
  return word === '' || !(/^\p{N}+$/u.test(word) || word.length === 1 || ABBREVIATIONS.has(word.toLowerCase()));
}

/** The sentences of `[from, to)`, without the whitespace between them. */
function sentencesIn(text: string, from: number, to: number): Unit[] {
  const units: Unit[] = [];
  let start = from;
  for (let i = from; i < to; i++) {
    if (!ENDS.includes(text[i]) || (text[i] === '.' && !endsWithDot(text, from, i))) {
      continue;
    }
    let end = i + 1;
    while (end < to && CLOSERS.includes(text[end])) {
      end++;
    }
    if (end >= to || !/\s/.test(text[end])) {
      continue;
    }
    units.push({ from: start, to: end });
    start = end;
    while (start < to && /\s/.test(text[start])) {
      start++;
    }
    i = start - 1;
  }
  const last = trimmed(text, start, to);
  if (last.to > last.from) {
    units.push(last);
  }
  return units;
}

/** `[from, to)` without its leading and trailing whitespace. */
function trimmed(text: string, from: number, to: number): Unit {
  let a = from;
  let b = to;
  while (a < b && /\s/.test(text[a])) {
    a++;
  }
  while (b > a && /\s/.test(text[b - 1])) {
    b--;
  }
  return { from: a, to: b };
}

interface Line {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

function linesOf(text: string): Line[] {
  const lines: Line[] = [];
  let from = 0;
  for (const part of text.split('\n')) {
    lines.push({ from, to: from + part.length, text: part });
    from += part.length + 1;
  }
  return lines;
}

/** The units of `text`, in order and disjoint. */
export function unitsOf(text: string): Unit[] {
  const lines = linesOf(text);
  const units: Unit[] = [];
  const whole = (line: Line, skip = 0): void => {
    const unit = trimmed(text, line.from + skip, line.to);
    if (unit.to > unit.from) {
      units.push(unit);
    }
  };
  // The run of lines cut into sentences together: a paragraph, a list item with its continuation lines, a quote.
  let run: { from: number; to: number; quote: boolean } | null = null;
  const flush = (): void => {
    if (run !== null) {
      units.push(...sentencesIn(text, run.from, run.to));
      run = null;
    }
  };
  const open = (from: number, line: Line, quote: boolean): void => {
    flush();
    run = { from, to: line.to, quote };
  };
  let fence: string | null = null;
  const top = frontmatterLineCount(text);
  lines.forEach((line, i) => {
    if (i < top) {
      whole(line);
      return;
    }
    const opens = FENCE.exec(line.text);
    if (fence !== null) {
      whole(line);
      fence = opens !== null && opens[1][0] === fence[0] && opens[1].length >= fence.length && line.text.trim() === opens[1] ? null : fence;
      return;
    }
    if (opens !== null) {
      flush();
      fence = opens[1];
      whole(line);
      return;
    }
    if (line.text.trim() === '') {
      flush();
      return;
    }
    const heading = HEADING.exec(line.text);
    if (heading !== null || TABLE.test(line.text) || RULE.test(line.text)) {
      flush();
      whole(line, heading?.[0].length ?? 0);
      return;
    }
    const item = ITEM.exec(line.text);
    const quote = item === null ? QUOTE.exec(line.text) : null;
    if (item !== null) {
      open(line.from + item[0].length, line, false);
    } else if (quote !== null && line.text.slice(quote[0].length).trim() === '') {
      flush();
    } else if (quote !== null && ITEM.test(line.text.slice(quote[0].length))) {
      // A list inside a quote: each item is its own run, its quoted continuation lines with it.
      open(line.from + quote[0].length + ITEM.exec(line.text.slice(quote[0].length))![0].length, line, true);
    } else if (quote !== null && (run === null || !run.quote)) {
      open(line.from + quote[0].length, line, true);
    } else if (run === null) {
      open(line.from, line, false);
    } else {
      // A continuation: the next line of a paragraph, of a list item or of a quote.
      run.to = line.to;
    }
  });
  flush();
  return units;
}

/** The units `[from, to]` meets (an end that only touches counts), as a range of indices; `null` for none. */
function unitsMet(units: readonly Unit[], from: number, to: number): { lo: number; hi: number } | null {
  let lo = 0;
  let hi = units.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (units[mid].to < from) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  let last = lo - 1;
  while (last + 1 < units.length && units[last + 1].from <= to) {
    last++;
  }
  return last < lo ? null : { lo, hi: last };
}

interface Group {
  readonly cuts: Cut[];
  from: number;
  to: number;
}

/** A group of more than one cut stretches over every unit it meets. */
function widen(units: readonly Unit[], group: Group): void {
  const from = Math.min(...group.cuts.map((cut) => cut.from));
  const to = Math.max(...group.cuts.map((cut) => cut.to));
  const met = unitsMet(units, from, to);
  group.from = met === null ? from : Math.min(from, units[met.lo].from);
  group.to = met === null ? to : Math.max(to, units[met.hi].to);
}

/** One pass that joins groups whose spans overlap or touch; `true` when it joined any. */
function joinTouching(units: readonly Unit[], groups: Group[]): boolean {
  groups.sort((a, b) => a.from - b.from || a.to - b.to);
  let joined = false;
  for (let i = 1; i < groups.length; i++) {
    const prev = groups[i - 1];
    const next = groups[i];
    if (next.from <= prev.to) {
      prev.cuts.push(...next.cuts);
      widen(units, prev);
      groups.splice(i, 1);
      i--;
      joined = true;
    }
  }
  return joined;
}

/**
 * The places of one change from its word-level `cuts` of `base`: the cuts that fall into one unit become one cut
 * over the whole unit (several units when a cut spans their gap), its new text the unit with every cut applied.
 * Groups that would then overlap or touch are joined. A unit with a single cut keeps it as it is.
 */
export function wholeSentences(base: string, cuts: readonly Cut[]): Cut[] {
  if (cuts.length < 2) {
    return cuts.map((cut) => ({ ...cut }));
  }
  const units = unitsOf(base);
  const groups: Group[] = [];
  // The highest unit the last group meets (-1: none) — a cut meeting it, or one before it, joins that group.
  let reach = -1;
  for (const cut of [...cuts].sort((a, b) => a.from - b.from || a.to - b.to)) {
    const met = unitsMet(units, cut.from, cut.to);
    const last = groups[groups.length - 1];
    if (met !== null && last !== undefined && met.lo <= reach) {
      last.cuts.push({ ...cut });
      reach = Math.max(reach, met.hi);
    } else {
      groups.push({ cuts: [{ ...cut }], from: cut.from, to: cut.to });
      reach = met === null ? -1 : met.hi;
    }
  }
  for (const group of groups.filter((g) => g.cuts.length > 1)) {
    widen(units, group);
  }
  // Joining widens a group, which may then reach the next one.
  let joining = true;
  while (joining) {
    joining = joinTouching(units, groups);
  }
  return groups.map((group) => (group.cuts.length === 1 ? group.cuts[0] : applied(base, group)));
}

/** A group as one cut: its span, and its text with every cut put in. */
function applied(base: string, group: Group): Cut {
  let proposed = '';
  let at = group.from;
  for (const cut of [...group.cuts].sort((a, b) => a.from - b.from || a.to - b.to)) {
    proposed += base.slice(at, cut.from) + cut.proposed;
    at = cut.to;
  }
  proposed += base.slice(at, group.to);
  return { from: group.from, to: group.to, proposed };
}
