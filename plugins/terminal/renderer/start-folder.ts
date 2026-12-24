/** The parts of a registered vault the start-folder rule reads (`VaultStatus`). */
export interface StartFolderCandidate {
  readonly path: string;
  readonly exists: boolean;
  readonly active: boolean;
  readonly kind?: 'main' | 'repository' | 'folder' | 'reference';
}

/**
 * Where *New terminal* starts (owner, 2026-11-26: "the project folder"): the
 * active workspace's first repository on this device, else its main folder,
 * else the active vault (no workspace yet), else null — the panel then asks
 * to open a vault. Reference folders are read only and never a start folder.
 */
export function chooseStartFolder(vaults: readonly StartFolderCandidate[]): string | null {
  const here = vaults.filter((vault) => vault.exists);
  return (
    here.find((vault) => vault.kind === 'repository')?.path ??
    here.find((vault) => vault.kind === 'main')?.path ??
    here.find((vault) => vault.active && vault.kind !== 'reference')?.path ??
    here.find((vault) => vault.kind !== 'reference')?.path ??
    null
  );
}

/**
 * Where a restored pane starts (D-181): the saved layout is the device's,
 * not the workspace's, while main lets a shell start only inside the open
 * workspace's folders (or the home folder). A saved folder that is no
 * longer one of those — another workspace's, a removed one's, or gone —
 * gives way to the start folder of *New terminal*; without one it stays,
 * and the pane names main's refusal.
 */
export function restoredFolder(saved: string, vaults: readonly StartFolderCandidate[]): string {
  const inside = vaults.some((vault) => vault.exists && isInsideOrEqual(vault.path, saved));
  return inside ? saved : (chooseStartFolder(vaults) ?? saved);
}

function isInsideOrEqual(root: string, candidate: string): boolean {
  const norm = (p: string): string => {
    const unified = p.replace(/\\/g, '/').replace(/\/+$/, '');
    return /^[a-z]:/i.test(unified) ? unified.toLowerCase() : unified;
  };
  const r = norm(root);
  const c = norm(candidate);
  return c === r || c.startsWith(`${r}/`);
}
