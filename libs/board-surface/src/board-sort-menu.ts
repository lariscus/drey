/**
 * A lane's sort menu: it opens at its button (owner, 2026-12-12: a menu opens where it was triggered), lists the
 * lane's sorts with a tick on the one shown, and closes on a pick, Escape or a click outside.
 */
import type { BoardSort } from '../../../shared/plugin-api/board';
import { el, type BoardSurfaceDeps } from './board-deps';

export interface SortMenuRequest {
  readonly lane: HTMLElement;
  readonly button: HTMLElement;
  readonly laneName: string;
  readonly sorts: readonly Pick<BoardSort, 'id' | 'label'>[];
  readonly shown: string | null;
  pick(sort: string): void;
  closed(): void;
}

/** Opens the menu inside the lane, under its button and ending at the button's right edge; returns its close. */
export function openSortMenu(deps: BoardSurfaceDeps, request: SortMenuRequest): () => void {
  const menu = el('div', 'bs-menu');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', deps.t('board.sort_lane', { lane: request.laneName }));
  const laneBox = request.lane.getBoundingClientRect();
  const buttonBox = request.button.getBoundingClientRect();
  menu.style.top = `${buttonBox.bottom - laneBox.top + 4}px`;
  menu.style.right = `${laneBox.right - buttonBox.right}px`;
  const items: HTMLElement[] = [];
  let close = (): void => undefined;
  for (const sort of request.sorts) {
    const item = el('button', 'bs-menu-item');
    item.type = 'button';
    item.setAttribute('role', 'menuitemradio');
    const on = sort.id === request.shown;
    item.setAttribute('aria-checked', String(on));
    const tick = el('span', 'bs-menu-tick');
    if (on) {
      tick.append(deps.icon('check', 16));
    }
    item.append(tick, el('span', 'bs-menu-label', sort.label));
    item.addEventListener('click', (event) => {
      event.stopPropagation();
      close();
      request.pick(sort.id);
    });
    items.push(item);
  }
  menu.append(...items);
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      request.button.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
    }
  };
  const onOutside = (event: PointerEvent): void => {
    if (!menu.contains(event.target as Node) && event.target !== request.button && !request.button.contains(event.target as Node)) {
      close();
    }
  };
  close = (): void => {
    menu.remove();
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onOutside, true);
    request.closed();
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onOutside, true);
  request.lane.append(menu);
  (items.find((item) => item.getAttribute('aria-checked') === 'true') ?? items[0])?.focus();
  return close;
}
