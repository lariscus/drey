import { touched, type ChangedPage, type Fate, type PageBlock, type Run } from './changed-page';
import { compare } from './longest-common';
import { blocksOf, type SourceBlock } from './page-blocks';

const textOf = ({ cells }: PageBlock): string => cells.map((runs) => runs.map(({ text, look, href }) => `${look} ${href ?? ''} ${text}`).join('')).join('|');
const keyOf = (block: PageBlock): string => `${block.kind} ${block.level} ${String(block.head)} ${textOf(block)} ${block.kind === 'code' ? block.mark : ''} ${block.source}`;
const wordsOf = (runs: readonly Run[]): readonly Run[] => runs.flatMap((run) => (run.look === 'code' ? [run] : (run.text.match(/\s+|[\p{L}\p{N}_'-]+|[^\s\p{L}\p{N}_'-]/gu) ?? []).map((text) => ({ ...run, text }))));
const isWord = ({ text }: Run): boolean => /[\p{L}\p{N}]/u.test(text);

/** Below this share of common words two texts are read as another text, not as a changed one. */
const LIKE = 0.45;
/** Blocks with more pairs of words than this are not searched for the ones that became each other. */
const MOST_PAIRS = 40_000_000;
/** So few words between two changes are read more easily as part of them. */
const ISLAND = 2;

/** What changes on a page between two of its texts; null where there is no page before or after. */
export function comparePage(path: string, before: string | null, after: string | null): ChangedPage {
  const [old, planned] = [blocksOf(before ?? ''), blocksOf(after ?? '')];
  const title = [...planned, ...old].find(({ kind, level }) => kind === 'heading' && level === 1);
  const blocks = compareBlocks(old, planned)
    .filter(({ isHidden, fate }) => !isHidden || fate !== 'same')
    .map(({ isHidden: _, lines: _lines, isFull: _isFull, signs: _signs, ...block }): PageBlock => block);
  const isSeen = blocks.some(touched);
  return { path, title: title?.cells[0]?.map(({ text }) => text).join('') ?? path, blocks, unseen: !isSeen && lfOf(before) !== lfOf(after) };
}

const lfOf = (text: string | null): string | null => text?.replace(/\r\n?/g, '\n') ?? null;

/** The lines without their spaces; how long the row below the head of a table is drawn says nothing. */
const signsAndWords = ({ lines }: SourceBlock): string => lines.replace(/\s+/g, '').replace(/-{3,}/g, '---');
const isSameSource = (before: SourceBlock, after: SourceBlock): boolean => before.signs === after.signs && signsAndWords(before) === signsAndWords(after);

/** The lines themselves, for what the blocks made of them do not say. */
function linesOf(before: SourceBlock | null, after: SourceBlock | null): readonly SourceBlock[] {
  const code = (fate: Fate, block: SourceBlock | null): readonly SourceBlock[] =>
    block === null ? [] : [{ ...block, kind: 'code', level: 0, head: false, mark: '', cells: [], source: block.lines, was: null, asWritten: true, fate }];
  return [...code('gone', before), ...code('new', after)];
}
const allGone = (block: SourceBlock): readonly SourceBlock[] => [as('gone', block), ...(block.isFull ? [] : linesOf(block, null))];
const allNew = (block: SourceBlock): readonly SourceBlock[] => [as('new', block), ...(block.isFull ? [] : linesOf(null, block))];

/** One list in which each block and word says whether it stays, comes or goes. */
function compareBlocks(before: readonly SourceBlock[], after: readonly SourceBlock[]): readonly SourceBlock[] {
  const blocks: SourceBlock[] = [];
  let gone: SourceBlock[] = [];
  let come: SourceBlock[] = [];
  const settle = (): void => {
    blocks.push(...pairUp(gone, come));
    gone = [];
    come = [];
  };
  for (const one of compare(before, after, keyOf)) {
    if (one.fate === 'same') {
      settle();
      blocks.push(one.after, ...(isSameSource(one.before, one.after) ? [] : linesOf(one.before, one.after)));
    } else if (one.fate === 'gone') {
      gone.push(one.before);
    } else {
      come.push(one.after);
    }
  }
  settle();
  return blocks;
}

