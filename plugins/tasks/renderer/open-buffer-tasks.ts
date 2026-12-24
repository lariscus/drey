import type { DreyPluginApi, OpenDocumentInfo } from '../../../shared/plugin-api/renderer';
import { isListedNote } from '../../../shared/note-listing.js';
import { inTemplateFolder } from '../../../shared/template-folders.js';
import { scanTasks, type TaskRecord } from '../shared/tasks.js';

/** What no index holds: an open tab of it is left out as well. */
export interface LeftOut {
  /** The configured templates and prompts folders. */
  readonly templateDirs: readonly string[];
  /** The open notes git ignores, by {@link tabKey}. */
  readonly ignored: ReadonlySet<string>;
}

const tabKey = (note: Pick<OpenDocumentInfo, 'vaultId' | 'path'>): string => `${note.vaultId} ${note.path}`;

/** Asks the main half which open notes git ignores: their tabs count as little as their files. */
export async function ignoredTabs(api: Pick<DreyPluginApi, 'documents' | 'backend'>): Promise<ReadonlySet<string>> {
  const notes = api.documents.list().flatMap(({ kind, vaultId, path }) => (kind === 'text' && vaultId !== null ? [{ vaultId, path }] : []));
  const ignored = notes.length === 0 ? [] : ((await api.backend.invoke('ignored-notes', { notes })) as typeof notes);
  return new Set(ignored.map(tabKey));
}

/**
 * Open tabs with UNSAVED edits replace their own on-disk hits with what
 * their current buffer matches: the whole-vault list reflects an editor
 * checkbox click (or any edit) immediately, saved or not. Same fold the Tags
 * plugin's search runs over dirty tabs. The merge is keyed by
 * `vaultId` + path (two vaults may hold the same relative path), and
 * `inScope` narrows it to the scope's vaults (`null` = every vault, the All
 * scope); never-located scratch tabs hold no vault content either way.
 * What `leftOut` names and a file the index never reads (code, a hidden
 * draft) stay out.
 */
export function withOpenBufferHits(
  disk: TaskRecord[],
  docs: readonly OpenDocumentInfo[],
  inScope: ReadonlySet<string> | null,
  leftOut: LeftOut,
): TaskRecord[] {
  const dirty = docs.filter(
    (doc) =>
      doc.kind === 'text' &&
      doc.dirty &&
      doc.vaultId !== null &&
      (inScope === null || inScope.has(doc.vaultId)) &&
      isListedNote(doc.path) &&
      !inTemplateFolder(doc.path, leftOut.templateDirs) &&
      !leftOut.ignored.has(tabKey(doc)),
  );
  if (dirty.length === 0) {
    return disk;
  }
  const dirtyKeys = new Set(dirty.map(tabKey));
  const merged = disk.filter((task) => !dirtyKeys.has(tabKey(task)));
  for (const doc of dirty) {
    for (const record of scanTasks(doc.path, doc.buffer, doc.vaultId ?? '')) {
      merged.push(record);
    }
  }
  // Vault order, then file order, then document order — keeps the grouped
  // view's per-file sections adjacent in every scope.
  merged.sort(
    (a, b) => a.vaultId.localeCompare(b.vaultId) || a.path.localeCompare(b.path) || a.line - b.line,
  );
  return merged;
}
