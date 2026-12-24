/**
 * Dragging on a board: a card to another lane that takes it (the lane lights while the pointer is over it), and —
 * in a lane that allows it while it shows the caller's own order — a card among the cards of its own group (the other
 * cards dim, a mark shows where it lands). A card is an element with `data-key`; `data-lanes` lists the lanes it may
 * be dropped on and `data-group` its group; a lane is an element with `data-lane`, `data-reorder="true"` where it
 * reorders by hand.
 */
import type { BoardDrop } from '../../../shared/plugin-api/board';
import { reorderKeys } from './board-cards';

const DRAGGING = 'bs-dragging';
const DIM = 'bs-dim';
const LANE_TARGET = 'bs-lane-drop';
const MARKS: readonly string[] = ['bs-drop-before', 'bs-drop-after'];

interface Dragged {
  readonly card: HTMLElement;
  readonly key: string;
  readonly from: string;
  readonly group: string | null;
  readonly lanes: readonly string[];
}

const laneOf = (node: EventTarget | null): HTMLElement | null =>
  node instanceof Element ? node.closest<HTMLElement>('[data-lane]') : null;

function siblingsOf(lane: HTMLElement, dragged: Dragged): HTMLElement[] {
  return [...lane.querySelectorAll<HTMLElement>('[data-key]')].filter((card) => card.dataset['group'] === dragged.group && card.dataset['key'] !== dragged.key);
}

/** The card the mark stands at, and whether before or after it. */
function markAt(lane: HTMLElement, dragged: Dragged, y: number): { readonly card: HTMLElement; readonly after: boolean } | null {
  const siblings = siblingsOf(lane, dragged);
  for (const card of siblings) {
    const box = card.getBoundingClientRect();
    if (y < box.top + box.height / 2) {
      return { card, after: false };
    }
  }
  const last = siblings[siblings.length - 1];
  return last === undefined ? null : { card: last, after: true };
}

const reorders = (lane: HTMLElement, dragged: Dragged): boolean =>
  lane.dataset['lane'] === dragged.from && lane.dataset['reorder'] === 'true' && dragged.group !== null;

const accepts = (lane: HTMLElement, dragged: Dragged): boolean => dragged.lanes.includes(lane.dataset['lane'] ?? '');

function clear(root: HTMLElement): void {
  root.classList.remove(DRAGGING);
  for (const node of root.querySelectorAll(`.${DIM}, .${LANE_TARGET}, .${MARKS.join(', .')}`)) {
    node.classList.remove(DIM, LANE_TARGET, ...MARKS);
  }
}

function startOf(event: DragEvent): Dragged | null {
  const card = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-key]') : null;
  const lane = laneOf(card);
  if (card === null || lane === null || card.draggable !== true) {
    return null;
  }
  return {
    card,
    key: card.dataset['key'] ?? '',
    from: lane.dataset['lane'] ?? '',
    group: card.dataset['group'] ?? null,
    lanes: (card.dataset['lanes'] ?? '').split(' ').filter((id) => id !== ''),
  };
}

/** The drop a release over `lane` makes, or null when it moves nothing. */
function dropOf(lane: HTMLElement, dragged: Dragged, y: number): BoardDrop | null {
  const to = lane.dataset['lane'] ?? '';
  if (accepts(lane, dragged)) {
    return { key: dragged.key, from: dragged.from, to };
  }
  if (!reorders(lane, dragged)) {
    return null;
  }
  const keys = [...lane.querySelectorAll<HTMLElement>('[data-key]')].filter((card) => card.dataset['group'] === dragged.group).map((card) => card.dataset['key'] ?? '');
  const mark = markAt(lane, dragged, y);
  let before: string | null = null;
  if (mark !== null) {
    const at = keys.indexOf(mark.card.dataset['key'] ?? '');
    before = mark.after ? (keys[at + 1] ?? null) : (keys[at] ?? null);
  }
  const order = reorderKeys(keys, dragged.key, before);
  return order.join('\n') === keys.join('\n') ? null : { key: dragged.key, from: dragged.from, to, order };
}

/** Listens for drags on the board's root; `onDrop` gets each drop that moves a card. Returns the stop. */
export function enableBoardDrag(root: HTMLElement, onDrop: (drop: BoardDrop) => void): () => void {
  let dragged: Dragged | null = null;
  const onStart = (event: DragEvent): void => {
    dragged = startOf(event);
    if (dragged === null) {
      return;
    }
    const transfer = event.dataTransfer ?? null;
    if (transfer !== null) {
      transfer.setData('text/plain', dragged.key);
      transfer.effectAllowed = 'move';
    }
    root.classList.add(DRAGGING);
    const own = laneOf(dragged.card);
    if (own !== null && reorders(own, dragged)) {
      for (const card of own.querySelectorAll<HTMLElement>('[data-key]')) {
        card.classList.toggle(DIM, card.dataset['group'] !== dragged.group);
      }
    }
  };
  const onOver = (event: DragEvent): void => {
    const lane = laneOf(event.target);
    if (dragged === null || lane === null) {
      return;
    }
    for (const node of root.querySelectorAll(`.${LANE_TARGET}, .${MARKS.join(', .')}`)) {
      node.classList.remove(LANE_TARGET, ...MARKS);
    }
    if (accepts(lane, dragged)) {
      event.preventDefault();
      lane.classList.add(LANE_TARGET);
    } else if (reorders(lane, dragged)) {
      event.preventDefault();
      const mark = markAt(lane, dragged, event.clientY);
      mark?.card.classList.add(mark.after ? 'bs-drop-after' : 'bs-drop-before');
    }
  };
  const onRelease = (event: DragEvent): void => {
    const lane = laneOf(event.target);
    const drop = dragged !== null && lane !== null ? dropOf(lane, dragged, event.clientY) : null;
    dragged = null;
    clear(root);
    if (drop !== null) {
      event.preventDefault();
      onDrop(drop);
    }
  };
  const onEnd = (): void => {
    dragged = null;
    clear(root);
  };
  root.addEventListener('dragstart', onStart);
  root.addEventListener('dragover', onOver);
  root.addEventListener('drop', onRelease);
  root.addEventListener('dragend', onEnd);
  return () => {
    root.removeEventListener('dragstart', onStart);
    root.removeEventListener('dragover', onOver);
    root.removeEventListener('drop', onRelease);
    root.removeEventListener('dragend', onEnd);
  };
}
