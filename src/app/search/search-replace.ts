/**
 * Replace (milestone 33). In file scope the open buffer is patched -- an
 * unsaved, undoable edit. In vault / all scope the patch is previewed per
 * file and made only after ONE bundled confirmation: in the tab where one holds
 * unsaved text, by the backend in every other file.
 */
import type { DreyPluginApi, OpenDocumentInfo, SectionHit } from '../../../shared/plugin-api/renderer';
import { patchContent, replaceInNote } from '../../../shared/section-search/search';
import { button, el } from './dom';
import { applyConfirmed, notesOf, previewInTabs, skippedNotice } from '../../../shared/note-changes/open-tab-changes';
import type { ApplyResult, NoteOp, NotePatch, NoteRef } from '../../../shared/note-changes/file-changes';
import type { SearchSession } from './search-session';

interface ReplacePreview {
  ok: boolean;
  ops?: NoteOp[];
  unreplaced?: NoteRef[];
  error?: string;
}

export interface SearchReplace {
  /** The replace row's button: every match of the current scope. */
  replaceAll(): void;
  /** A hit's own button: the matches in that hit's file. */
  replaceInFile(hit: SectionHit): void;
}

/** What to say about shown matches in which nothing is replaced, or null when there are none. */
function unreplacedNotice(api: DreyPluginApi, notes: readonly NoteRef[]): string | null {
  const names = [...new Set(notes.map((note) => note.path))].join(', ');
  return notes.length === 0 ? null : api.i18n.t('search.change.unreplaceable', { notes: names });
}

