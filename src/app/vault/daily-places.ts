import type { VaultStatus } from '../../../shared/ipc-api';

/** One folder of daily notes: the vault it is in and its path there. */
export interface DailyFolder {
  readonly vaultId: string;
  readonly dir: string;
}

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
