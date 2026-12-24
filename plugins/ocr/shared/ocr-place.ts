/**
 * Where a picture's line stands now. A transcription takes a while and the note may change meanwhile, so the line of
 * the click is followed through the change instead of being kept as a number.
 */
import { imageTargetCandidates, rawImageTargetFromLine } from './ocr.js';

/** The picture's line at the click: the note's text then, and the line in it (1-based). */
export interface ClickedLine {
  readonly buffer: string;
  readonly lineNumber: number;
}

/** The 1-based line `clicked` stands on in `now`; null when it is gone, or nothing tells which one it is. */
export function followLine(clicked: ClickedLine, now: string, image: { readonly path: string; readonly docPath: string }): number | null {
  const then = clicked.buffer.split('\n');
  const lines = now.split('\n');
  const at = clicked.lineNumber - 1;
  const { head, tail } = sameEnds(then, lines);
  if (at < head) {
    return clicked.lineNumber;
  }
  if (then.length - at <= tail) {
    return lines.length - (then.length - at) + 1;
  }
  // The change touches the line: the same line among as many like it, else the one line that still shows the picture.
  const like = (list: readonly string[]): number[] => indexesOf(list, (line) => line === then[at]);
  const before = like(then);
  const after = like(lines);
  if (before.length === after.length) {
    return after[before.indexOf(at)]! + 1;
  }
  const shown = indexesOf(lines, (line) => showsImage(line, image));
  return shown.length === 1 ? shown[0]! + 1 : null;
}

function indexesOf(lines: readonly string[], holds: (line: string) => boolean): number[] {
  return lines.flatMap((line, index) => (holds(line) ? [index] : []));
}

function showsImage(line: string, image: { readonly path: string; readonly docPath: string }): boolean {
  const raw = rawImageTargetFromLine(line);
  return raw !== null && imageTargetCandidates(raw, image.docPath).includes(image.path);
}

/** How many lines both texts share from the start, and from the end without counting one twice. */
function sameEnds(a: readonly string[], b: readonly string[]): { readonly head: number; readonly tail: number } {
  const most = Math.min(a.length, b.length);
  let head = 0;
  while (head < most && a[head] === b[head]) {
    head++;
  }
  let tail = 0;
  while (tail < most - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) {
    tail++;
  }
  return { head, tail };
}
