/**
 * Takes one change back out of a text that was typed in since: a three-way comparison by line. The text the change
 * left behind is the common ground; what differs from it today is his typing and stays, what the change itself did is
 * undone. A place both touched is never decided here: it comes back as a {@link Clash} with both texts.
 */
import { lineHunks, linesWithBreaks, type LineHunk } from './line-hunks';

/** A place the change and he both wrote in. */
export interface Clash {
  /** Where it stands in the text of now, as offsets. */
  readonly from: number;
  readonly to: number;
  /** What stands there now. */
  readonly now: string;
  /** What stood there before the change. */
  readonly before: string;
}

/** Which text a clash keeps. */
export type ClashAnswer = 'now' | 'before';

export interface TakenBack {
  readonly text: string;
  readonly clashes: readonly Clash[];
}

/** What a change did: the text it was made from and the text it left. */
export interface ChangeTexts {
  readonly before: string;
  readonly after: string;
}

interface Group {
  from: number;
  to: number;
  readonly now: LineHunk[];
  readonly before: LineHunk[];
}

/** `now` without `change`; `answer` decides each clash by its position in the list. */
export function takeBack(now: string, change: ChangeTexts, answer: (index: number) => ClashAnswer = () => 'now'): TakenBack {
  if (change.before === change.after) {
    return { text: now, clashes: [] };
  }
  const [base, mine, old] = [linesWithBreaks(change.after), linesWithBreaks(now), linesWithBreaks(change.before)];
  const offsets = offsetsOf(mine);
  const clashes: Clash[] = [];
  const out: string[] = [];
  let at = 0;
  for (const group of groupsOf(lineHunks(base, mine), lineHunks(base, old))) {
    out.push(...base.slice(at, group.from));
    at = group.to;
    const [here, there] = [sideSpan(group, group.now), sideSpan(group, group.before)];
    const nowLines = here === null ? null : mine.slice(...here);
    const oldLines = there === null ? null : old.slice(...there);
    if (here === null || nowLines === null || oldLines === null || nowLines.join('') === oldLines.join('')) {
      out.push(...(oldLines ?? nowLines ?? []));
      continue;
    }
    const keep = answer(clashes.length);
    clashes.push({ from: offsets[here[0]]!, to: offsets[here[1]]!, now: nowLines.join(''), before: oldLines.join('') });
    out.push(...(keep === 'now' ? nowLines : oldLines));
  }
  out.push(...base.slice(at));
  return { text: joined(out), clashes };
}

/** The lines as one text; a last line without its break that no longer stands last gets one. */
function joined(lines: readonly string[]): string {
  return lines.map((line, i) => (i < lines.length - 1 && !line.endsWith('\n') ? `${line}\n` : line)).join('');
}

function offsetsOf(lines: readonly string[]): number[] {
  const offsets = [0];
  for (const line of lines) {
    offsets.push(offsets[offsets.length - 1]! + line.length);
  }
  return offsets;
}

/** The runs of both sides, those at the same lines of the common text together. */
function groupsOf(now: readonly LineHunk[], before: readonly LineHunk[]): Group[] {
  const all = [...now.map((hunk) => ({ hunk, side: 'now' as const })), ...before.map((hunk) => ({ hunk, side: 'before' as const }))];
  all.sort((a, b) => a.hunk.baseFrom - b.hunk.baseFrom || a.hunk.baseTo - b.hunk.baseTo);
  const groups: Group[] = [];
  for (const { hunk, side } of all) {
    const last = groups[groups.length - 1];
    if (last !== undefined && meet(last, hunk)) {
      last.to = Math.max(last.to, hunk.baseTo);
      last[side].push(hunk);
    } else {
      groups.push({ from: hunk.baseFrom, to: hunk.baseTo, now: side === 'now' ? [hunk] : [], before: side === 'before' ? [hunk] : [] });
    }
  }
  return groups;
}

/** Whether they touch the same lines; lines put in at the edge of a changed run stand beside it, not in it. */
function meet(group: Group, hunk: LineHunk): boolean {
  const both = group.from === group.to && hunk.baseFrom === hunk.baseTo;
  return both ? group.from === hunk.baseFrom : hunk.baseFrom < group.to && hunk.baseTo > group.from;
}

/** The lines a side has for the group's stretch; null: it left the stretch as it was. */
function sideSpan(group: Group, hunks: readonly LineHunk[]): [number, number] | null {
  const [first, last] = [hunks[0], hunks[hunks.length - 1]];
  return first === undefined || last === undefined ? null : [first.sideFrom - (first.baseFrom - group.from), last.sideTo + (group.to - last.baseTo)];
}
