import { type DailyFolder, dayNoteInstead } from '../../../shared/daily';
import type { VaultStatus } from '../../../shared/ipc-api';

/**
 * The folders whose daily notes are shown, the one that takes a new note first: the notes folder's when one is chosen
 * (ADR-0149), then the open project's, whose notes stay where they are. `dir`: the open project's folder for them.
 */
export function dailyFolders(vaults: readonly VaultStatus[], activeId: string | null, dir: string): DailyFolder[] {
  const notes = vaults.find((vault) => vault.notes === true);
  const own = activeId === null ? [] : [{ vaultId: activeId, dir }];
  if (notes === undefined) {
    return own;
  }
  const first = { vaultId: notes.id, dir: notes.dailyDir ?? dir };
  return [first, ...own.filter((folder) => folder.vaultId !== first.vaultId || folder.dir !== first.dir)];
}

/** Where a new note of a day goes instead of `at`, a place in the open project; null: it may be made there. `dir`: as above. */
export function newDayInstead(vaults: readonly VaultStatus[], activeId: string | null, dir: string, at: { readonly vaultId: string | null; readonly path: string }): { readonly vaultId: string; readonly path: string } | null {
  const [home] = dailyFolders(vaults, activeId, dir);
  return home === undefined || activeId === null || at.vaultId !== activeId ? null : dayNoteInstead(at.path, { vaultId: activeId, dir }, home);
}
