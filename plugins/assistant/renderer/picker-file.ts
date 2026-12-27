import type { MessageKey } from '../../../shared/i18n';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { baseName, dirName, el } from './dom.js';
import { pickerFrame, showAnchoredPicker } from './picker-frame.js';
import type { MessageParts } from './message-parts.js';
import type { VaultFileCache } from './vault-files.js';
import { foldText } from '../../../shared/section-search/fold.js';

/** One selectable row: a vault file/image, or an unsaved scratch tab. */
interface PickRow {
  id: string;
  scratch: boolean;
  label: string;
  detail: string;
  title: string;
}

/** Which of the vault's lists the attach menu opened (req-875). */
export type VaultPickKind = 'files' | 'images';

/** The vault's two lists, kept for the plugin's life. */
export interface VaultLists {
  readonly files: VaultFileCache;
  readonly images: VaultFileCache;
}

/**
 * The attach menu's vault list (req-875): the vault's Markdown files and unsaved scratch tabs, or its images,
 * with a filter — right above the attach button that opened the menu, never in the middle of the window.
 * A pick lands as a context chip.
 */
export function openFilePicker(
  api: DreyPluginApi,
  parts: MessageParts,
  lists: VaultLists,
  open: { readonly anchor: HTMLElement; readonly kind: VaultPickKind; readonly above?: HTMLElement; readonly closed?: () => void },
): void {
  const t = (key: MessageKey, params?: Record<string, string>): string => api.i18n.t(key, params);
  const { kind } = open;
  let close: () => void = () => undefined;
  let filter = '';
  let activeIndex = 0;
  let paths: readonly string[] = [];
  const notePath = parts.notePath();

  const { box, bodyArea } = pickerFrame(t(kind === 'files' ? 'assistant.attach.vault_files' : 'assistant.attach.vault_images'));
  box.classList.add('assistant-attach-list');

  const filterInput = el('input', 'assistant-picker-input') as HTMLInputElement;
  filterInput.type = 'text';
  filterInput.setAttribute('aria-label', t('assistant.attach.filter'));
  const listBox = el('div', 'assistant-picker-list');
  bodyArea.append(filterInput, listBox);

  /**
   * Unsaved scratch tabs (e.g. the search summary) — re-collected on
   * every render, so a tab opened while the picker sits open shows up.
   * The focused tab is hidden while its note chip carries it (same rule
   * as the open note among the vault files).
   */
  const scratchRows = (): PickRow[] =>
    api.documents
      .list()
      .filter(
        (doc) =>
          doc.kind === 'text' &&
          doc.saved === '' &&
          doc.dirty &&
          !(doc.path === notePath && parts.noteIncluded()),
      )
      .map((doc) => ({
        id: doc.path,
        scratch: true,
        label: baseName(doc.path),
        detail: t('assistant.attach.unsaved_tab'),
        title: t('assistant.attach.unsaved_tab_title', { path: doc.path }),
      }));

  const rows = (): readonly PickRow[] => {
    const query = foldText(filter.trim());
    const matches = (label: string, hay: string): boolean =>
      query === '' || label.startsWith(query) || hay.includes(query);
    const vaultRows = paths
      .filter((path) => {
        if (kind === 'files' && path === notePath && parts.noteIncluded()) {
          return false; // already attached as the note chip
        }
        return matches(foldText(baseName(path)), foldText(path));
      })
      .map((path) => ({
        id: path,
        scratch: false,
        label: baseName(path),
        detail: dirName(path),
        title: path,
      }));
    return kind === 'files' ? [...scratchRows(), ...vaultRows] : vaultRows;
  };

  const choose = (row: PickRow): void => {
    const result = row.scratch
      ? parts.addScratch(row.id)
      : kind === 'images'
        ? parts.addImage(row.id)
        : parts.addFile(row.id);
    if (result.ok) {
      close();
    }
  };

  const emptyText = (): string => {
    if (kind === 'files') {
      return t(paths.length === 0 && scratchRows().length === 0 ? 'assistant.attach.no_files' : 'assistant.attach.no_matching_file');
    }
    return t(paths.length === 0 ? 'assistant.attach.no_images' : 'assistant.attach.no_matching_image');
  };

  function renderList(): void {
    listBox.textContent = '';
    const visibleRows = rows();
    if (activeIndex >= visibleRows.length) {
      activeIndex = Math.max(0, visibleRows.length - 1);
    }
    visibleRows.forEach((row, index) => {
      const rowEl = el(
        'div',
        'assistant-picker-row' + (index === activeIndex ? ' active' : ''),
        row.label,
      );
      if (row.id === notePath && !row.scratch && !parts.noteIncluded()) {
        rowEl.classList.add('this-note');
      }
      if (row.scratch) {
        rowEl.classList.add('scratch');
      }
      if (row.detail !== '') {
        rowEl.appendChild(el('span', 'assistant-picker-detail', row.detail));
      }
      rowEl.title = row.title;
      rowEl.addEventListener('click', () => choose(row));
      rowEl.addEventListener('mousemove', () => {
        if (activeIndex !== index) {
          activeIndex = index;
          renderList();
        }
      });
      listBox.appendChild(rowEl);
    });
    if (visibleRows.length === 0) {
      listBox.appendChild(el('div', 'assistant-picker-empty', emptyText()));
    }
  }

  filterInput.addEventListener('input', () => {
    filter = filterInput.value;
    activeIndex = 0;
    renderList();
  });
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const len = rows().length;
      if (len > 0) {
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        activeIndex = (activeIndex + delta + len) % len;
        renderList();
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const row = rows()[activeIndex];
      if (row !== undefined) {
        choose(row);
      }
    }
  });

  close = showAnchoredPicker(box, open.anchor, () => window.setTimeout(() => filterInput.focus(), 0), { edge: 'start', above: open.above, closed: open.closed, holdOverlay: (element) => api.ui.holdOverlay(element) });

  void (kind === 'files' ? lists.files : lists.images).ensureLoaded().then((loaded) => {
    paths = loaded;
    renderList();
  });
}
