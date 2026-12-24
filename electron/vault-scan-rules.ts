/**
 * The vault's scan rules (T-0044, ADR-0080): what of a vault's folder is
 * not the vault's own content and therefore invisible to its surfaces: the
 * file tree, the markdown index and the opt-in watcher (ADR-0045).
 *
 * - Dot entries, everywhere below the root.
 * - `_`-prefixed entries at the **vault root only** (the fleet's worktrees
 *   base `_worktrees/` and the workers' ticket copies `_workcopy/` live
 *   there, and agent writes must never cause refresh storms). Under
 *   `tickets/` nothing changes: `tickets/_meta` stays indexed and watched.
 * - Another shown vault that lies inside (a repository cloned into the main
 *   folder, req-508): it is its own root, with its own notes.
 */

/**
 * Whether a vault-ROOT folder name is reserved machine state: the
 * `_`-prefix convention (ADR-0080). Root depth only — `tickets/_meta`
 * is not affected (it is not at the root).
 */
export function isReservedRootName(name: string): boolean {
  return name.startsWith('_');
}

/** Repeated slashes count as one: chokidar hands on a network path (`\\\\nas\\notes`) as `/nas/notes`. */
const slashed = (p: string): string => p.replace(/[\\/]+/g, '/').replace(/\/$/, '');

/** The same drive-letter/case/slash form on both sides of the compare. */
function comparable(p: string): string {
  return process.platform === 'win32' ? slashed(p).toLowerCase() : slashed(p);
}

/** The rules over one vault: `root` is its folder, `others` the shown vaults inside it. Both ask the same three rules. */
export class VaultScanRules {
  private readonly root: string;
  private readonly others: readonly string[];

  constructor(root: string, others: readonly string[]) {
    this.root = comparable(root);
    this.others = others.map(comparable);
  }

  /** For a walk, which never enters what is left out: whether the entry `name` of a folder is. */
  hidesEntry(entry: { readonly name: string; readonly atRoot: boolean; readonly fullPath: string }): boolean {
    const { name, atRoot } = entry;
    return name.startsWith('.') || (atRoot && isReservedRootName(name)) || (this.others.length > 0 && this.others.includes(comparable(entry.fullPath)));
  }

  /** The path below the vault's folder, in its own spelling; null for the folder itself and a path outside it. */
  relativeOf(p: string): string | null {
    return comparable(p).startsWith(`${this.root}/`) ? slashed(p).slice(this.root.length + 1) : null;
  }

  /** For the watcher, which hears of any path: whether the path or a folder above it is left out. A path outside the vault is not ours to judge. */
  hidesPath(p: string): boolean {
    const key = comparable(p);
    if (!key.startsWith(`${this.root}/`)) {
      return false;
    }
    let fullPath = this.root;
    return key
      .slice(this.root.length + 1)
      .split('/')
      .some((name, depth) => {
        fullPath += `/${name}`;
        return this.hidesEntry({ name, atRoot: depth === 0, fullPath });
      });
  }
}
