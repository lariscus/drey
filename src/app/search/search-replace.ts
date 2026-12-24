// i18n: catalog
import type { DreyPluginApi, OpenDocumentInfo } from '../../../shared/plugin-api/renderer';
import type { ApplyResult, NoteOp, NotePatch, NoteRef } from '../../../shared/note-changes/file-changes';
import { applyConfirmed, notesOf, previewInTabs, skippedNotice } from '../../../shared/note-changes/open-tab-changes';
import { patchContent, type TagSearchQuery } from '../../../shared/section-search';
import { confirmReplace } from './replace-dialog';
import type { SearchSession } from './search-session';

interface ReplacePreview {
  ok: boolean;
  ops?: NoteOp[];
  unreplaced?: NoteRef[];
  error?: string;
}

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Replace. In the open note it is one undoable edit of the tab. In a folder or the whole workspace every note is shown
 * first and changed after ONE confirmation: in its tab where that holds unsaved text, by the main process in its file
 * otherwise. It changes what the list shows, so it does nothing while the field already asks for something else.
 */
export class SearchReplace {
  constructor(
    private readonly api: DreyPluginApi,
    private readonly session: SearchSession,
  ) {}

  /** Every match of the scope, or those of one note. */
  async run(only?: NoteRef): Promise<void> {
    const { prefs, state } = this.session;
    if (!this.session.listIsCurrent() || state.queryText.trim() === '') {
      return;
    }
    try {
      await (prefs.scope === 'file' ? this.inThisNote() : this.inNotes(only));
    } catch (error) {
      this.tell(words(error));
    }
  }

  private async inThisNote(): Promise<void> {
    const { session, api } = this;
    const doc = session.activeTextDoc();
    if (doc === null) {
      return;
    }
    const note = { vaultId: doc.vaultId ?? '', path: doc.path };
    const [result] = await session.texts.replaced(session.currentQuery(), session.state.replacement, [{ ...note, text: doc.buffer }]);
    const now = api.documents.get(doc.path, { vaultId: doc.vaultId });
    const patch = result?.patch ?? null;
    if (patch !== null && now?.buffer !== patch.before) {
      this.tell(skippedNotice(api, { skipped: [note] }));
      return;
    }
    if (patch !== null && patch.after !== patch.before) {
      api.documents.setBuffer(doc.path, patch.after, { vaultId: doc.vaultId });
    }
    await session.run();
    this.tell(this.leftNotice((result?.unreplaced ?? 0) > 0 ? [note] : []));
  }

  private async inNotes(only?: NoteRef): Promise<void> {
    const { session, api } = this;
    const query = session.currentQuery();
    const replacement = session.state.replacement;
    const target = {
      query,
      replacement,
      scope: only === undefined ? session.diskScope() : { kind: 'all' },
      excludeChats: !session.prefs.includeChats,
      ...(only === undefined ? {} : { files: [only] }),
    };
    const unsaved = await session.unsavedTabs();
    const tabs = only === undefined ? unsaved : unsaved.filter((tab) => tab.vaultId === only.vaultId && tab.path === only.path);
    const { patch, left: leftInTabs } = await this.patchOfTabs(query, replacement, tabs);
    const preview = (await api.backend.invoke('replace-preview', { ...target, exclude: notesOf(tabs) })) as ReplacePreview;
    if (!preview.ok || preview.ops === undefined) {
      this.tell(preview.error ?? api.i18n.t('search.confirm.no_preview'));
      return;
    }
    const ops = [...previewInTabs(tabs, patch), ...preview.ops].sort((a, b) => a.path.localeCompare(b.path) || a.vaultId.localeCompare(b.vaultId));
    const left = this.leftNotice([...leftInTabs, ...(preview.unreplaced ?? [])]);
    if (ops.length === 0) {
      this.tell(left);
      return;
    }
    confirmReplace(api, {
      ops,
      left,
      otherFolder: (vaultId) => (vaultId === session.activeVaultId() ? null : session.vaultName(vaultId)),
      apply: () =>
        this.finish(left, () =>
          applyConfirmed(api.documents, ops, patch, (files) => api.backend.invoke('replace-apply', { ...target, files }) as Promise<ApplyResult>),
        ),
    });
  }

  /**
   * How the unsaved text of a tab changes, computed from its text at that moment. A pattern is worked out beforehand, on
   * its own thread, and holds for the text the confirmation shows: a tab typed in until then gets no change and is named.
   */
  private async patchOfTabs(query: TagSearchQuery, replacement: string, tabs: readonly OpenDocumentInfo[]): Promise<{ patch: NotePatch; left: NoteRef[] }> {
    const notes = tabs.map((tab) => ({ vaultId: tab.vaultId ?? '', path: tab.path, text: tab.buffer }));
    const results = await this.session.texts.replaced(query, replacement, notes);
    return {
      patch: (content, path) =>
        query.match?.regex !== true
          ? patchContent(path, content, query, replacement)
          : (results.find((result, i) => notes[i]!.path === path && notes[i]!.text === content)?.patch ?? null),
      left: notes.filter((_note, i) => (results[i]?.unreplaced ?? 0) > 0).map(({ vaultId, path }) => ({ vaultId, path })),
    };
  }

  private async finish(left: string | null, change: () => Promise<ApplyResult>): Promise<void> {
    let said: (string | null)[];
    try {
      const result = await change();
      said = [result.error ?? null, skippedNotice(this.api, result), left];
    } catch (error) {
      said = [words(error)];
    }
    // A run starts without a notice, so it is set after one.
    await this.session.run();
    this.tell(said.filter((line) => line !== null).join(' ') || null);
  }

  private tell(notice: string | null): void {
    this.session.state.notice = notice;
    this.session.notify();
  }

  /** What to say about shown matches in which nothing is replaced, or null when there are none. */
  private leftNotice(notes: readonly NoteRef[]): string | null {
    const names = [...new Set(notes.map((note) => note.path))].join(', ');
    return notes.length === 0 ? null : this.api.i18n.t('search.change.unreplaceable', { notes: names });
  }
}
