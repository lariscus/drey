import { bestPairs, equalPairs, fillRuns, type Pair } from './align';
import { type Block, blocksOf } from './blocks';
import { type Draft, placesOf } from './draft';
import { parting, type Sharing, sharingOf, wider } from './gaps';
import { tableDrafts } from './table-places';
import type { ChangedPlace, TextEdit } from './types';
import { Likeness, wordPieces } from './words';

/** Two blocks are one changed block from this likeness on, wherever between their neighbours they stand. */
const SAME_BLOCK = 0.5;
const PROSE = new Set(['paragraph', 'heading', 'item', 'quote', 'callout']);

/**
 * The places where `now` differs from `before`, in the order of the text. The answer hangs on the two texts alone.
 *
 * Equal blocks are found first, then in the runs between them the likest ones, then what is left by its place and
 * kind. What finds no partner came or went.
 */
export function placesBetween(before: string, now: string): readonly ChangedPlace[] {
  return before === now ? [] : placesOf(new Comparison(before, now).drafts());
}

function pairsOf(a: readonly Block[], b: readonly Block[], likeness: Likeness): Pair[] {
  const key = (block: Block): string => `${block.kind}\n${block.key}`;
  const within =
    (score: (x: Block, y: Block) => number) =>
    (x: { from: number; to: number }, y: { from: number; to: number }): Pair[] =>
      bestPairs(x.to - x.from, y.to - y.from, (i, j) => score(a[x.from + i]!, b[y.from + j]!)).map(([i, j]): Pair => [x.from + i, y.from + j]);
  const equal = equalPairs(a.map(key), b.map(key));
  const alike = fillRuns(
    equal,
    a.length,
    b.length,
    within((x, y) => {
      const score = x.kind === y.kind || (PROSE.has(x.kind) && PROSE.has(y.kind)) ? likeness.of(x.text, y.text) : 0;
      return score >= SAME_BLOCK ? score : 0;
    }),
  );
  return fillRuns(
    alike,
    a.length,
    b.length,
    within((x, y) => (x.kind === y.kind || lostTable(x, y) || lostTable(y, x) ? 1 : 0)),
  );
}

/** A table on one side, on the other lines with pipes that are none (any more). */
function lostTable(table: Block, text: Block): boolean {
  return table.kind === 'table' && text.kind === 'paragraph' && text.text.includes('|');
}

/** Indexes of blocks: `[from, to)`. */
interface Stretch {
  readonly from: number;
  readonly to: number;
}

/** A run of blocks that went and blocks that came between two that both texts have, with the gaps around each. */
interface Run {
  readonly gone: Stretch;
  readonly came: Stretch;
  readonly gapsBefore: readonly string[];
  readonly gapsNow: readonly string[];
  /** The gap in front of what came, where what went would stand. */
  readonly point: { readonly from: number; readonly to: number; readonly text: string };
  /** Where the block after the run starts in the text before. */
  readonly next: number;
}

class Comparison {
  private readonly a: readonly Block[];
  private readonly b: readonly Block[];
  private readonly likeness = new Likeness();
  private readonly out: Draft[] = [];
  /** The last item that came into or went out of a numbered list, by the list: it takes the new numbers along. */
  private readonly owners = new Map<string, { undo: TextEdit[] }>();

  constructor(
    private readonly before: string,
    private readonly now: string,
  ) {
    this.a = blocksOf(before);
    this.b = blocksOf(now);
  }

  drafts(): Draft[] {
    if (this.a.some(({ open }) => open) !== this.b.some(({ open }) => open)) {
      return [this.restAsOne()];
    }
    let i = 0;
    let j = 0;
    for (const [x, y] of [...pairsOf(this.a, this.b, this.likeness), [this.a.length, this.b.length] as const]) {
      this.run({ from: i, to: x }, { from: j, to: y });
      if (x < this.a.length) {
        this.pair(this.a[x]!, this.b[y]!);
      }
      i = x + 1;
      j = y + 1;
    }
    return this.out;
  }

