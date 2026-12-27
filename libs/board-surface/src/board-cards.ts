/**
 * The pure half of a lane: which cards a filter leaves, in which order a sort shows them, what the head counts.
 */
import type { BoardCard, BoardLane, BoardSort } from '../../../shared/plugin-api/board';
import { foldText } from '../../../shared/section-search/fold';

/** The filter's words: split on white space, case and accents aside; no words = no filter. */
export function filterWords(text: string): readonly string[] {
  return foldText(text)
    .split(/\s+/)
    .filter((word) => word !== '');
}

/** The cards whose `filterText` holds every word of the filter. */
export function filterCards<T extends BoardCard>(cards: readonly T[], text: string): readonly T[] {
  const words = filterWords(text);
  if (words.length === 0) {
    return cards;
  }
  return cards.filter((card) => {
    const hay = foldText(card.filterText);
    return words.every((word) => hay.includes(word));
  });
}

/** The sort a lane shows: the owner's pick if the lane still offers it, else the lane's default, else its first. */
export function sortShown<T extends BoardCard>(lane: BoardLane<T>, picked: string | undefined): BoardSort<T> | null {
  const sorts = lane.sorts ?? [];
  return sorts.find((sort) => sort.id === picked) ?? sorts.find((sort) => sort.id === lane.defaultSort) ?? sorts[0] ?? null;
}

/** The cards in the order the sort shows; a sort without `compare` keeps the caller's order. A stable sort. */
export function sortCards<T extends BoardCard>(cards: readonly T[], sort: BoardSort<T> | null): readonly T[] {
  const compare = sort?.compare;
  if (compare === undefined) {
    return cards;
  }
  return cards
    .map((card, index) => ({ card, index }))
    .sort((a, b) => compare(a.card, b.card) || a.index - b.index)
    .map((entry) => entry.card);
}

/** What the cards count for in the head. */
export function countOf(cards: readonly BoardCard[]): number {
  return cards.reduce((sum, card) => sum + (card.count ?? 1), 0);
}

/** The head's count: *n of m* while a filter narrows the lane, else the caller's words or the plain count. */
export function headCount<T extends BoardCard>(lane: BoardLane<T>, shown: readonly T[], filtering: boolean, of: (n: number, m: number) => string): string {
  if (filtering) {
    return of(countOf(shown), countOf(lane.cards));
  }
  return lane.countText ?? String(countOf(lane.cards));
}

/** The keys of one group in the order shown, with `dragged` moved to stand before `before` (null = at the end). */
export function reorderKeys(keys: readonly string[], dragged: string, before: string | null): readonly string[] {
  const rest = keys.filter((key) => key !== dragged);
  const at = before === null ? rest.length : rest.indexOf(before);
  rest.splice(at < 0 ? rest.length : at, 0, dragged);
  return rest;
}
