/**
 * The editor's half of a change across notes. A tab with unsaved text is
 * what the user sees of its note, so the change is previewed from that text
 * and made in the tab; every other note is changed in its file by the main
 * half.
 */
import { changeInTab, type TabDocuments } from '../change-in-tab';
import type { MessageKey, MessageParams } from '../i18n';
import { isListedNote } from '../note-listing';
import { inTemplateFolder } from '../template-folders';
import { lineDiff } from '../text-diff';
import { noteKey, type ApplyResult, type NoteOp, type NotePatch, type NoteRef, type SeenNote } from './file-changes';


/** What this needs of an open tab, and below of the plugin API: spelled out, because those types need the DOM and `shared/` has none. */
export interface OpenNote {
  readonly path: string;
  readonly vaultId: string | null;
  readonly kind: string;
  readonly dirty: boolean;
  readonly buffer: string;
}

interface OpenTabs<T extends OpenNote> {
  readonly appConfig: { get(): Promise<{ readonly templates: { readonly dir: string; readonly promptsDir: string } }> };
  readonly documents: { list(): readonly T[] };
}

type Documents = Omit<TabDocuments, 'get'> & {
  get(path: string, at: { vaultId: string | null }): (OpenNote & { readonly saved: string }) | null;
};

/**
 * The vault notes whose tab holds unsaved text, without what no index and no
 * change of the files covers: files that are no notes, the templates and
 * prompts folders. Which of them git ignores is for the main half to say.
 */
export async function unsavedTabs<T extends OpenNote>(api: OpenTabs<T>, inScope: (vaultId: string) => boolean): Promise<T[]> {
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
export async function unsavedNotes<T extends OpenNote>(
  api: OpenTabs<T> & { readonly backend: { invoke(method: string, payload: unknown): Promise<unknown> } },
  inScope: (vaultId: string) => boolean,
): Promise<T[]> {
  const tabs = await unsavedTabs(api, inScope);
  return tabs.length === 0 ? tabs : withoutNotes(tabs, (await api.backend.invoke('ignored-notes', { notes: notesOf(tabs) })) as NoteRef[]);
}

/** The tabs of all but these notes. */
export function withoutNotes<T extends OpenNote>(tabs: readonly T[], notes: readonly NoteRef[]): T[] {
  const left = new Set(notes.map(noteKey));
  return tabs.filter(({ vaultId, path }) => vaultId === null || !left.has(noteKey({ vaultId, path })));
}

/** The ops of the tabs whose unsaved text the patch changes. */
export function previewInTabs(tabs: readonly OpenNote[], patch: NotePatch): NoteOp[] {
  return tabs.flatMap((tab) => {
    const next = tab.vaultId === null ? null : patch(tab.buffer, tab.path);
    return tab.vaultId === null || next === null
      ? []
      : [{ vaultId: tab.vaultId, path: tab.path, occurrences: next.occurrences, diff: lineDiff(tab.buffer, next.after) }];
  });
}

/** The tabs as notes the main half leaves out. */
export function notesOf(tabs: readonly OpenNote[]): NoteRef[] {
  return tabs.flatMap((tab) => (tab.vaultId === null ? [] : [{ vaultId: tab.vaultId, path: tab.path }]));
}

/**
 * Applies a confirmed change: a note with unsaved text in a tab is changed
 * there and saved, so that text survives; `writeFiles` gets the others. The
 * tabs are looked at now, not as they were when the preview was shown, and
 * once more after the save: a note counts as changed only when its file is.
 * A `patch` that answers null for a text it does not know leaves that note alone.
 */
export async function applyConfirmed(
  documents: Documents,
  notes: readonly SeenNote[],
  patch: NotePatch,
  writeFiles: (notes: readonly SeenNote[]) => Promise<ApplyResult>,
): Promise<ApplyResult> {
  const inTabs: Array<NoteRef & { occurrences: number }> = [];
  const files: SeenNote[] = [];
  const skipped: NoteRef[] = [];
  const unsaved: NoteRef[] = [];
  for (const { vaultId, path, seen } of notes) {
    const tab = documents.get(path, { vaultId });
    if (tab === null || tab.kind !== 'text' || !tab.dirty) {
      files.push({ vaultId, path, ...(seen === undefined ? {} : { seen }) });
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
  api: { readonly i18n: { t(key: MessageKey, params?: MessageParams): string } },
  result: Pick<ApplyResult, 'skipped' | 'unsaved'>,
): string | null {
  const names = (notes: readonly NoteRef[]): string =>
    [...new Map(notes.map((note) => [noteKey(note), note.path])).values()].join(', ');
  const { skipped, unsaved = [] } = result;
  const sentences = [
    ...(skipped.length === 0 ? [] : [api.i18n.t('search.change.skipped', { notes: names(skipped) })]),
    ...(unsaved.length === 0 ? [] : [api.i18n.t('search.change.unsaved', { notes: names(unsaved) })]),
  ];
  return sentences.length === 0 ? null : sentences.join(' ');
}