/** Among blocks that went and came at one place: which one became which. */
function pairUp(gone: readonly SourceBlock[], come: readonly SourceBlock[]): readonly SourceBlock[] {
  if (sizeOf(gone) * sizeOf(come) > MOST_PAIRS) {
    return [...gone.flatMap(allGone), ...come.flatMap(allNew)];
  }
  const blocks: SourceBlock[] = [];
  let next = 0;
  let waiting: SourceBlock[] = [];
  /** What goes stands before what comes in its place. */
  const put = (upTo: number): void => {
    blocks.push(...gone.slice(next, upTo).flatMap(allGone), ...waiting);
    waiting = [];
  };
  for (const after of come) {
    const at = gone.findIndex((before, i) => i >= next && isLike(before, after));
    if (at < 0) {
      waiting.push(...allNew(after));
    } else {
      put(at);
      const before = gone[at]!;
      const isSaid = before.isFull && after.isFull && before.signs === after.signs;
      blocks.push(merge(before, after), ...(isSaid ? [] : linesOf(before, after)));
      next = at + 1;
    }
  }
  put(gone.length);
  return blocks;
}

const sizeOf = (blocks: readonly PageBlock[]): number => blocks.reduce((sum, { cells }) => sum + 1 + cells.flatMap(wordsOf).length, 0);

function isLike(before: PageBlock, after: PageBlock): boolean {
  if (before.kind !== after.kind || before.level !== after.level || before.head !== after.head || before.cells.length !== after.cells.length) {
    return false;
  }
  if (before.kind === 'diagram') {
    return true;
  }
  if (before.kind === 'row' && textOf({ ...before, cells: before.cells.slice(0, 1) }) === textOf({ ...after, cells: after.cells.slice(0, 1) })) {
    return true;
  }
  const [a, b] = [before, after].map(({ cells }) => cells.flatMap(wordsOf).filter(isWord));
  const common = compare(a!, b!, ({ text }) => text).filter(({ fate }) => fate === 'same').length;
  return common / Math.max(1, Math.max(a!.length, b!.length)) >= LIKE;
}

const as = (fate: Fate, block: SourceBlock): SourceBlock => ({ ...block, fate, cells: block.cells.map((runs) => runs.map((run) => ({ ...run, fate }))) });

const merge = (before: SourceBlock, after: SourceBlock): SourceBlock => ({
  ...after,
  cells: after.cells.map((runs, i) => compareRuns(before.cells[i] ?? [], runs)),
  was: before.source === after.source ? null : before.source,
});

/** Word by word; what goes stands before what comes in its place, and equal looks are joined again. */
function compareRuns(before: readonly Run[], after: readonly Run[]): readonly Run[] {
  const words = compare(wordsOf(before), wordsOf(after), ({ text, look, href }) => `${look} ${href ?? ''} ${text}`);
  const parts: { readonly same: boolean; readonly gone: Run[]; readonly come: Run[] }[] = [];
  for (const word of words) {
    const same = word.fate === 'same';
    if (parts.at(-1)?.same !== same) {
      parts.push({ same, gone: [], come: [] });
    }
    const part = parts.at(-1)!;
    if (word.fate !== 'new') {
      part.gone.push(word.before);
    }
    if (word.fate !== 'gone') {
      part.come.push(word.after);
    }
  }
  const joined: typeof parts = [];
  parts.forEach((part, i) => {
    const island = part.same && i > 0 && i < parts.length - 1 && part.come.filter(isWord).length <= ISLAND && !part.come.some(({ look }) => look === 'code');
    const last = joined.at(-1);
    if (last !== undefined && !last.same && (island || !part.same)) {
      last.gone.push(...part.gone);
      last.come.push(...part.come);
    } else {
      joined.push({ same: part.same, gone: [...part.gone], come: [...part.come] });
    }
  });
  const fated = (runs: readonly Run[], fate: Fate): readonly Run[] => runs.map((run) => ({ ...run, fate }));
  return joinLooks(joined.flatMap(({ same, gone, come }) => (same ? fated(come, 'same') : [...fated(gone, 'gone'), ...fated(come, 'new')])));
}

function joinLooks(runs: readonly Run[]): readonly Run[] {
  const joined: Run[] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (last !== undefined && last.look === run.look && last.href === run.href && last.fate === run.fate && run.look !== 'code') {
      joined[joined.length - 1] = { ...last, text: last.text + run.text };
    } else {
      joined.push(run);
    }
  }
  return joined;
}
