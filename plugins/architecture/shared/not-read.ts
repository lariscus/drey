import type { Look } from './messages';

/** The file a gap is about: `src/a.ts`, or `src/a.ts > ./gone` for an import that leads nowhere. */
const fileOf = (gap: string): string => gap.split(' > ')[0]!;

/** The files a picture speaks of; those of the whole project are all of them, and none stands out. */
function filesOf(look: Look): readonly (string | null)[] {
  if (look.kind === 'system') {
    return [];
  }
  return look.kind === 'function' ? look.picture.blocks.map(({ at }) => at?.file ?? null) : [...look.picture.middle, ...look.picture.left, ...look.picture.right].map(({ file }) => file);
}

/** What was not read in full and lies in a file of the picture: only there something can be missing in it. */
export function gapsIn(look: Look | null, gaps: readonly string[]): readonly string[] {
  const files = new Set(look === null ? [] : filesOf(look));
  return [...new Set(gaps.map(fileOf))].filter((file) => files.has(file));
}