  /**
   * Code that one of the texts never closes swallows all that follows, so nothing behind it can be compared: from the
   * first difference on the rest of the note is one place.
   */
  private restAsOne(): Draft {
    let same = 0;
    while (this.a[same]?.text === this.b[same]?.text && this.gap('before', same).text === this.gap('now', same).text) {
      same++;
    }
    const [was, is] = [this.gap('before', same), this.gap('now', same)];
    const oldFrom = was.text === is.text ? was.to : was.from;
    const from = was.text === is.text ? is.to : is.from;
    const old = this.before.slice(oldFrom);
    const to = this.now.length;
    return { kind: 'block', change: 'changed', block: 'other', from, to, before: old, shown: { from, to }, old, oldFrom, mark: ['rest'] };
  }

  /** The blank lines in front of block `index`, or behind the last one. */
  private gap(side: 'before' | 'now', index: number): { from: number; to: number; text: string } {
    const [text, blocks] = side === 'before' ? [this.before, this.a] : [this.now, this.b];
    const from = blocks[index - 1]?.to ?? 0;
    const to = blocks[index]?.from ?? text.length;
    return { from, to, text: text.slice(from, to) };
  }

  /** What stands between two blocks both texts have. */
  private run(gone: Stretch, came: Stretch): void {
    const run: Run = {
      gone,
      came,
      gapsBefore: Array.from({ length: gone.to - gone.from + 1 }, (_, i) => this.gap('before', gone.from + i).text),
      gapsNow: Array.from({ length: came.to - came.from + 1 }, (_, j) => this.gap('now', came.from + j).text),
      point: this.gap('now', came.from),
      next: this.a[gone.to]?.from ?? this.before.length,
    };
    if (gone.from === gone.to && came.from === came.to) {
      if (run.gapsBefore[0] !== run.gapsNow[0]) {
        this.out.push(spacing(run.point.from, run.point.to, run.gapsBefore[0]!, ['gap', run.next]));
      }
      return;
    }
    const sharing = sharingOf(run.gapsBefore, run.gapsNow);
    for (let i = 0; i < gone.to - gone.from; i++) {
      this.removed(run, sharing, i);
    }
    for (let j = 0; j < came.to - came.from; j++) {
      this.inserted(run, sharing, j);
    }
  }

  private removed({ gone, came, gapsBefore, point }: Run, sharing: Sharing, i: number): void {
    const block = this.a[gone.from + i]!;
    const last = i === gone.to - gone.from - 1;
    const above = this.b[came.from - 1];
    const below = this.b[came.from];
    // Beside the block it stood beside, the gap of before is right, however narrow.
    const underSame = i === 0 && above?.text === this.a[gone.from - 1]?.text;
    const overSame = last && below?.text === this.a[gone.to]?.text;
    const front = underSame ? gapsBefore[0]! : above === undefined ? '' : parting(above, block, gapsBefore[i]!);
    const back = overSame ? gapsBefore[i + 1]! : below === undefined ? point.text : parting(block, below, gapsBefore[i + 1]!);
    const whole = sharing === 'both' && i === 0;
    const at = sharing === 'front' ? point.from : point.to;
    this.push(block, 'before', {
      kind: 'block',
      change: 'removed',
      block: block.kind,
      from: whole ? point.from : at,
      to: at,
      before: sharing === 'front' ? gapsBefore[i]! + block.text : (whole ? gapsBefore[0]! : '') + block.text + gapsBefore[i + 1]!,
      shown: { from: point.to, to: point.to },
      old: block.text,
      oldFrom: block.from,
      undo: [{ from: point.from, to: point.to, insert: front + block.text + back }],
      mark: [block.from],
    });
  }

