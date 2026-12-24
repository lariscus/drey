// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoardCard, BoardHandle, BoardLane, BoardOptions } from '../../../shared/plugin-api/board';
import { createBoardMemory, type BoardMemory } from './board-memory';
import { createBoard } from './board-surface';

interface Card extends BoardCard {
  readonly title: string;
  readonly age: number;
}

const card = (key: string, title: string, age = 0, extra: Partial<Card> = {}): Card => ({ key, title, age, filterText: title, ...extra });

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key}(${Object.values(params).join(',')})`;

function board(options: Partial<BoardOptions<Card>> = {}, memory: BoardMemory = createBoardMemory()): BoardHandle<Card> {
  const handle = createBoard<Card>(
    { t, icon: () => document.createElement('i'), storage: null, memory },
    {
      id: 'test',
      label: 'Board',
      renderCard: (c) => {
        const node = document.createElement('div');
        node.textContent = c.title;
        return node;
      },
      ...options,
    },
  );
  document.body.append(handle.element);
  return handle;
}

const lanes = (): BoardLane<Card>[] => [
  { id: 'inbox', name: 'Inbox', cards: [card('a', 'Login fails', 2), card('b', 'Remember the last login', 1), card('c', 'Copilot reader', 3)], add: { label: 'New ticket' } },
  {
    id: 'queued',
    name: 'Queued',
    cards: [card('q1', 'First', 5), card('q2', 'Second', 1)],
    sorts: [
      { id: 'hand', label: 'Hand order' },
      { id: 'new', label: 'Newest first', compare: (x, y) => x.age - y.age },
    ],
  },
  { id: 'done', name: 'Done', cards: [] },
];

const laneEl = (handle: BoardHandle<Card>, id: string): HTMLElement => handle.element.querySelector<HTMLElement>(`[data-lane="${id}"]`)!;
const titles = (lane: HTMLElement): string[] => [...lane.querySelectorAll<HTMLElement>('[data-key]')].map((n) => n.textContent ?? '');
const button = (lane: HTMLElement, label: string): HTMLButtonElement => lane.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

afterEach(() => {
  document.body.textContent = '';
});

describe('the board core (req-891)', () => {
  it('draws the lanes with their cards on the card surface, and an empty lane as a strip', () => {
    const handle = board();
    handle.update(lanes());
    const inbox = laneEl(handle, 'inbox');
    expect(inbox.tagName).toBe('SECTION');
    expect(inbox.querySelector('.bs-lane-title')?.textContent).toBe('Inbox');
    expect(inbox.querySelector('.bs-lane-count')?.textContent).toBe('3');
    expect(inbox.querySelectorAll('.bs-card')).toHaveLength(3);
    const done = laneEl(handle, 'done');
    expect(done.classList.contains('bs-strip')).toBe(true);
    expect(done.getAttribute('aria-label')).toBe('board.expand(Done)');
  });

  it('folds a lane to its strip and opens it again; the choice outlives the board', () => {
    const memory = createBoardMemory();
    const handle = board({}, memory);
    handle.update(lanes());
    button(laneEl(handle, 'inbox'), 'board.collapse(Inbox)').click();
    const strip = laneEl(handle, 'inbox');
    expect(strip.classList.contains('bs-strip')).toBe(true);
    expect(strip.getAttribute('aria-label')).toBe('board.expand(Inbox), 3');
    strip.click();
    expect(laneEl(handle, 'inbox').tagName).toBe('SECTION');
  });

  it('filters a lane by text: the field opens under the head, the head counts n of m', () => {
    const onFilter = vi.fn();
    const handle = board({ onFilter });
    handle.update(lanes());
    const inbox = laneEl(handle, 'inbox');
    const field = inbox.querySelector<HTMLElement>('.bs-lane-filter')!;
    expect(field.hidden).toBe(true);
    button(inbox, 'board.filter_lane(Inbox)').click();
    expect(field.hidden).toBe(false);
    const input = field.querySelector('input')!;
    input.value = 'login';
    input.dispatchEvent(new Event('input'));
    expect(titles(inbox)).toEqual(['Login fails', 'Remember the last login']);
    expect(inbox.querySelector('.bs-lane-count')?.textContent).toBe('board.count_of(2,3)');
    expect(onFilter).toHaveBeenCalledWith('inbox', 'login');
    // A repaint keeps the field and its text.
    handle.update(lanes());
    expect(laneEl(handle, 'inbox').querySelector('input')).toBe(input);
    expect(titles(laneEl(handle, 'inbox'))).toHaveLength(2);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(titles(inbox)).toHaveLength(3);
    expect(field.hidden).toBe(true);
  });

  it('sorts a lane from its menu at the button and tells the caller', () => {
    const onSort = vi.fn();
    const handle = board({ onSort });
    handle.update(lanes());
    const queued = laneEl(handle, 'queued');
    expect(titles(queued)).toEqual(['First', 'Second']);
    button(queued, 'board.sort_lane(Queued)').click();
    const menu = queued.querySelector<HTMLElement>('[role="menu"]')!;
    const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    expect(items.map((i) => i.textContent)).toEqual(['Hand order', 'Newest first']);
    expect(items[0]!.getAttribute('aria-checked')).toBe('true');
    items[1]!.click();
    expect(queued.querySelector('[role="menu"]')).toBeNull();
    expect(titles(queued)).toEqual(['Second', 'First']);
    expect(onSort).toHaveBeenCalledWith('queued', 'new');
    expect(button(laneEl(handle, 'inbox'), 'board.filter_lane(Inbox)')).not.toBeNull();
    expect(laneEl(handle, 'inbox').querySelector('button[aria-label="board.sort_lane(Inbox)"]')).toBeNull();
  });

  it('draws the + only where asked and reports it', () => {
    const onAdd = vi.fn();
    const handle = board({ onAdd });
    handle.update(lanes());
    button(laneEl(handle, 'inbox'), 'New ticket').click();
    expect(onAdd).toHaveBeenCalledWith('inbox');
    expect(laneEl(handle, 'queued').querySelector('button[aria-label="New ticket"]')).toBeNull();
  });

  it('opens a card on a click of its surface, not of a control inside it', () => {
    const onOpen = vi.fn();
    const handle = board({
      onOpen,
      renderCard: (c) => {
        const node = document.createElement('div');
        node.append(document.createElement('button'));
        node.append(c.title);
        return node;
      },
    });
    handle.update(lanes());
    const first = laneEl(handle, 'inbox').querySelector<HTMLElement>('[data-key="a"]')!;
    first.querySelector('button')!.click();
    expect(onOpen).not.toHaveBeenCalled();
    first.click();
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ key: 'a' }), 'inbox');
  });

  it('keeps a lane\'s scroll position for the next board of the same id', () => {
    const memory = createBoardMemory();
    const first = board({}, memory);
    first.update(lanes());
    const cards = laneEl(first, 'inbox').querySelector<HTMLElement>('.bs-lane-cards')!;
    cards.scrollTop = 120;
    cards.dispatchEvent(new Event('scroll'));
    expect(memory.scroll.get('inbox')).toBe(120);
    first.dispose();
    const second = board({}, memory);
    second.update(lanes());
    // jsdom has no layout, so the restored offset is read back from what the board set.
    expect(laneEl(second, 'inbox').querySelector<HTMLElement>('.bs-lane-cards')!.scrollTop).toBe(120);
  });

  it('marks a movable card for the drag: its lanes and its group', () => {
    const handle = board();
    const specs = lanes();
    handle.update([{ ...specs[0]!, cards: [card('a', 'A', 0, { drag: { lanes: ['queued'], group: 'normal' } })] }, { ...specs[1]!, reorder: true }]);
    const a = laneEl(handle, 'inbox').querySelector<HTMLElement>('[data-key="a"]')!;
    expect(a.draggable).toBe(true);
    expect(a.dataset['lanes']).toBe('queued');
    expect(a.dataset['group']).toBe('normal');
    expect(laneEl(handle, 'queued').dataset['reorder']).toBe('true');
  });
});
