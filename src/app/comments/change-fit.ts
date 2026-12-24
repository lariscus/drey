/**
 * Where a thread points in the tab's buffer (D-280). An open change is placed by the shared
 * fit rule (`locatePlaces`, `shared/review/place-fit.ts`: carried position, else recorded, else the one
 * occurrence with the recorded context; every place, in recorded order) — applied whole or not at all, and never
 * onto the same words elsewhere. A carried position belongs to a place, not to an index ({@link carriedFor}). A comment and a settled change are found by MRSF's re-anchoring as before. Pure.
 */
import { heldFor, isSuggestion, lineStarts, locatePlaces, placeKey, placesOf, reanchor, type AnchorStatus, type ChangePlace, type HeldSpan, type MrsfComment, type ReviewThread } from '../../../shared/review';

/** Where one place of a thread points in the open buffer right now. */
export interface ThreadPlace {
  readonly status: AnchorStatus;
  readonly from?: number;
  readonly to?: number;
  /** The place this position was found for ({@link placeKey}); a position is carried only to that place. */
  readonly of?: string;
}

export { placeKey };

/** A thread's positions after its places were recorded where they stand: each belongs to its place as recorded now. */
export const rekeyed = (at: readonly ThreadPlace[], places: readonly ChangePlace[]): ThreadPlace[] =>
  at.map((one, i) => (one.of === undefined || places[i] === undefined ? one : { ...one, of: placeKey(places[i]!) }));

/**
 * The carried positions handed to `places`: each to the place it was found for, matched by {@link placeKey}, each
 * used at most once ({@link heldFor}). A new or changed place gets none: after a change kept its id with places taken
 * back (R4), a position never passes to whatever place now stands at its index.
 */
export const carriedFor = (places: readonly ChangePlace[], carried: readonly (ThreadPlace | undefined)[] | undefined): (ThreadPlace | undefined)[] | undefined =>
  heldFor(places, carried);

/** Every place of a thread detached — what a change shows when it cannot be placed. */
export const detachedAll = (count: number): ThreadPlace[] => Array.from({ length: Math.max(1, count) }, () => ({ status: 'detached' as const }));

/** Where an open change's places stand in `buffer` (`carried`: where the editor held them), or `null`. */
export function confirmedPlaces(
  places: readonly ChangePlace[],
  buffer: string,
  carried?: readonly (ThreadPlace | undefined)[],
  starts?: readonly number[],
): ThreadPlace[] | null {
  return locatePlaces(places, buffer, carriedFor(places, carried), starts)?.map((span, i) => ({ status: 'exact' as const, ...span, of: placeKey(places[i]!) })) ?? null;
}

/**
 * Where a thread's places point in `buffer`. A comment, and a settled change, by MRSF's re-anchoring (a settled
 * change with a place gone shows detached). An open change by {@link confirmedPlaces} — else detached as a whole.
 */
export function placeThread(root: MrsfComment, buffer: string, carried?: readonly ThreadPlace[]): ThreadPlace[] {
  const places = placesOf(root);
  if (places.length > 0 && !root.resolved) {
    return confirmedPlaces(places, buffer, carried) ?? detachedAll(places.length);
  }
  const at = (places.length === 0 ? [root] : places).map((anchor) => reanchor(buffer, anchor));
  return at.some((one) => one.status === 'detached') ? detachedAll(at.length) : at;
}

const pointed = (at: readonly ThreadPlace[] | undefined): at is readonly ThreadPlace[] =>
  at !== undefined && at.length > 0 && at.every((one) => one.from !== undefined && one.to !== undefined);

/**
 * Every thread placed in `buffer` ({@link placeThread}), each open change from where `carried` holds it or, when it
 * holds none, where `held` last had it — and the open changes that cannot be placed, with that last position.
 */
export function placeAll(
  threads: readonly ReviewThread[],
  buffer: string,
  carried: ReadonlyMap<string, readonly ThreadPlace[]>,
  held: ReadonlyMap<string, readonly ThreadPlace[]>,
): { places: Map<string, ThreadPlace[]>; waiting: Map<string, readonly ThreadPlace[]> } {
  const waiting = new Map<string, readonly ThreadPlace[]>();
  const places = new Map<string, ThreadPlace[]>();
  for (const { root } of threads) {
    const now = carried.get(root.id);
    const last = pointed(now) ? now : held.get(root.id);
    const at = placeThread(root, buffer, last);
    if (!root.resolved && isSuggestion(root) && !pointed(at)) {
      waiting.set(root.id, last ?? []);
    }
    places.set(root.id, at);
  }
  return { places, waiting };
}

/**
 * The waiting changes found again in `buffer` (one line table for the pass); found ones, and settled or gone ones,
 * leave `waiting`.
 */
export function refind(
  waiting: Map<string, readonly ThreadPlace[]>,
  find: (id: string) => MrsfComment | undefined,
  buffer: string,
): Map<string, ThreadPlace[]> {
  const found = new Map<string, ThreadPlace[]>();
  const starts = lineStarts(buffer);
  for (const [id, last] of [...waiting]) {
    const root = find(id);
    const at = root === undefined || root.resolved ? null : confirmedPlaces(placesOf(root), buffer, last, starts);
    if (root === undefined || root.resolved || at !== null) {
      waiting.delete(id);
    }
    if (at !== null) {
      found.set(id, at);
    }
  }
  return found;
}

/** Where a waiting change was last held, moved by an edit (`map`): an insertion at a place's edge stays outside it. */
export function mapHeld(last: readonly ThreadPlace[], map: (pos: number, assoc: -1 | 1) => number): ThreadPlace[] {
  return last.map((one) => {
    if (one.from === undefined || one.to === undefined) {
      return one;
    }
    const from = map(one.from, 1);
    return { ...one, from, to: Math.max(from, map(one.to, -1)) };
  });
}

/**
 * D-279, D-285: where the tab holds each open change for the store, each position with the key of the place it was
 * found for (`of`): where it points now, else where it was last held (`waiting`). Changes held nowhere are left out;
 * the store matches each position to its place by that key ({@link heldFor}).
 */
export function heldChanges(
  roots: readonly MrsfComment[],
  now: (id: string) => readonly ThreadPlace[] | undefined,
  waiting: (id: string) => readonly (ThreadPlace | undefined)[] | undefined,
): Map<string, HeldSpan[]> {
  const out = new Map<string, HeldSpan[]>();
  for (const root of roots) {
    if (!isSuggestion(root) || root.resolved) {
      continue;
    }
    const held = (now(root.id) ?? waiting(root.id) ?? []).flatMap((one) =>
      one?.from === undefined || one.to === undefined || one.of === undefined ? [] : [{ from: one.from, to: one.to, of: one.of }],
    );
    if (held.length > 0) {
      out.set(root.id, held);
    }
  }
  return out;
}

/** The edit accepting one place of a change makes to the buffer: the anchor replaced, or the proposal inserted after it. */
export interface PlaceEdit {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

/** The edits accepting a change makes, every place in order, from where its places stand (`at`). */
export const placeEdits = (places: readonly ChangePlace[], at: readonly ThreadPlace[]): PlaceEdit[] =>
  places.map((place, i) => {
    const one = at[i]!;
    return place.insertAfter ? { from: one.to!, to: one.to!, insert: place.proposed } : { from: one.from!, to: one.to!, insert: place.proposed };
  });
