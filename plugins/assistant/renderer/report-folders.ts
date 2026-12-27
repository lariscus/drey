/** The folder list of a report's card: a filter over the folders a note may go to, opened at the field. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { el } from './dom.js';
import { showAnchoredPicker } from './picker-frame.js';
import type { FolderChoice } from './report-model.js';
import { foldText } from '../../../shared/section-search/fold.js';

export interface FolderList {
  readonly folders: readonly FolderChoice[];
  readonly chosen: FolderChoice | null;
  readonly label: (folder: FolderChoice) => string;
  readonly pick: (folder: FolderChoice) => void;
}

export function openFolderList(api: Pick<DreyPluginApi, 'i18n' | 'ui'>, anchor: HTMLElement, list: FolderList): void {
  const box = el('div', 'assistant-picker report-folders');
  const head = el('div', 'report-folders-filter');
  const filter = el('input') as HTMLInputElement;
  filter.type = 'text';
  filter.setAttribute('aria-label', api.i18n.t('assistant.report.filter'));
  head.append(api.ui.icon('search'), filter);
  const rows = el('div', 'assistant-picker-list');
  rows.setAttribute('role', 'listbox');
  rows.setAttribute('aria-label', api.i18n.t('assistant.report.folder'));
  box.append(head, rows);
  let close = (): void => undefined;
  let active = Math.max(0, list.folders.findIndex((one) => one === list.chosen));

  const shown = (): readonly FolderChoice[] => {
    const words = foldText(filter.value.trim());
    return list.folders.filter((one) => foldText(list.label(one)).includes(words));
  };
  const take = (folder: FolderChoice | undefined): void => {
    if (folder !== undefined) {
      close();
      list.pick(folder);
    }
  };
  const draw = (): void => {
    const folders = shown();
    active = Math.min(active, Math.max(0, folders.length - 1));
    rows.replaceChildren(...folders.map((folder, at) => rowOf(api, folder, { label: list.label(folder), active: at === active, take: () => take(folder) })));
    if (folders.length === 0) {
      rows.append(el('div', 'assistant-picker-empty', api.i18n.t('assistant.report.no_folder')));
    }
    rows.children[active]?.scrollIntoView?.({ block: 'nearest' });
  };
  filter.addEventListener('input', () => {
    active = 0;
    draw();
  });
  box.addEventListener('keydown', (event) => {
    const count = shown().length;
    if (event.key === 'Escape') {
      close();
    } else if (event.key === 'Enter') {
      take(shown()[active]);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count > 0) {
      active = (active + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
      draw();
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  });
  close = showAnchoredPicker(box, anchor, () => window.setTimeout(() => filter.focus(), 0), { edge: 'start', holdOverlay: (element) => api.ui.holdOverlay(element) });
  placeBelow(box, anchor);
  draw();
}

/** What the list needs under the field to be of use there. */
const ROOM_BELOW = 240;

/** As wide as the field, and under it where there is room; else it opens above, as the anchored pickers do. */
function placeBelow(box: HTMLElement, anchor: HTMLElement): void {
  const { width, bottom } = anchor.getBoundingClientRect();
  box.style.width = `${Math.round(width)}px`;
  const room = window.innerHeight - bottom;
  if (room >= ROOM_BELOW) {
    box.style.top = `calc(${bottom}px + var(--space-1))`;
    box.style.bottom = 'auto';
    box.style.maxHeight = `calc(${room}px - var(--space-3))`;
  }
}

function rowOf(api: Pick<DreyPluginApi, 'i18n' | 'ui'>, folder: FolderChoice, row: { readonly label: string; readonly active: boolean; readonly take: () => void }): HTMLElement {
  const node = el('div', `assistant-picker-row${row.active ? ' active' : ''}`);
  node.setAttribute('role', 'option');
  node.setAttribute('aria-selected', String(row.active));
  node.title = row.label;
  node.append(api.ui.icon('folder'), el('span', 'row-title', row.label));
  const marks = [...(folder.fresh ? [api.i18n.t('assistant.report.new_folder')] : []), ...(folder.suggested ? [api.i18n.t('assistant.report.suggested')] : [])];
  if (marks.length > 0) {
    node.append(el('span', 'assistant-picker-detail', marks.join(' · ')));
  }
  node.addEventListener('click', row.take);
  return node;
}
