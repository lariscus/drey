/** The path as `vault_read` finds it among several vaults: with the vault's id in front. */
export function readablePath(path: string, vaultId?: string | null): string {
  return vaultId === undefined || vaultId === null || vaultId === '' ? path : `${vaultId}:${path}`;
}
