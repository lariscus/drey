/**
 * The blank lines between blocks. The places of a run of blocks that came or went share them out, so that all of
 * them together are exact; one place taken back alone gets the gaps it needs, so that two paragraphs never run into
 * one another and a line never becomes a part of the block above it.
 */
import type { Block } from './blocks';

/** How the places of a run share the gaps: each has the one in front of it, or behind it, or the first has both. */
export type Sharing = 'front' | 'back' | 'both';

export function sharingOf(gapsBefore: readonly string[], gapsNow: readonly string[]): Sharing {
  if (gapsBefore.at(-1) === gapsNow.at(-1)) {
    return 'front';
  }
  return gapsBefore[0] === gapsNow[0] ? 'back' : 'both';
}

const breaks = (gap: string): number => gap.split('\n').length - 1;

/** What kind of list an item is one of: its bullet, or what stands behind its number. */
function listOf(block: Block): string | null {
  return block.kind === 'item' ? (/^[ \t]*(?:\d+)?([-*+.)])/.exec(block.text)?.[1] ?? null) : null;
}

/** `gap` when it parts the two blocks, else an empty line; at an end of the text there is nothing to part. */
export function parting(above: Block | undefined, below: Block | undefined, gap: string): string {
  if (above === undefined || below === undefined) {
    return gap;
  }
  const needed = listOf(above) !== null && listOf(above) === listOf(below) ? 1 : 2;
  return breaks(gap) >= needed ? gap : '\n'.repeat(needed);
}

export function wider(a: string, b: string): string {
  return breaks(a) >= breaks(b) ? a : b;
}
