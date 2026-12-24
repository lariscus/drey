// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';

/** One row of a terminal menu, or a separator line. */
export type TerminalMenuEntry =
  | {
      readonly kind: 'item';
      readonly label: string;
      readonly icon?: string;
      /** Quiet text at the right: a shortcut or a profile's source. */
      readonly tag?: string;
      readonly disabled?: boolean;
      run(): void;
    }
  | { readonly kind: 'separator' };

/** Where the menu opens, in viewport pixels: its top-left corner. */
export interface MenuPoint {
  readonly left: number;
  readonly top: number;
}

/**
 * The Terminal panel's popup menu (req-601b): the profile picker under the
 * header's chevron (board *Picker*) and the right-click menu of a pane. One menu at a time; Escape, a press outside or a pick
 * closes it, arrow keys move between the rows. Returns the close function.
 */
export function openTerminalMenu(
  api: DreyPluginApi,
  at: MenuPoint,
  label: string,
  entries: readonly TerminalMenuEntry[],
  options: { readonly restoreFocus?: HTMLElement | null; readonly width?: number; readonly onClose?: () => void } = {},
): () => void {
  document.querySelector('.term-menu')?.remove();
  const menu = document.createElement('div');
  menu.className = 'term-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', label);
  if (options.width !== undefined) {
    menu.style.width = `${options.width}px`;
  }
  const rows: HTMLButtonElement[] = [];
  for (const entry of entries) {
    if (entry.kind === 'separator') {
      const line = document.createElement('div');
      line.className = 'term-menu-sep';
      line.setAttribute('role', 'separator');
      menu.append(line);
      continue;
    }
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'term-menu-item';
    row.setAttribute('role', 'menuitem');
    row.disabled = entry.disabled === true;
    if (entry.icon !== undefined) {
      row.append(api.ui.icon(entry.icon));
    }
    const name = document.createElement('span');
    name.className = 'term-menu-name';
    name.textContent = entry.label;
    row.append(name);
    if (entry.tag !== undefined) {
      const tag = document.createElement('span');
      tag.className = 'term-menu-tag';
      tag.textContent = entry.tag;
      row.append(tag);
    }
    row.addEventListener('click', () => {
      close();
      entry.run();
    });
    row.addEventListener('pointerenter', () => row.focus());
    if (!row.disabled) {
      rows.push(row);
    }
    menu.append(row);
  }

  document.body.append(menu);
  api.ui.holdOverlay(menu);
  const left = Math.min(at.left, window.innerWidth - menu.offsetWidth - 8);
  const top = at.top + menu.offsetHeight > window.innerHeight - 8 ? Math.max(8, at.top - menu.offsetHeight) : at.top;
  menu.style.left = `${Math.max(8, Math.round(left))}px`;
  menu.style.top = `${Math.round(top)}px`;
  rows[0]?.focus();

  const onKey = (event: KeyboardEvent): void => {
    const index = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      options.restoreFocus?.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      rows[(index + step + rows.length) % rows.length]?.focus();
    }
  };
  const onPointer = (event: PointerEvent): void => {
    const target = event.target as Node;
    // A press on the control that opened the menu is its own toggle (the click closes it).
    if (!menu.contains(target) && options.restoreFocus?.contains(target) !== true) {
      close();
    }
  };
  let closed = false;
  function close(): void {
    if (closed) {
      return;
    }
    closed = true;
    menu.remove();
    options.onClose?.();
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onPointer, true);
  }
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onPointer, true);
  return close;
}