export function createSearchReplace(api: DreyPluginApi, session: SearchSession): SearchReplace {
  const { prefs, state } = session;

  const applyInFileScope = (): void => {
    const doc = session.activeTextDoc();
    if (doc === null) {
      return;
    }
    // The buffer is the working copy: this stays an unsaved, undoable edit.
    const { patch, unreplaced } = replaceInNote(doc.path, doc.buffer, session.currentQuery(), state.replacement);
    if (patch !== null && patch.after !== patch.before) {
      api.documents.setBuffer(doc.path, patch.after, { vaultId: doc.vaultId });
    }
    const left = unreplaced > 0 ? [{ vaultId: doc.vaultId ?? '', path: doc.path }] : [];
    void session.run().then(() => tell(unreplacedNotice(api, left)));
  };

  /** A run starts without a notice, so it is set after one. */
  const tell = (notice: string | null): void => {
    state.notice = notice;
    session.notify();
  };

  const showConfirmation = (
    ops: readonly NoteOp[],
    left: string | null,
    applyChange: () => Promise<ApplyResult>,
  ): void => {
    const totalOccurrences = ops.reduce((n, op) => n + op.occurrences, 0);
    // `showModal` returns the programmatic close — the Cancel/Apply
    // closures below close over it.
    let close = (): void => {};
    close = api.ui.showModal((box) => {
      box.classList.add('tag-search-modal');
      box.appendChild(
        el(
          'h3',
          'tag-search-modal-title',
          `Replace ${totalOccurrences} occurrence${totalOccurrences === 1 ? '' : 's'} in ${ops.length} file${ops.length === 1 ? '' : 's'}?`,
        ),
      );
      box.appendChild(
        el(
          'p',
          'tag-search-modal-hint',
          'Only text inside the matching sections changes. Each file is re-checked right before it is written.',
        ),
      );
      if (left !== null) {
        box.appendChild(el('p', 'tag-search-modal-hint', left));
      }
      for (const op of ops) {
        const details = el('details', 'tag-search-modal-file');
        const summary = el('summary', 'tag-search-modal-file-head');
        const foreign = op.vaultId !== session.activeVaultId();
        summary.appendChild(el('span', 'tag-search-modal-path', op.path));
        if (foreign) {
          summary.appendChild(el('span', 'tag-search-modal-vault', session.vaultName(op.vaultId)));
        }
        summary.appendChild(el('span', 'tag-search-modal-count', `${op.occurrences} ×`));
        details.appendChild(summary);
        const diff = el('div', 'tag-search-modal-diff');
        for (const row of op.diff) {
          if (row.type === 'context') {
            continue; // collapsed to the changed lines by default
          }
          const line = el(
            'span',
            row.type === 'add' ? 'tag-search-diff-add' : 'tag-search-diff-del',
            `${row.type === 'add' ? '+' : '−'} ${row.text}`,
          );
          diff.appendChild(line);
        }
        if (diff.childElementCount === 0) {
          diff.appendChild(el('span', 'tag-search-modal-empty', '(no line changes)'));
        }
        details.appendChild(diff);
        box.appendChild(details);
      }
      const row = el('div', 'tag-search-modal-actions');
      row.appendChild(
        button('ghost', 'Cancel', () => {
          close();
        }),
      );
      const apply = button('primary', 'Replace all', () => {
        void (async () => {
          apply.disabled = true;
          let problem: string | null = null;
          let notice: string | null = null;
          try {
            const result = await applyChange();
            problem = result.error ?? null;
            notice = [skippedNotice(api, result), left].filter((line) => line !== null).join(' ') || null;
          } catch (error) {
            problem = error instanceof Error ? error.message : String(error);
          }
          close();
          // A run starts without either message, so they are set after it.
          await session.run();
          state.error ??= problem;
          tell(notice);
        })();
      });
      row.appendChild(apply);
      box.appendChild(row);
    });
  };

  /**
   * Previews the patch of `target` and of the `tabs` with unsaved text, then
   * confirms. What is applied is the notes the confirmation showed, each
   * computed from its text at that moment.
   */
  const previewAndConfirm = async (
    target: Record<string, unknown>,
    tabs: readonly OpenDocumentInfo[],
  ): Promise<void> => {
    const query = session.currentQuery();
    const replacement = state.replacement;
    const patch: NotePatch = (content, path) => patchContent(path, content, query, replacement);
    try {
      const preview = (await api.backend.invoke('replace-preview', {
        query,
        replacement,
        ...target,
        exclude: notesOf(tabs),
      })) as ReplacePreview;
      if (!preview.ok || preview.ops === undefined) {
        state.error = preview.error ?? 'Replace preview failed.';
        session.notify();
        return;
      }
      const ops = [...previewInTabs(tabs, patch), ...preview.ops].sort(
        (a, b) => a.path.localeCompare(b.path) || a.vaultId.localeCompare(b.vaultId),
      );
      const inTabs = tabs.filter((tab) => replaceInNote(tab.path, tab.buffer, query, replacement).unreplaced > 0);
      const left = unreplacedNotice(api, [...notesOf(inTabs), ...(preview.unreplaced ?? [])]);
      if (ops.length === 0) {
        tell(left);
        return;
      }
      showConfirmation(ops, left, () =>
        applyConfirmed(
          api.documents,
          ops,
          patch,
          (files) =>
            api.backend.invoke('replace-apply', { query, replacement, ...target, files }) as Promise<ApplyResult>,
        ),
      );
    } catch (error) {
      state.error = error instanceof Error ? error.message : String(error);
      session.notify();
    }
  };

  return {
    replaceAll: () => {
      if (prefs.scope === 'file') {
        applyInFileScope();
        return;
      }
      const target = {
        scope: session.diskScope(),
        excludeChats: !prefs.includeChats,
      };
      void session.unsavedTabs().then((tabs) => previewAndConfirm(target, tabs));
    },
    replaceInFile: (hit) => {
      if (prefs.scope === 'file') {
        applyInFileScope();
        return;
      }
      // Vault/all: one file's bundled confirmation.
      const target = {
        scope: { kind: 'all' },
        files: [{ vaultId: hit.vaultId, path: hit.path }],
        excludeChats: !prefs.includeChats,
      };
      void session
        .unsavedTabs()
        .then((tabs) => previewAndConfirm(target, tabs.filter((tab) => tab.vaultId === hit.vaultId && tab.path === hit.path)));
    },
  };
}
