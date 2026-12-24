/**
 * The pick of *Review* (req-698, D11): the review profiles the base's registry offers (SDK 1.127 — the
 * Assistant's own four and whatever another plugin adds), one check row each, and one *Review* button that
 * starts the picked ones. Nothing is picked when it opens; the last pick is not remembered.
 */
import type { DreyPluginApi, ReviewProfile } from '../../../shared/plugin-api/renderer';
import { el } from './dom.js';
import { pickerFrame, showPicker } from './picker-frame.js';

/** Which profiles go: the picked ids in the order the list shows them. */
export function pickedProfiles(profiles: readonly ReviewProfile[], picked: ReadonlySet<string>): readonly ReviewProfile[] {
  return profiles.filter((profile) => picked.has(profile.id));
}

export function openReviewPicker(
  api: Pick<DreyPluginApi, 'i18n' | 'ui'>,
  profiles: readonly ReviewProfile[],
  onStart: (picked: readonly ReviewProfile[]) => void,
): () => void {
  const picked = new Set<string>();
  const { box, bodyArea } = pickerFrame(api.i18n.t('assistant.review.pick'));
  box.classList.add('assistant-review-pick');
  const listBox = el('div', 'assistant-picker-list');
  const start = el('button', 'btn primary assistant-review-start', api.i18n.t('assistant.review'));
  start.type = 'button';
  const foot = el('div', 'assistant-review-foot');
  foot.append(start);
  bodyArea.append(listBox, foot);

  const sync = (): void => {
    start.disabled = picked.size === 0;
  };

  for (const profile of profiles) {
    const row = el('button', 'assistant-picker-row assistant-review-row');
    row.type = 'button';
    row.setAttribute('role', 'checkbox');
    row.setAttribute('aria-checked', 'false');
    row.title = profile.label;
    const check = el('span', 'row-check');
    row.append(check, el('span', 'row-title', profile.label));
    row.addEventListener('click', () => {
      const on = !picked.has(profile.id);
      if (on) {
        picked.add(profile.id);
      } else {
        picked.delete(profile.id);
      }
      row.setAttribute('aria-checked', String(on));
      check.textContent = '';
      if (on) {
        check.appendChild(api.ui.icon('check'));
      }
      sync();
    });
    listBox.appendChild(row);
  }
  if (profiles.length === 0) {
    listBox.appendChild(el('div', 'assistant-picker-empty', api.i18n.t('assistant.review.none')));
  }
  sync();

  let close: () => void = () => undefined;
  start.addEventListener('click', () => {
    const chosen = pickedProfiles(profiles, picked);
    if (chosen.length === 0) {
      return;
    }
    close();
    onStart(chosen);
  });
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });
  close = showPicker(api, box, () => {
    const first = listBox.querySelector('button');
    if (first instanceof HTMLElement) {
      first.focus();
    }
  });
  return close;
}
