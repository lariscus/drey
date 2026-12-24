/** What the notes folder beside the open project (ADR-0149) means for a search and for a link. Pure. */
export interface FrontVault {
  readonly id: string;
  readonly active: boolean;
  /** The notes folder. */
  readonly notes?: true;
}

/** The vaults that are in front together: the open project's main folder, then the notes folder. */
export function frontVaultIds(vaults: readonly FrontVault[]): readonly string[] {
  return [...vaults.filter((vault) => vault.active), ...vaults.filter((vault) => vault.notes === true && !vault.active)].map(({ id }) => id);
}

/**
 * The other vaults a link of a note in `from` looks through when it leads nowhere at home, in order: every one when
 * the vault opted in (*Also look for link targets in other vaults*), and between the project and the notes folder each
 * other's. The active vault comes first, then the registry order.
 */
export function linkReach(from: string, vaults: readonly FrontVault[], optedIn: readonly string[]): readonly string[] {
  const front = frontVaultIds(vaults);
  const reached = optedIn.includes(from) ? vaults.map(({ id }) => id) : front.includes(from) ? front : [];
  return [...vaults].sort((a, b) => Number(b.active) - Number(a.active)).map(({ id }) => id).filter((id) => id !== from && reached.includes(id));
}
