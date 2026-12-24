/** A page of the architecture with its planned text woven in: every block and every word says whether it stays, comes or goes. */
export type Fate = 'same' | 'new' | 'gone';

/** Some words with one look. */
export interface Run {
  readonly text: string;
  /** `struck`: words the page strikes out itself, which has nothing to do with the change. */
  readonly look: 'plain' | 'strong' | 'em' | 'code' | 'struck';
  readonly href: string | null;
  readonly fate: Fate;
}

export interface PageBlock {
  /** `row`: of a table, `head` for its first one. */
  readonly kind: 'heading' | 'paragraph' | 'item' | 'row' | 'code' | 'diagram' | 'quote';
  /** Of a heading its level, of an item how deep it stands. */
  readonly level: number;
  readonly head: boolean;
  /** What stands before an item, `•` or its number; of code its language. */
  readonly mark: string;
  /** `same` also where only some of its words change: then the runs say it. */
  readonly fate: Fate;
  readonly cells: readonly (readonly Run[])[];
  /** Of a diagram and of code. Where the other blocks do not say what changes, the lines of the page stand there as code. */
  readonly source: string;
  /** The source it had, when that changes. */
  readonly was: string | null;
  /**
   * These are lines of the file as they are written, there to show a change no reader of the page sees or the block above
   * does not say. They are not part of the page as it reads.
   */
  readonly asWritten: boolean;
}

export interface ChangedPage {
  readonly path: string;
  readonly title: string;
  readonly blocks: readonly PageBlock[];
  /** The two texts differ, but only in spaces, empty lines or line ends. */
  readonly unseen: boolean;
}

export const touched = ({ fate, cells, was }: PageBlock): boolean => fate !== 'same' || was !== null || cells.some((runs) => runs.some((run) => run.fate !== 'same'));

/** The places where something changes, blocks that follow each other counted as one. */
export function changesOn({ blocks }: ChangedPage): readonly number[] {
  const groups: number[][] = [];
  blocks.forEach((block, at) => {
    if (touched(block)) {
      const last = groups.at(-1);
      if (last?.at(-1) === at - 1) {
        last.push(at);
      } else {
        groups.push([at]);
      }
    }
  });
  // What is still there in the final text stands for its group.
  return groups.map((group) => group.find((at) => blocks[at]!.fate !== 'gone') ?? group[0]!);
}

/** Where the page speaks of the first of these names it has: a place that changes comes before the others, and the row of a table that begins with the name before both. */
export function placeOnPage({ blocks }: ChangedPage, names: readonly string[]): number | null {
  for (const name of names) {
    const named = ({ text, look }: Run): boolean => look === 'code' && (text === name || text.startsWith(`${name}(`) || text.endsWith(`.${name}`));
    const tests = [
      (block: PageBlock) => touched(block) && block.kind === 'row' && block.cells[0]?.some(named) === true,
      (block: PageBlock) => touched(block) && block.cells.some((runs) => runs.some(named)),
      (block: PageBlock) => block.kind === 'row' && block.cells[0]?.some(named) === true,
      (block: PageBlock) => block.cells.some((runs) => runs.some(named)),
      (block: PageBlock) => block.source.includes(name),
    ];
    for (const test of tests) {
      const at = blocks.findIndex((block) => block.fate !== 'gone' && test(block));
      if (at >= 0) {
        return at;
      }
    }
  }
  return null;
}
