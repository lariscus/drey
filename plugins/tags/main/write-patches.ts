import type { MainPluginContext } from '../../../shared/plugin-api';
import type { ApplyResult, NotePatch, NoteRef } from '../shared/file-changes';

/**
 * Writes a confirmed change into the notes. Each patch is computed from the
 * text the file holds now, and the write is refused when the file changed
 * underneath: such a note is left as it is and named in `skipped`, like one
 * that gained unsaved text in a tab, that no longer holds what was to be
 * changed, or that could not be read or written.
 * The other notes still get their change.
 */
export async function writePatches(
  vault: Pick<MainPluginContext['vault'], 'openTab' | 'rewrite'>,
  notes: readonly NoteRef[],
  patch: NotePatch,
  log: (message: string) => void,
): Promise<ApplyResult> {
  const applied: Array<NoteRef & { occurrences: number }> = [];
  const skipped: NoteRef[] = [];
  for (const { vaultId, path } of notes) {
    try {
      if ((await vault.openTab(path, { vaultId }))?.dirty === true) {
        skipped.push({ vaultId, path });
        continue;
      }
      let occurrences = 0;
      const result = await vault.rewrite(
        path,
        (text) => {
          const next = patch(text, path);
          occurrences = next?.occurrences ?? 0;
          return next?.after ?? null;
        },
        { vaultId },
      );
      if (result.kind === 'written') {
        applied.push({ vaultId, path, occurrences });
      } else if (result.kind === 'conflict' || occurrences === 0) {
        skipped.push({ vaultId, path });
      }
    } catch (error) {
      log(`${path} was not changed: ${error instanceof Error ? error.message : String(error)}`);
      skipped.push({ vaultId, path });
    }
  }
  return { applied, skipped };
}
