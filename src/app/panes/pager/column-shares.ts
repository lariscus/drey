import { BESIDE_COLUMN_PX, COLUMN_SEAM_PX } from './pager-fit';

/**
 * The widths the owner gave the columns of a view, as shares of the document area. Pure.
 *
 * A width belongs to a place, not to a document, and each number of columns has its own set. A set that is missing
 * means equal columns. What is drawn is computed from the set and the measured width at every size; a window that
 * gets narrower therefore changes no share, and the old width gives the old columns back.
 */
export type ColumnShares = Readonly<Record<number, readonly number[]>>;

/** Two shares nearer than this are the same: far under a pixel in any window. */
const SAME = 1e-6;

/**
 * The columns' widths in px, seams taken off: each its share, none under 420 px. A column whose share would be less is
 * held there and the others give, in proportion. Equal where nothing is set or not even 420 px each fit. The heights of
 * the areas in a column follow the same rule with another `least`.
 */
export function columnWidths(shares: readonly number[] | undefined, count: number, areaWidth: number, least = BESIDE_COLUMN_PX): number[] {
  const room = Math.max(0, areaWidth - (count - 1) * COLUMN_SEAM_PX);
  const equal = Array.from({ length: count }, () => room / count);
  if (shares === undefined || shares.length !== count || room <= count * least) {
    return equal;
  }
  const held = new Set<number>();
  for (;;) {
    const free = room - held.size * least;
    const sum = shares.reduce((all, share, at) => (held.has(at) ? all : all + share), 0);
    const widths = shares.map((share, at) => (held.has(at) ? least : (share / sum) * free));
    const short = widths.findIndex((width, at) => !held.has(at) && width < least);
    if (short === -1) {
      return widths;
    }
    held.add(short);
  }
}

/**
 * The shares after the line `seam` (0: between the first two columns) went to where the column left of it is `leftPx`
 * wide. Only its two neighbours change, and it stops at 420 px on both sides. A column elsewhere that the window holds
 * at 420 px keeps the share it was given. `null`: every column is equal again, there is nothing to keep.
 */
export function movedSeam(shares: readonly number[] | undefined, widths: readonly number[], seam: number, leftPx: number, least = BESIDE_COLUMN_PX): readonly number[] | null {
  const pair = widths[seam] + widths[seam + 1];
  const left = Math.max(least, Math.min(pair - least, leftPx));
  // What a pixel is worth, read off a column that shows its share: the widest is held only when all are.
  const widest = widths.indexOf(Math.max(...widths));
  const before = shares ?? widths;
  const perPx = before[widest] / widths[widest];
  const next = before.map((share, at) => (at === seam ? left * perPx : at === seam + 1 ? (pair - left) * perPx : share));
  const sum = next.reduce((all, share) => all + share, 0);
  const kept = next.map((share) => share / sum);
  return kept.every((share) => Math.abs(share - 1 / kept.length) < SAME) ? null : kept;
}

/** The shares as they were stored: a set that is no set of shares is left out, so its columns are equal. */
export function readColumnShares(raw: unknown): ColumnShares {
  if (typeof raw !== 'object' || raw === null) {
    return {};
  }
  const isShare = (share: unknown): boolean => typeof share === 'number' && share > 0 && share < 1;
  return Object.fromEntries(
    Object.entries(raw).filter(([count, set]) => Number(count) >= 2 && Array.isArray(set) && set.length === Number(count) && set.every(isShare)),
  );
}
