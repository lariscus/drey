/**
 * The order of one vault's index updates, and which vaults get one. A plugin index exists only for a vault of the
 * active workspace, the ones `ctx.vault.listVaults` answers: what is announced for any other vault (the crew
 * writes in all of them) must not start one, or a search over all vaults would show that workspace's notes.
 * Asking takes a turn, so every update of a vault waits for the one before it: a delete never overtakes the
 * save or write it follows.
 */
export function shownVaultQueue(
  vaults: { listVaults(): Promise<readonly { readonly id: string }[]> },
  log: (message: string) => void,
): (vaultId: string, update: () => unknown) => void {
  const last = new Map<string, Promise<unknown>>();
  return (vaultId, update) => {
    const next = (last.get(vaultId) ?? Promise.resolve())
      .then(() => vaults.listVaults())
      .then((list) => (list.some((vault) => vault.id === vaultId) ? update() : undefined))
      .catch((error: unknown) => log(`index of vault ${vaultId} not updated: ${String(error)}`));
    last.set(vaultId, next);
  };
}
