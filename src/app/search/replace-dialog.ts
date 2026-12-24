// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { NoteOp } from '../../../shared/note-changes/file-changes';
import { button, el } from './dom';

export interface ReplaceConfirmation {
  readonly ops: readonly NoteOp[];
  /** What is shown as a match but will not be replaced. */
  readonly left: string | null;
  /** The name of a note's folder where it is not the one in front, else null. */
  otherFolder(vaultId: string): string | null;
  /** Makes the change; the dialog closes when it is done, and by nothing else until then. */
  apply(): Promise<void>;
}

/** The one question before Replace writes into notes: every note with its changed lines. */
export function confirmReplace(api: DreyPluginApi, asked: ReplaceConfirmation): void {
  const t = api.i18n.t;
  const places = asked.ops.reduce((sum, op) => sum + op.occurrences, 0);
  let applying = false;
  const mount = (box: HTMLElement): void => {
    box.classList.add('tag-search-modal');
    box.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (!applying) {
          close();
        }
      }
    });
    box.append(
      el('h3', 'tag-search-modal-title', t('search.confirm.title', { places, notes: asked.ops.length })),
      el('p', 'tag-search-modal-hint', t('search.confirm.hint')),
      ...(asked.left === null ? [] : [el('p', 'tag-search-modal-hint', asked.left)]),
      ...asked.ops.map((op) => noteDetails(op, asked.otherFolder(op.vaultId), t)),
    );
    const apply = button('primary', t('search.replace_all'), () => {
      applying = true;
      apply.disabled = true;
      cancel.disabled = true;
      void asked.apply().finally(() => close());
    });
    const cancel = button('ghost', t('search.confirm.cancel'), () => close());
    const actions = el('div', 'tag-search-modal-actions');
    actions.append(cancel, apply);
    box.appendChild(actions);
  };
  const close = api.ui.showModal(mount, {
    // Asked at each press beside the box.
    get keepOpen() {
      return applying;
    },
  });
}

function noteDetails(op: NoteOp, folder: string | null, t: DreyPluginApi['i18n']['t']): HTMLElement {
  const details = el('details', 'tag-search-modal-file');
  const head = el('summary', 'tag-search-modal-file-head');
  head.append(
    el('span', 'tag-search-modal-path', op.path),
    ...(folder === null ? [] : [el('span', 'tag-search-modal-vault', folder)]),
    el('span', 'tag-search-modal-count', `${op.occurrences} ×`),
  );
  const changed = op.diff.filter((row) => row.type !== 'context');
  const diff = el('div', 'tag-search-modal-diff');
  diff.append(
    ...(changed.length === 0
      ? [el('span', 'tag-search-modal-empty', t('search.confirm.same'))]
      : changed.map((row) => (row.type === 'add' ? el('span', 'tag-search-diff-add', `+ ${row.text}`) : el('span', 'tag-search-diff-del', `− ${row.text}`)))),
  );
  details.append(head, diff);
  return details;
}
