/** The closing lines of a listing or a search for what the read point held back (req-817, ADR-0141). */
import { isClosed } from './access';
import { gatedLines } from './access-refusals';
import type { ScopedVault, ToolScope } from './scope';

/**
 * The lines a listing or a search ends with for the paths of `vault` the read point held back — each folder named
 * once, never a file in it (an excluded folder is named, never opened).
 */
export function gatedSummary(scope: ToolScope, vault: ScopedVault, paths: readonly string[], labelled: boolean): string[] {
  const closed = new Set<string>();
  for (const path of paths) {
    if (isClosed(scope.accessOf(vault.id, path))) {
      const folder = scope.gatedFolder(vault.id, path);
      closed.add(scope.label(vault, folder === '' ? '(files at the top level)' : `${folder}/`, labelled));
    }
  }
  return gatedLines([...closed].sort((a, b) => a.localeCompare(b)));
}
