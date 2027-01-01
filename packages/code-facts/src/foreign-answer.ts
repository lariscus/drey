import type { CodePlace, ImportGap, TreeFacts } from './facts';

/** What a reader of another language answers: the part of the facts that depends on the language. */
export interface ForeignAnswer extends Pick<TreeFacts, 'declarations' | 'places' | 'users' | 'edges' | 'calls'> {
  /** Files with mistakes in their text. */
  readonly broken: readonly string[];
  /** Files for another system than the one that was read, with a part that is hidden, or too deep to read. */
  readonly skipped: readonly string[];
  /** What the tree names as its own and has not. */
  readonly lost: readonly ImportGap[];
  /** As `ReadingGaps.calls`. */
  readonly unsure: Readonly<Record<string, readonly CodePlace[]>>;
}

/** The input both readers take. */
export const inputOf = (texts: ReadonlyMap<string, string>): string => JSON.stringify({ files: Object.fromEntries(texts) });

/** A reader may take as much as the rest of the program (`code-facts-program.ts`); Node's own limit does not hold WebAssembly. */
export const MOST_MEMORY = 3072 * 1024 * 1024;
/** `code-facts-program.ts` knows a tree that is too large by these words. */
export const TOO_LARGE = 'Allocation failed: the reader needs too much memory';
