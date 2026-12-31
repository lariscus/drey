import type { MainPluginContext } from '../../../shared/plugin-api';
import { isListedNote } from '../../../shared/note-listing';
import { ShownIndexes } from '../../../shared/shown-indexes';
import { SweptNoteIndex } from '../../../shared/swept-note-index';
import { inTemplateFolder } from '../../../shared/template-folders';
import { scanTasks, type TaskRecord } from '../shared/tasks';

/**
 * The tasks of every note, by vault of the open workspace (ADR-0051). Both kinds are kept, done ones too: a list
 * filters them, so a changed filter reads no note again.
 */
export class TaskIndex extends ShownIndexes<SweptNoteIndex<TaskRecord[]>> {
  constructor(ctx: Pick<MainPluginContext, 'vault' | 'appConfig'>) {
    super(
      (vaultId) =>
        new SweptNoteIndex({
          vaultId,
          sweep: (request) => ctx.vault.sweepNotes(request),
          parse: (path, content) => scanTasks(path, content, vaultId),
          // The templates and prompts folders hold patterns to insert, not work to do. A save may name any file, so
          // the listing's own rule is asked here too.
          includes: (path) => {
            const { dir, promptsDir } = ctx.appConfig.get().templates;
            return isListedNote(path) && !inTemplateFolder(path, [dir, promptsDir]);
          },
        }),
    );
  }

  reindexFile(vaultId: string, path: string, content: string): void {
    this.forNote(vaultId)?.reindexFile(path, content);
  }

  removeFile(vaultId: string, path: string): void {
    this.get(vaultId)?.removeFile(path);
  }

  /** Every task, by vault, note and line. */
  all(): TaskRecord[] {
    return this.indexes().flatMap((index) => [...index.records().values()].flat());
  }
}
