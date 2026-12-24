import { describe, expect, it } from 'vitest';
import type { BoardCard, BoardLane } from '../../../shared/plugin-api/board';
import { countOf, filterCards, headCount, reorderKeys, sortCards, sortShown } from './board-cards';
import { createBoardViewState, viewStateKey } from './board-view-state';

interface Card extends BoardCard {
  readonly title: string;
  readonly age: number;
}

const card = (key: string, title: string, age: number, count?: number): Card => ({ key, title, age, filterText: title, ...(count === undefined ? {} : { count }) });
const cards = [card('a', 'Login fails after the token refresh', 2), card('b', 'Remember the last login per vault', 48), card('c', 'Copilot usage reader', 1)];

describe('a lane\'s filter, sort and count (req-891)', () => {
  it('keeps the cards that hold every word, in any case', () => {
    expect(filterCards(cards, 'LOGIN').map((c) => c.key)).toEqual(['a', 'b']);
    expect(filterCards(cards, 'login vault').map((c) => c.key)).toEqual(['b']);
    expect(filterCards(cards, '   ')).toBe(cards);
  });

  it('shows the picked sort while the lane offers it, else the default, else the first', () => {
    const lane: BoardLane<Card> = { id: 'q', name: 'Queued', cards, sorts: [{ id: 'hand', label: 'Hand order' }, { id: 'title', label: 'Title' }], defaultSort: 'title' };
    expect(sortShown(lane, 'hand')?.id).toBe('hand');
    expect(sortShown(lane, 'gone')?.id).toBe('title');
    expect(sortShown({ ...lane, defaultSort: undefined }, undefined)?.id).toBe('hand');
    expect(sortShown({ ...lane, sorts: [] }, 'hand')).toBeNull();
  });

  it('sorts stably by compare and keeps the caller\'s order without one', () => {
    expect(sortCards(cards, { id: 'hand', label: 'Hand order' }).map((c) => c.key)).toEqual(['a', 'b', 'c']);
    expect(sortCards(cards, { id: 'new', label: 'Newest first', compare: (x, y) => x.age - y.age }).map((c) => c.key)).toEqual(['c', 'a', 'b']);
    const same = sortCards(cards, { id: 'none', label: 'None', compare: () => 0 });
    expect(same.map((c) => c.key)).toEqual(['a', 'b', 'c']);
  });

  it('counts n of m while a filter narrows the lane, else the caller\'s words or the cards\' counts', () => {
    const lane: BoardLane<Card> = { id: 'i', name: 'Inbox', cards: [...cards, card('d', 'Order', 0, 3)] };
    const of = (n: number, m: number): string => `${n} of ${m}`;
    expect(countOf(lane.cards)).toBe(6);
    expect(headCount(lane, lane.cards, false, of)).toBe('6');
    expect(headCount(lane, filterCards(lane.cards, 'login'), true, of)).toBe('2 of 6');
    expect(headCount({ ...lane, countText: '2 of 3 sessions' }, lane.cards, false, of)).toBe('2 of 3 sessions');
  });

  it('moves a dragged key before another or to the end', () => {
    expect(reorderKeys(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(reorderKeys(['a', 'b', 'c'], 'a', null)).toEqual(['b', 'c', 'a']);
  });
});

describe('a board\'s view state (req-872 moved into the core)', () => {
  const storage = (): Storage => {
    const items = new Map<string, string>();
    return {
      get length() {
        return items.size;
      },
      clear: () => items.clear(),
      getItem: (key) => items.get(key) ?? null,
      key: (i) => [...items.keys()][i] ?? null,
      removeItem: (key) => void items.delete(key),
      setItem: (key, value) => void items.set(key, value),
    };
  };

  it('folds an empty lane until the owner says otherwise, and keeps his choice and sort per board', () => {
    const store = storage();
    const view = createBoardViewState(store, 'tickets.work');
    expect(view.isFolded('done', true)).toBe(true);
    expect(view.isFolded('inbox', false)).toBe(false);
    view.setFolded('done', false);
    view.setFolded('inbox', true);
    view.setSort('queued', 'priority');
    const again = createBoardViewState(store, 'tickets.work');
    expect(again.isFolded('done', true)).toBe(false);
    expect(again.isFolded('inbox', false)).toBe(true);
    expect(again.sortOf('queued')).toBe('priority');
    expect(createBoardViewState(store, 'other').sortOf('queued')).toBeUndefined();
    expect(store.getItem(viewStateKey('tickets.work'))).toContain('"priority"');
  });

  it('reads a broken entry as no choice and survives a blocked storage', () => {
    const store = storage();
    store.setItem(viewStateKey('b'), '{not json');
    expect(createBoardViewState(store, 'b').isFolded('x', true)).toBe(true);
    const blocked = createBoardViewState(null, 'b');
    blocked.setFolded('x', false);
    expect(blocked.isFolded('x', true)).toBe(false);
  });
});
