/**
 * The lines of one PDF page from the pieces of text on it. A PDF knows no lines, only pieces and where they stand. The
 * order they are drawn in is nearly always the order one reads in, columns included, so it is kept. It is given up only
 * where it plainly is none: two columns drawn line by line across both, or pieces drawn up and down the page.
 */
import { withFields, type Field } from './page-fields';

/** One piece of text; `y` grows downwards. */
export interface Piece {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly size: number;
  /** Written upright, from left to right. */
  readonly level: boolean;
}

/** Pieces that stand together on one line, without a gap wider than between two words. */
export interface Run {
  text: string;
  readonly x: number;
  end: number;
  y: number;
  size: number;
  readonly level: boolean;
}

/** In parts of the letter size: from here on a gap is a space, and from here on it parts columns or cells. */
const SPACE = 0.15;
const GAP = 1.2;
const CELLS = '   ';
const LINE_MAX = 2000;
/** A page of prose has about 5,000 characters. */
const PAGE_MAX = 1_000_000;

const sameLine = (a: Pick<Run, 'y' | 'size'>, b: Pick<Run, 'y' | 'size'>): boolean => Math.abs(a.y - b.y) < 0.5 * Math.max(a.size, b.size);

function runsOf(pieces: readonly Piece[]): Run[] {
  const runs: Run[] = [];
  let spaced = false;
  for (const { text, x, y, width, size, level } of pieces) {
    const run = runs.at(-1);
    if (text.trim() === '') {
      spaced ||= text !== '';
      continue;
    }
    const gap = run === undefined ? 0 : x - run.end;
    if (run === undefined || !level || !run.level || !sameLine(run, { y, size }) || gap > GAP * Math.max(run.size, size) || gap < -size) {
      runs.push({ text, x, end: x + width, y, size, level });
    } else {
      run.text += `${spaced || gap > SPACE * size ? ' ' : ''}${text}`;
      run.end = Math.max(run.end, x + width);
      // A raised or lowered figure does not move the line.
      if (size > run.size) {
        run.y = y;
        run.size = size;
      }
    }
    spaced = false;
  }
  return runs;
}

/** Where the gap between two columns of prose lies; null on a page without. The cells of a table are too short for one. */
function gutterOf(runs: readonly Run[]): number | null {
  const left = Math.min(...runs.map((run) => run.x));
  const width = Math.max(...runs.map((run) => run.end)) - left;
  let best: { readonly at: number; readonly crossing: number } | null = null;
  for (let step = 30; step <= 70; step += 1) {
    const at = left + (width * step) / 100;
    const crossing = runs.filter((run) => run.x < at && run.end > at).length;
    if (best === null || crossing < best.crossing || (crossing === best.crossing && Math.abs(step - 50) < Math.abs(((best.at - left) / width) * 100 - 50))) {
      best = { at, crossing };
    }
  }
  if (best === null) {
    return null;
  }
  const { at, crossing } = best;
  const sides = [runs.filter((run) => run.end <= at), runs.filter((run) => run.x >= at)];
  const prose = sides.every((side) => side.length >= 5 && side.reduce((sum, run) => sum + run.text.length, 0) / side.length >= 15);
  return prose && crossing <= Math.min(...sides.map((side) => side.length)) / 2 ? at : null;
}

/** From top to bottom, and within a line from left to right. */
function byPlace(runs: readonly Run[]): Run[] {
  const rows: Run[][] = [];
  for (const run of [...runs].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row !== undefined && sameLine(row[0]!, run)) {
      row.push(run);
    } else {
      rows.push([run]);
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

/** The left column before the right one, between two lines that cross both. */
function byColumns(runs: readonly Run[], gutter: number): Run[] {
  const out: Run[] = [];
  let sides: [Run[], Run[]] = [[], []];
  const flush = (): void => {
    out.push(...sides[0], ...sides[1]);
    sides = [[], []];
  };
  for (const run of byPlace(runs)) {
    if (run.x < gutter && run.end > gutter) {
      flush();
      out.push(run);
    } else {
      sides[run.x >= gutter ? 1 : 0].push(run);
    }
  }
  flush();
  return out;
}

function inReadingOrder(runs: readonly Run[]): readonly Run[] {
  const level = runs.filter((run) => run.level);
  if (level.length < 4) {
    return runs;
  }
  const climbs = level.filter((run, at) => at > 0 && run.y < level[at - 1]!.y - run.size).length;
  const astray = climbs > Math.max(3, level.length / 5);
  const gutter = gutterOf(level);
  const turned = runs.filter((run) => !run.level);
  if (gutter === null) {
    return astray ? [...byPlace(level), ...turned] : runs;
  }
  const sides = level.filter((run) => run.end <= gutter || run.x >= gutter).map((run) => run.x >= gutter);
  const changes = sides.filter((side, at) => at > 0 && side !== sides[at - 1]).length;
  return astray || changes > Math.max(4, sides.length / 4) ? [...byColumns(level, gutter), ...turned] : runs;
}

/** What letters some programs write in two pieces, a dot-pair and its vowel; characters that show nothing are left out. */
function clean(text: string): string {
  return text
    .replace(/\u00a8 ?([AOUaou])/g, '$1\u0308')
    .normalize('NFC')
    .replace(/\u00ad(?=.)/g, '')
    .replace(/\u00ad$/, '-')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .trimEnd();
}

interface Line {
  text: string;
  readonly y: number;
  readonly size: number;
}

function linesOf(runs: readonly Run[]): Line[] {
  const lines: Line[] = [];
  let end = 0;
  let level = true;
  for (const run of runs) {
    const line = lines.at(-1);
    if (line !== undefined && level && run.level && sameLine(line, run) && run.x >= end - run.size) {
      line.text += `${CELLS}${run.text}`;
    } else {
      lines.push({ text: run.text, y: run.y, size: run.size });
    }
    end = run.end;
    level = run.level;
  }
  return lines;
}

/** Whether a new paragraph begins with `line`: further below than lines usually are, or in another size. */
function begins(line: Line, before: Line, usual: number): boolean {
  const step = line.y - before.y;
  if (Math.abs(line.size - before.size) > 0.15 * before.size) {
    return true;
  }
  // A column or a block further up: a sentence often goes on there.
  return step < 0 ? /[.!?:]$/.test(before.text) : step > Math.max(1.35 * usual, 1.3 * line.size);
}

/** The lines of a page as text, an empty one between two paragraphs; `cut`: the rest is left out. */
export function pageLines(pieces: readonly Piece[], fields: readonly Field[] = []): { readonly lines: string[]; readonly cut?: true } {
  const lines = linesOf(withFields(inReadingOrder(runsOf(pieces)), fields));
  const steps = lines.flatMap((line, at) => (at > 0 && line.y > lines[at - 1]!.y ? [line.y - lines[at - 1]!.y] : [])).sort((a, b) => a - b);
  // A page of short paragraphs has more wide steps than narrow ones.
  const usual = steps[Math.floor(steps.length / 3)] ?? 0;
  const out: string[] = [];
  let chars = 0;
  for (const [at, line] of lines.entries()) {
    const text = clean(line.text);
    if (text === '') {
      continue;
    }
    if (out.length > 0 && begins(line, lines[at - 1]!, usual)) {
      out.push('');
    }
    for (let from = 0; from < text.length; from += LINE_MAX) {
      out.push(text.slice(from, from + LINE_MAX));
    }
    chars += text.length;
    if (chars > PAGE_MAX) {
      return { lines: out, cut: true };
    }
  }
  return { lines: out };
}
