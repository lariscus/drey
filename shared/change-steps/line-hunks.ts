import { lineDiff } from '../text-diff';

/** One run of lines that differs between two texts: lines `[baseFrom, baseTo)` of the one stand as `[sideFrom, sideTo)` in the other. */
export interface LineHunk {
  readonly baseFrom: number;
  readonly baseTo: number;
  readonly sideFrom: number;
  readonly sideTo: number;
}

/** Past this many line pairs a changed stretch counts as one run: the comparison would take too long. */
const MAX_PAIRS = 4_000_000;

/** The lines of a text, each with its line break, so that joining them gives the text back byte for byte. */
export function linesWithBreaks(text: string): string[] {
  return text === '' ? [] : text.split(/(?<=\n)/);
}

/**
 * Where `side` differs from `base`, by whole lines and in order. As many new lines as old ones are taken line by line,
 * so that two changed rows of a table are two runs and not one.
 */
export function lineHunks(base: readonly string[], side: readonly string[]): LineHunk[] {
  return runsOf(base, side).flatMap((run) => {
    const lines = run.baseTo - run.baseFrom;
    if (lines < 2 || lines !== run.sideTo - run.sideFrom) {
      return [run];
    }
    const single = (i: number): LineHunk => ({ baseFrom: run.baseFrom + i, baseTo: run.baseFrom + i + 1, sideFrom: run.sideFrom + i, sideTo: run.sideFrom + i + 1 });
    return Array.from({ length: lines }, (_, i) => single(i)).filter((one) => base[one.baseFrom] !== side[one.sideFrom]);
  });
}

function runsOf(base: readonly string[], side: readonly string[]): LineHunk[] {
  let start = 0;
  while (start < base.length && start < side.length && base[start] === side[start]) {
    start++;
  }
  let tail = 0;
  while (tail < base.length - start && tail < side.length - start && base[base.length - 1 - tail] === side[side.length - 1 - tail]) {
    tail++;
  }
  const [baseEnd, sideEnd] = [base.length - tail, side.length - tail];
  if (start === baseEnd && start === sideEnd) {
    return [];
  }
  if (start === baseEnd || start === sideEnd || (baseEnd - start) * (sideEnd - start) > MAX_PAIRS) {
    return [{ baseFrom: start, baseTo: baseEnd, sideFrom: start, sideTo: sideEnd }];
  }
  return hunksOf(base.slice(start, baseEnd), side.slice(start, sideEnd), start);
}

function hunksOf(base: readonly string[], side: readonly string[], offset: number): LineHunk[] {
  // `lineDiff` compares lines by their text: a last line without its break is another line than one with it.
  const asLines = (lines: readonly string[]): string => lines.map((line) => `${line.endsWith('\n') ? line.slice(0, -1) : `${line}\r`}\n`).join('');
  const hunks: LineHunk[] = [];
  let [b, s] = [offset, offset];
  let [fromB, fromS] = [b, s];
  const close = (): void => {
    if (b > fromB || s > fromS) {
      hunks.push({ baseFrom: fromB, baseTo: b, sideFrom: fromS, sideTo: s });
    }
  };
  for (const row of lineDiff(asLines(base), asLines(side))) {
    if (row.type === 'context') {
      close();
      b++;
      s++;
      [fromB, fromS] = [b, s];
    } else if (row.type === 'del') {
      b++;
    } else {
      s++;
    }
  }
  close();
  return hunks;
}
