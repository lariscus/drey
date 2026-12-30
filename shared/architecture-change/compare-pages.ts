import { align } from './align';
import { touched, type ChangedPage, type Fate, type PageBlock } from './changed-page';
import { compareTexts, countWords, LIKE, wordsOf } from './compare-texts';
import { compare } from './longest-common';
import { blocksOf, type SourceBlock } from './page-blocks';

const textOf = ({ cells }: PageBlock): string => cells.map((runs) => runs.map(({ text, look, href }) => `${look} ${href ?? ''} ${text}`).join('')).join('|');
const keyOf = (block: PageBlock): string => `${block.kind} ${block.level} ${String(block.head)} ${textOf(block)} ${block.kind === 'code' ? block.mark : ''} ${block.source}`;

/** Blocks with more pairs of words than this are not searched for the ones that became each other. */
const MOST_PAIRS = 40_000_000;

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
  return align(gone, come, ([before], [after]) => likeness(before!, after!)).flatMap(({ before: [before], after: [after] }) => {
    if (before === undefined || after === undefined) {
      return [...(before === undefined ? [] : allGone(before)), ...(after === undefined ? [] : allNew(after))];
    }
    const isSaid = before.isFull && after.isFull && before.signs === after.signs;
    return [merge(before, after), ...(isSaid ? [] : linesOf(before, after))];
  });
}

const sizeOf = (blocks: readonly PageBlock[]): number => blocks.reduce((sum, block) => sum + 1 + block.cells.flatMap(wordsOf).length, 0);
const wordsIn = ({ cells }: PageBlock): number => cells.reduce((sum, runs) => sum + countWords(runs), 0);
const plainOf = (block: PageBlock, cells = block.cells): string => cells.map((runs) => runs.map(({ text }) => text).join('')).join('|');

/** How much the two have in common; 0 where one did not become the other. */
function likeness(before: PageBlock, after: PageBlock): number {
  if (before.kind !== after.kind || before.level !== after.level || before.head !== after.head || before.cells.length !== after.cells.length) {
    return 0;
  }
  if (before.kind === 'diagram') {
    return 1 + compare(before.source.split('\n'), after.source.split('\n'), (line) => line.trim()).filter(({ fate }) => fate === 'same').length;
  }
  const kept = after.cells.map((runs, i) => compareTexts(before.cells[i]!, runs).kept);
  const all = kept.reduce((sum, one) => sum + one, 0);
  const more = Math.max(wordsIn(before), wordsIn(after));
  if (before.kind === 'row') {
    // A row is named by its first cell.
    const isNamed = plainOf(before, before.cells.slice(0, 1)) === plainOf(after, after.cells.slice(0, 1));
    return isNamed ? 1 + more + all : kept[0]! > 0 || all / Math.max(1, more) >= LIKE ? all : 0;
  }
  // The same words with another look or another address are the same text.
  return all > 0 ? all : more > 0 && plainOf(before) === plainOf(after) ? 1 : 0;
}

const as = (fate: Fate, block: SourceBlock): SourceBlock => ({ ...block, fate, cells: block.cells.map((runs) => runs.map((run) => ({ ...run, fate }))) });

const merge = (before: SourceBlock, after: SourceBlock): SourceBlock => ({
  ...after,
  cells: after.cells.map((runs, i) => compareTexts(before.cells[i] ?? [], runs).runs),
  was: before.source === after.source ? null : before.source,
});
