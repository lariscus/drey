import type { ChangedPlace, TextEdit } from './types';

/** A place without its id and with its way back only when that is more than the one replacement. */
export type Draft = Omit<ChangedPlace, 'id' | 'undo' | 'quiet' | 'pieces' | 'table'> &
  Partial<Pick<ChangedPlace, 'quiet' | 'pieces' | 'table'>> & {
    readonly undo?: readonly TextEdit[];
    /** What tells this place from every other one: only things that stay while other places are taken back. */
    readonly mark: readonly (string | number)[];
  };

/** A short hash of a text, the same on every machine (53 bits, after cyrb53). */
function hashOf(text: string): string {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    high = Math.imul(high ^ code, 2654435761);
    low = Math.imul(low ^ code, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return (4294967296 * (2097151 & low) + (high >>> 0)).toString(36);
}

/** The drafts as places in the order of the text now; two places that say the same are told apart by their order. */
export function placesOf(drafts: readonly Draft[]): ChangedPlace[] {
  const seen = new Map<string, number>();
  return [...drafts]
    .sort((a, b) => a.from - b.from)
    .map(({ mark, undo, ...draft }) => {
      const hash = hashOf(JSON.stringify([draft.kind, draft.change, draft.block, ...mark]));
      const count = seen.get(hash) ?? 0;
      seen.set(hash, count + 1);
      return {
        quiet: false,
        pieces: null,
        table: null,
        ...draft,
        id: count === 0 ? hash : `${hash}-${count + 1}`,
        undo: undo ?? [{ from: draft.from, to: draft.to, insert: draft.before }],
      };
    });
}
