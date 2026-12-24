import { BrowserWindow } from 'electron';
import { ExternalChangedPush, IPC_CHANNELS, VaultChangedPush, VaultPathMove } from '../shared/ipc-api';
import { PluginHost } from './plugin-host';

/** Cap for the `paths` payload of a `vault:changed` push. */
const PUSH_PATHS_CAP = 200;

export interface ExternalVaultChanges {
  /** The vault the changes landed in (ADR-0051). */
  readonly vaultId: string;
  /** Vault-relative `.md` paths whose content appeared or changed. */
  readonly changedPaths: readonly string[];
  /** Vault-relative `.md` paths that no longer exist. */
  readonly deletedPaths: readonly string[];
  /**
   * Other vault-relative paths that changed or vanished (non-Markdown
   * files): they ride the renderer push so an open tab of one reloads,
   * but raise no index event.
   */
  readonly otherPaths?: readonly string[];
  /** Files that were moved, in order; they reach the window however large the batch is. */
  readonly moved?: readonly VaultPathMove[];
}

/**
 * One "external change landed" round, shared by every source of vault
 * changes (ADR-0045): the watcher's debounced batch, the manual refresh,
 * and an MCP `vault_write`. Two halves, in this order:
 *
 * 1. **Plugin index events** (`pluginHost.emitVaultChange`) -- per-file
 *    `write`/`delete` for `.md` files (the tags/tasks indexes key on
 *    files, never folders; an external rename arrives as a delete+add
 *    pair), or one whole-vault `refresh` for the coarse cases.
 * 2. **The renderer push** (`vault:changed`) -- reloads the file tree,
 *    re-pulls the plugin panels, and lets `EditorService` auto-reload
 *    clean open tabs.
 *
 * Everything is vault-scoped since ADR-0051: an external batch names its
 * vault, so only that vault's tree/tabs/indexes react. `announceFullRefresh`
 * without a vaultId is the registry-level / all-vaults round.
 *
 * The deps are lazy closures because the announcer is constructed before
 * the plugin host and the window exist (the `vaultTools` pattern in
 * `main.ts`).
 */
export class VaultChangeAnnouncer {
  constructor(
    private readonly pluginHost: () => PluginHost | null,
    private readonly getMainWindow: () => BrowserWindow | null,
  ) {}

  /**
   * A full re-index + push. Without `vaultId` this is the all-vaults round
   * (a registry mutation or the manual refresh): every plugin rebuilds
   * every vault and the renderer reloads all trees. With `vaultId` only
   * that vault rebuilds.
   */
  announceFullRefresh(vaultId?: string, force = false, moved: readonly VaultPathMove[] = []): void {
    if (vaultId !== undefined) {
      this.emitMoved(vaultId, moved);
    }
    this.pluginHost()?.emitVaultChange({
      kind: 'refresh',
      ...(vaultId ? { vaultId } : {}),
      ...(force ? { force: true } : {}),
    });
    this.push({ ...(vaultId ? { vaultId } : {}), ...(moved.length > 0 ? { moved } : {}) });
  }

  /**
   * A batch of external changes in ONE vault: per-file index events for
   * the `.md` paths, then one push whose `paths` let the renderer scope
   * its work. An empty batch (e.g. only non-Markdown files changed) still
   * pushes -- the tree must show the new attachment -- but emits no index
   * events. Over {@link PUSH_PATHS_CAP} paths the payload omits `paths`;
   * the consumers then treat it as a full refresh of that vault.
   */
  announceExternal(changes: ExternalVaultChanges): void {
    const host = this.pluginHost();
    // First of all, so what a plugin keeps by the old path moves before that path is reported gone.
    this.emitMoved(changes.vaultId, changes.moved ?? []);
    for (const path of changes.changedPaths) {
      host?.emitVaultChange({ kind: 'write', path, vaultId: changes.vaultId });
    }
    for (const path of changes.deletedPaths) {
      host?.emitVaultChange({ kind: 'delete', path, vaultId: changes.vaultId });
    }

    const paths = [...changes.changedPaths, ...changes.deletedPaths, ...(changes.otherPaths ?? [])];
    const { vaultId, moved } = changes;
    const scoped: VaultChangedPush = { vaultId, ...(moved === undefined ? {} : { moved }) };
    this.push(paths.length > 0 && paths.length <= PUSH_PATHS_CAP ? { ...scoped, paths } : scoped);
  }

  /** A file or folder was renamed or moved in one vault: its indexes read that vault again, and the tree follows. */
  announceRename(vaultId: string, move: VaultPathMove): void {
    this.emitMoved(vaultId, [move]);
    this.push({ vaultId });
  }

  private emitMoved(vaultId: string, moved: readonly VaultPathMove[]): void {
    for (const { from, to } of moved) {
      this.pluginHost()?.emitVaultChange({ kind: 'rename', path: to, vaultId, from: { vaultId, path: from } });
    }
  }

  /**
   * Files outside every vault that changed (D-308): no index
   * events (no vault holds them), only the renderer push, so an open external
   * tab of one follows. Absolute paths; an empty batch sends nothing.
   */
  announceOutsideVaults(changes: { readonly changedPaths: readonly string[]; readonly deletedPaths: readonly string[] }): void {
    if (changes.changedPaths.length === 0 && changes.deletedPaths.length === 0) {
      return;
    }
    const push: ExternalChangedPush = { changedPaths: [...changes.changedPaths], deletedPaths: [...changes.deletedPaths] };
    this.getMainWindow()?.webContents.send(IPC_CHANNELS.externalChanged, push);
  }

  private pushes = 0;

  private push(payload: VaultChangedPush): void {
    this.getMainWindow()?.webContents.send(IPC_CHANNELS.vaultChanged, { ...payload, seq: ++this.pushes });
  }
}
