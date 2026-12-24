/**
 * The editor's half of a change across notes. A tab with unsaved text is
 * what the user sees of its note, so the change is previewed from that text
 * and made in the tab; every other note is changed in its file by the main
 * half.
 */
import type { DreyPluginApi, OpenDocumentInfo } from '../../../shared/plugin-api/renderer';
import { changeInTab } from '../../../shared/change-in-tab.js';
import { isListedNote } from '../../../shared/note-listing.js';
import { inTemplateFolder } from '../../../shared/template-folders.js';
import { lineDiff } from '../../../shared/text-diff.js';
import { noteKey, type ApplyResult, type NoteOp, type NotePatch, type NoteRef } from '../shared/file-changes.js';

type Documents = Pick<DreyPluginApi['documents'], 'get' | 'setBuffer' | 'save'>;

/**
 * The vault notes whose tab holds unsaved text, without what no index and no
 * change of the files covers: files that are no notes, the templates and
 * prompts folders. Which of them git ignores is for the main half to say.
 */
export async function unsavedTabs(
  api: Pick<DreyPluginApi, 'appConfig' | 'documents'>,
  inScope: (vaultId: string) => boolean,
): Promise<OpenDocumentInfo[]> {
  const { dir, promptsDir } = (await api.appConfig.get()).templates;
  return api.documents
    .list()
    .filter(
      (tab) =>
        tab.kind === 'text' &&
        tab.dirty &&
        tab.vaultId !== null &&
        inScope(tab.vaultId) &&
        isListedNote(tab.path) &&
        !inTemplateFolder(tab.path, [dir, promptsDir]),
    );
}

/** The {@link unsavedTabs} a search covers: those the index would hold if they were saved. */
export async function unsavedNotes(
  api: Pick<DreyPluginApi, 'appConfig' | 'documents' | 'backend'>,
  inScope: (vaultId: string) => boolean,
): Promise<OpenDocumentInfo[]> {
  const tabs = await unsavedTabs(api, inScope);
  return tabs.length === 0 ? tabs : withoutNotes(tabs, (await api.backend.invoke('ignored-notes', { notes: notesOf(tabs) })) as NoteRef[]);
}

/** The tabs of all but these notes. */
export function withoutNotes(tabs: readonly OpenDocumentInfo[], notes: readonly NoteRef[]): OpenDocumentInfo[] {
  const left = new Set(notes.map(noteKey));
  return tabs.filter(({ vaultId, path }) => vaultId === null || !left.has(noteKey({ vaultId, path })));
}

/** The ops of the tabs whose unsaved text the patch changes. */
export function previewInTabs(tabs: readonly OpenDocumentInfo[], patch: NotePatch): NoteOp[] {
  return tabs.flatMap((tab) => {
    const next = tab.vaultId === null ? null : patch(tab.buffer, tab.path);
    return tab.vaultId === null || next === null
      ? []
      : [{ vaultId: tab.vaultId, path: tab.path, occurrences: next.occurrences, diff: lineDiff(tab.buffer, next.after) }];
  });
}

/** The tabs as notes the main half leaves out. */
export function notesOf(tabs: readonly OpenDocumentInfo[]): NoteRef[] {
  return tabs.flatMap((tab) => (tab.vaultId === null ? [] : [{ vaultId: tab.vaultId, path: tab.path }]));
}

/**
 * Applies a confirmed change: a note with unsaved text in a tab is changed
 * there and saved, so that text survives; `writeFiles` gets the others. The
 * tabs are looked at now, not as they were when the preview was shown, and
 * once more after the save: a note counts as changed only when its file is.
 */
export async function applyConfirmed(
  documents: Documents,
  notes: readonly NoteRef[],
  patch: NotePatch,
  writeFiles: (notes: readonly NoteRef[]) => Promise<ApplyResult>,
): Promise<ApplyResult> {
  const inTabs: Array<NoteRef & { occurrences: number }> = [];
  const files: NoteRef[] = [];
  const skipped: NoteRef[] = [];
  const unsaved: NoteRef[] = [];
  for (const { vaultId, path } of notes) {
    const tab = documents.get(path, { vaultId });
    if (tab === null || tab.kind !== 'text' || !tab.dirty) {
      files.push({ vaultId, path });
      continue;
    }
    const next = patch(tab.buffer, path);
    if (next === null) {
      skipped.push({ vaultId, path });
      continue;
    }
    if (next.after === tab.buffer) {
      continue; // The replacement is the text itself.
    }
    const outcome = await changeInTab(documents, { path, vaultId }, tab.buffer, next.after);
    if (outcome === 'saved') {
      inTabs.push({ vaultId, path, occurrences: next.occurrences });
    } else {
      (outcome === 'unsaved' ? unsaved : skipped).push({ vaultId, path });
    }
  }
  const written: ApplyResult = files.length === 0 ? { applied: [], skipped: [] } : await writeFiles(files);
  return { ...written, applied: [...inTabs, ...written.applied], skipped: [...skipped, ...written.skipped], unsaved };
}

/** What to say about the confirmed notes whose files were not changed, or null when all were. */
export function skippedNotice(
  api: Pick<DreyPluginApi, 'i18n'>,
  result: Pick<ApplyResult, 'skipped' | 'unsaved'>,
): string | null {
  const names = (notes: readonly NoteRef[]): string =>
    [...new Map(notes.map((note) => [noteKey(note), note.path])).values()].join(', ');
  const { skipped, unsaved = [] } = result;
  const sentences = [
    ...(skipped.length === 0 ? [] : [api.i18n.t('tags.change.skipped', { notes: names(skipped) })]),
    ...(unsaved.length === 0 ? [] : [api.i18n.t('tags.change.unsaved', { notes: names(unsaved) })]),
  ];
  return sentences.length === 0 ? null : sentences.join(' ');
}
