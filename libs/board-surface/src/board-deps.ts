/** What the host hands the board core: the catalog, the icon set, the view-state storage and the board's memory. */
import type { BoardMemory } from './board-memory';

/** The catalog keys the core reads (`shared/i18n/catalog/en.json`). */
export type BoardTextKey =
  | 'board.filter'
  | 'board.filter_lane'
  | 'board.filter_field'
  | 'board.filter_none'
  | 'board.sort'
  | 'board.sort_lane'
  | 'board.collapse_short'
  | 'board.collapse'
  | 'board.expand'
  | 'board.count_of';

export interface BoardSurfaceDeps {
  t(key: BoardTextKey, params?: Record<string, string | number>): string;
  icon(name: string, size?: number): Element;
  /** Where the folds and sorts are kept (the window's localStorage); null = this board's life only. */
  readonly storage: Storage | null;
  /** The memory of this board id: scroll, filters, open fields. */
  readonly memory: BoardMemory;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

/** An icon-only button of a lane's head (`.icon-btn`): its title and accessible name, its icon. */
export function iconButton(deps: BoardSurfaceDeps, icon: string, title: string, label: string): HTMLButtonElement {
  const button = el('button', 'icon-btn bs-head-btn');
  button.type = 'button';
  button.title = title;
  button.setAttribute('aria-label', label);
  button.append(deps.icon(icon, 16));
  return button;
}
