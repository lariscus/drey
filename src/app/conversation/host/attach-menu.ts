/**
 * The composer's attach menu (`+`). The vault's and the computer's rows are the conversation's own
 * (`ConversationComposer.attachSections`, the Assistant's).
 */
import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { el, icon, isIconName, type IconName } from './dom';
import { showAnchoredPicker, type AnchorPlacement } from './picker-frame';

/** One row of the attach menu: what it is called, its glyph, and what a pick does. */
export interface AttachEntry {
  readonly id: string;
  /** The panel's own glyph, or a name of the host's icon set. */
  readonly icon: IconName | string;
  readonly label: string;
  /** A quiet word after the name, only where the name alone does not say it. */
  readonly detail?: string;
  /** The key that does the same from the composer, dimmed at the row's right (as `Ctrl+U`). */
  readonly shortcut?: string;
  readonly run: () => void;
}

/** A group of rows under one quiet head. */
export interface AttachSection {
  readonly id: string;
  readonly label: string;
  readonly entries: readonly AttachEntry[];
}

let menuSeq = 0;

/**
 * req-875 (owner 2026-12-12): the composer's attach menu, right above the composer (`place.above`; else the button) —
 * its left edge on the attach button's, opening upward. Section heads, then rows of icon, name, optional quiet detail and shortcut. The arrow
 * keys move across all rows, Home and End jump, Enter or Space picks, Escape or Tab closes; focus returns to the
 * button. Returns the function that closes it.
 */
export function openAttachMenu(api: Pick<DreyPluginApi, 'i18n' | 'ui'>, anchor: HTMLElement, sections: readonly AttachSection[], place: Pick<AnchorPlacement, 'above' | 'closed'> = {}): () => void {
  const entries = sections.flatMap((section) => section.entries);
  const prefix = `assistant-attach-${++menuSeq}`;
  let activeIndex = 0;
  const box = el('div', 'assistant-picker assistant-attach-menu');
  const listBox = el('div', 'assistant-picker-list');
  listBox.setAttribute('role', 'menu');
  listBox.setAttribute('aria-label', api.i18n.t('conversation.attach.menu'));
  listBox.tabIndex = 0;
  box.appendChild(listBox);

  let close: () => void = () => undefined;
  const choose = (entry: AttachEntry): void => {
    close();
    entry.run();
  };

  const rowEls: HTMLElement[] = [];
  const paintActive = (): void => {
    rowEls.forEach((rowEl, index) => rowEl.classList.toggle('active', index === activeIndex));
    listBox.setAttribute('aria-activedescendant', `${prefix}-${activeIndex}`);
  };

  sections.forEach((section) => {
    if (section.entries.length === 0) {
      return;
    }
    const group = el('div', 'attach-menu-section');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', section.label);
    const head = el('div', 'attach-menu-head', section.label);
    head.setAttribute('aria-hidden', 'true');
    group.appendChild(head);
    for (const entry of section.entries) {
      const index = rowEls.length;
      const rowEl = el('div', 'assistant-picker-row attach-menu-row');
      rowEl.id = `${prefix}-${index}`;
      rowEl.dataset['entry'] = entry.id;
      rowEl.setAttribute('role', 'menuitem');
      rowEl.append(glyph(api, entry.icon), el('span', 'attach-menu-label', entry.label));
      if (entry.detail !== undefined && entry.detail !== '') {
        rowEl.append(el('span', 'attach-menu-detail', entry.detail));
      }
      if (entry.shortcut !== undefined && entry.shortcut !== '') {
        rowEl.append(el('span', 'attach-menu-shortcut', entry.shortcut));
        rowEl.setAttribute('aria-keyshortcuts', entry.shortcut);
      }
      rowEl.addEventListener('click', () => choose(entry));
      rowEl.addEventListener('mousemove', () => {
        if (activeIndex !== index) {
          activeIndex = index;
          paintActive();
        }
      });
      rowEls.push(rowEl);
      group.appendChild(rowEl);
    }
    listBox.appendChild(group);
  });
  paintActive();

  box.addEventListener('keydown', (event) => {
    const count = entries.length;
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      close();
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count > 0) {
      event.preventDefault();
      activeIndex = (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
      paintActive();
    } else if ((event.key === 'Home' || event.key === 'End') && count > 0) {
      event.preventDefault();
      activeIndex = event.key === 'Home' ? 0 : count - 1;
      paintActive();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const entry = entries[activeIndex];
      if (entry !== undefined) {
        choose(entry);
      }
    }
  });

  close = showAnchoredPicker(box, anchor, () => window.setTimeout(() => listBox.focus(), 0), {
    ...place,
    edge: 'start',
    holdOverlay: (element) => api.ui.holdOverlay(element),
  });
  return close;
}

/** The row's glyph: the panel's own, else the host's set. */
function glyph(api: Pick<DreyPluginApi, 'ui'>, name: string): Element {
  if (isIconName(name)) {
    return icon(name);
  }
  return api.ui.icon(name) ?? el('span', 'attach-menu-glyph');
}