  private inserted({ gone, came, gapsBefore, gapsNow, next }: Run, sharing: Sharing, j: number): void {
    const block = this.b[came.from + j]!;
    const front = this.gap('now', came.from + j);
    const back = this.gap('now', came.from + j + 1);
    const above = this.b[came.from + j - 1];
    const below = this.b[came.from + j + 1];
    const alone = gone.from === gone.to && came.to - came.from === 1;
    const asBefore = alone && above?.text === this.a[gone.from - 1]?.text && below?.text === this.a[gone.to]?.text;
    const left = above === undefined ? front.text : below === undefined ? back.text : parting(above, below, wider(gapsNow[j]!, gapsNow[j + 1]!));
    const whole = sharing === 'both' && j === 0 && gone.from === gone.to;
    this.push(block, 'now', {
      kind: 'block',
      change: 'inserted',
      block: block.kind,
      from: sharing === 'front' || whole ? front.from : block.from,
      to: sharing === 'front' ? block.to : back.to,
      before: whole ? gapsBefore[0]! : '',
      shown: { from: block.from, to: block.to },
      old: '',
      oldFrom: next,
      undo: [{ from: front.from, to: back.to, insert: asBefore ? gapsBefore[0]! : left }],
      mark: [next, block.key],
    });
  }

  private push(block: Block, side: 'before' | 'now', draft: Draft): void {
    if (block.number === null) {
      this.out.push(draft);
      return;
    }
    const undo = [...draft.undo!];
    this.out.push({ ...draft, undo });
    this.owners.set(`${side}${block.number.list}`, { undo });
  }

  /** A block both texts have: the same, or changed. */
  private pair(was: Block, is: Block): void {
    if (was.text === is.text) {
      return;
    }
    if (was.kind === 'table' && is.kind === 'table') {
      const inside = tableDrafts(this.before, was, this.now, is, this.likeness);
      this.out.push(...(typeof inside === 'string' ? [changed(was, is, { kind: 'table', table: { type: 'whole', reason: inside } })] : inside));
      return;
    }
    if (was.kind === 'table' || is.kind === 'table') {
      this.out.push(changed(was, is, { kind: 'table', block: 'table', table: { type: 'whole', reason: 'syntax' } }));
      return;
    }
    const skip = this.renumbered(was, is) ? is.number!.from + is.number!.text.length - is.from : 0;
    const old = skip === 0 ? was.text : was.text.slice(was.number!.from + was.number!.text.length - was.from);
    const text = is.text.slice(skip);
    if (old === text) {
      return;
    }
    if (was.key === is.key && was.kind === is.kind) {
      // Another number that no item come or gone explains is a change to show; else only the spaces differ.
      const counted = skip === 0 && was.number?.text !== is.number?.text;
      this.out.push(counted ? changed(was, is, { kind: 'block' }) : spacing(is.from + skip, is.to, old, ['block', was.from]));
      return;
    }
    const pieces = wordPieces(old, text, is.from + skip, is.kind === 'code');
    this.out.push({ ...changed(was, is, { kind: pieces === null ? 'block' : 'words', pieces }), from: is.from + skip, before: old, mark: [was.from, is.key] });
  }

  /** Whether the item only has another number because one above it came or went; the number then goes with that place. */
  private renumbered(was: Block, is: Block): boolean {
    if (was.number === null || is.number === null || was.number.text === is.number.text) {
      return false;
    }
    const owner = this.owners.get(`now${is.number.list}`) ?? this.owners.get(`before${was.number.list}`);
    if (owner === undefined || was.number.from - was.from !== is.number.from - is.from) {
      return false;
    }
    const { from, text } = is.number;
    owner.undo.push({ from, to: from + text.length, insert: was.number.text });
    this.out.push(spacing(from, from + text.length, was.number.text, ['number', was.from]));
    return true;
  }
}

/** A difference nobody sees. */
function spacing(from: number, to: number, before: string, mark: Draft['mark']): Draft {
  return { kind: 'block', change: 'changed', block: 'spacing', quiet: true, from, to, before, shown: { from, to }, old: before, oldFrom: 0, mark };
}

function changed(was: Block, is: Block, more: Pick<Draft, 'kind'> & Partial<Draft>): Draft {
  return {
    change: 'changed',
    block: is.kind,
    from: is.from,
    to: is.to,
    before: was.text,
    shown: { from: is.from, to: is.to },
    old: was.text,
    oldFrom: was.from,
    mark: [was.from, is.text],
    ...more,
  };
}
