/**
 * What a suggestion is made of (ADR-0113): the changed line runs between two texts, the section a line belongs
 * to, and a suggestion applied to its note. The cut into places is `tracked-changes.ts`.
 */
import { splitSections } from '../heading-sections';
import { lineDiff } from '../text-diff';
import type { MrsfComment } from './mrsf-types';
import { lineStarts } from './text-positions';

/** One change: replace `[from, to)` of the note with `proposed`, or insert it after. */
export interface ProposedChange {
  /** The section's heading text (`''` before the first heading). */
  readonly section: string;
  readonly from: number;
  readonly to: number;
  readonly proposed: string;
  /** `proposed` goes after `[from, to)`, which stays (`x_drey_insert: after`). */
  readonly insertAfter: boolean;
}

/** One run of changed lines: `[from, to)` of the base becomes `[afterFrom, afterTo)` of the proposal. */
export interface Hunk {
  readonly from: number;
  readonly to: number;
  readonly afterFrom: number;
  readonly afterTo: number;
  readonly line: number;
}

/** The offset where each 1-based line starts, plus the text's end for the line after the last. */
function offsetOfLine(starts: readonly number[], text: string, index: number): number {
  return index < starts.length ? starts[index] : text.length;
}

/** The changed line runs between `base` and `after`, in order. */
export function hunksOf(base: string, after: string): Hunk[] {
  const baseStarts = lineStarts(base);
  const afterStarts = lineStarts(after);
  const hunks: Hunk[] = [];
  let bi = 0;
  let ai = 0;
  let open: { b: number; a: number } | null = null;
  const close = (): void => {
    if (open !== null) {
      hunks.push({
        from: offsetOfLine(baseStarts, base, open.b),
        to: offsetOfLine(baseStarts, base, bi),
        afterFrom: offsetOfLine(afterStarts, after, open.a),
        afterTo: offsetOfLine(afterStarts, after, ai),
        line: open.b + 1,
      });
      open = null;
    }
  };
  for (const row of lineDiff(base, after)) {
    if (row.type === 'context') {
      close();
      bi++;
      ai++;
      continue;
    }
    open ??= { b: bi, a: ai };
    if (row.type === 'del') {
      bi++;
    } else {
      ai++;
    }
  }
  close();
  return hunks;
}

/** The section a 1-based line belongs to: its index among the headings (-1 before the first) and its heading. */
export function sectionAt(base: string, line: number): { index: number; heading: string } {
  const sections = splitSections(base).filter((s) => s.level > 0);
  let found = { index: -1, heading: '' };
  sections.forEach((section, index) => {
    if (section.line <= line) {
      found = { index, heading: section.heading };
    }
  });
  return found;
}

/** The note with one suggestion applied: replace the anchor, or insert after it. */
export function applySuggestion(text: string, at: { from: number; to: number }, comment: MrsfComment): string {
  const proposed = comment.x_drey_proposed ?? '';
  return comment.x_drey_insert === 'after'
    ? `${text.slice(0, at.to)}${proposed}${text.slice(at.to)}`
    : `${text.slice(0, at.from)}${proposed}${text.slice(at.to)}`;
}
