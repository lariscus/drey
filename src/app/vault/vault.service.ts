import { Injectable, computed, inject, signal } from '@angular/core';
import {
  PdfExportRequest,
  RenameLinksPreview,
  RenameLinksRequest,
  RenameLinksResult,
  VaultFileEntry,
  VaultRegistration,
  VaultRenameFailure,
  VaultStatus,
} from '../../../shared/ipc-api';
import { I18nService } from '../i18n';
import { DEFAULT_CHATS_DIR, isAutoSavePath, isChatNotePath } from '../../../shared/structural-folders';
import type { SystemClipboardOutcome, VaultChangedPush, VaultEntryRef } from '../../../shared/ipc-api';
import type { DailyFolder } from '../../../shared/daily';
import { dailyFolders } from './daily-places';
import type { PanelClipEntry } from './panel-clipboard';
import { SharedTreeReads } from './shared-tree-reads';

/**
 * Thin wrapper around `window.dreyApi`'s vault methods, exposed as signals
 * for components to read. Holds no logic beyond "call the IPC bridge and
 * remember the result" -- the actual vault logic (persistence, directory
 * reading) lives in the main process (electron/vault-manager.ts), per
 * AGENTS.md's "no business logic inside components" (this extends to "no
 * filesystem access outside the main process" -- see ADR-0001).
 *
 * Since ADR-0051 the service mirrors the whole vault REGISTRY: every
 * registered vault with its live status, which one is active, and each
 * vault's file tree. `fileTree` stays as the ACTIVE vault's tree so the
 * existing single-tree consumers (calendar, wikilinks' default index
 * source) keep working; the Files panel reads `vaults()` + `trees()` for
 * the multi-root view. The `vault:changed` push carries a `vaultId` for a
 * scoped change (one tree reloads); a push without one is registry-level
 * and reloads everything.
 */
@Injectable({ providedIn: 'root' })
export class VaultService {
  /** Every registered vault, in registration order, with live status. */
  readonly vaults = signal<VaultStatus[]>([]);
  /** The active vault's id (the default target for new content), or null. */
  readonly activeVaultId = signal<string | null>(null);
  /** Each vault's file tree, keyed by vault id. Missing folders get `[]`. */
  readonly trees = signal<Record<string, VaultFileEntry[]>>({});
  /** Vaults that are there and whose own folder could not be read the last time: `trees` still has what was read before. */
  readonly unreadVaults = signal<ReadonlySet<string>>(new Set());
  /** `true` once the registry has been read from main at least once -- tells "no vaults yet" from "not loaded yet". */
  readonly registryLoaded = signal(false);

  /** Absolute path of the active vault root, or null when none is active. */
  readonly activeVaultPath = computed<string | null>(
    () => this.vaults().find((v) => v.active)?.path ?? null,
  );

  /** The ACTIVE vault's tree -- the historical single-tree signal. */
  readonly fileTree = computed<VaultFileEntry[]>(() => {
    const id = this.activeVaultId();
    return id !== null ? (this.trees()[id] ?? []) : [];
  });

  /** The folders whose daily notes are shown, the one that takes a new note first; `dir`: the open project's. */
  dailyFolders(dir: string): DailyFolder[] {
    return dailyFolders(this.vaults(), this.activeVaultId(), dir);
  }

  /** Reads which folders there are when nobody has yet: before that no place for a new note can be named. */
  async knowFolders(): Promise<void> {
    if (!this.registryLoaded() && typeof window.dreyApi?.getActiveVaultId === 'function') {
      await this.loadRegistry();
    }
  }

  /** Where a vault's chat notes live (req-599): its workspace's `chats:`, else `chats`. */
  chatsDirOf(vaultId: string | null | undefined): string {
    return this.vaults().find((v) => v.id === vaultId)?.chatsDir ?? DEFAULT_CHATS_DIR;
  }

  /** True when `path` in `vaultId` is a chat note of that vault's chats folder. */
  isChatNote(path: string, vaultId: string | null | undefined): boolean {
    return isChatNotePath(path, this.chatsDirOf(vaultId));
  }

  /** True when `path` in `vaultId` saves itself (its chats folder, `.drafts/`). */
  isAutoSave(path: string, vaultId: string | null | undefined): boolean {
    return isAutoSavePath(path, this.chatsDirOf(vaultId));
  }

  readonly isLoading = signal(false);
  readonly error = signal<string | null>(null);

  /**
   * The entries marked with "Copy" in the Files panel, awaiting a "Paste"
   * -- the whole selection since req-765, empty when nothing is marked.
   * Lives on the service (not the panel) so it survives the panel being
   * unmounted and re-mounted as it is dragged between docks. Each entry is
   * scoped to its vault (ADR-0051) -- a cross-vault paste copies.
   */
  readonly clipboard = signal<readonly PanelClipEntry[]>([]);

  private readonly i18n = inject(I18nService);
  /**
   * A `vault:changed` push landed: tree walks started before it are not
   * shared any more. Every listener of the push calls it first, since the
   * plugins' listeners run before this service's own (D-161 review).
   */
  notePush(push: VaultChangedPush): void {
    this.treeReads.pushed(push.seq);
  }

  /** One walk per vault per push, shared with the plugins' `listFiles` (D-161). */
  private readonly treeReads = new SharedTreeReads((vaultId) => window.dreyApi.listVaultFiles(vaultId));

  constructor() {
    void this.refresh();
    // The vault-change push (ADR-0045): main announces external changes
    // (watcher batch), a manual refresh, or an MCP write after its plugin
    // index events -- the tree reload here is the renderer half of that
    // round. Lives on the service so every panel follows along, wherever
    // it is docked.
    if (typeof window !== 'undefined' && typeof window.dreyApi?.onVaultChanged === 'function') {
      window.dreyApi.onVaultChanged((push) => {
        this.notePush(push);
        void this.reloadFromPush(push);
      });
    }
    // The notes folder's folder for daily notes may be this device's setting.
    if (typeof window !== 'undefined' && typeof window.dreyApi?.onConfigChanged === 'function') {
      window.dreyApi.onConfigChanged(() => {
        if (this.vaults().some((vault) => vault.notes === true)) {
          void this.loadRegistry().catch(() => undefined);
        }
      });
    }
  }

  /**
   * Re-reads the registry and, if a vault is active, asks main to run one
   * full refresh round first (index rebuild + the `vault:changed` push this
   * service subscribes to); the trees reload then happen via that push.
   * `force` is the owner's own refresh: every note is read again, not only
   * those whose stamp changed (D-161 review).
   */
  async refresh(options: { force?: boolean } = {}): Promise<void> {
    if (
      typeof window === 'undefined' ||
      !window.dreyApi ||
      typeof window.dreyApi.getActiveVault !== 'function'
    ) {
      return;
    }

    try {
      if (typeof window.dreyApi.refreshVault === 'function') {
        // The push arrives (and the tree reload lands) before this resolves.
        await window.dreyApi.refreshVault(options.force === true);
        return;
      }
      await this.reloadFromPush();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    }
  }

  /** The pull half: re-read the registry (or one tree) from disk. */
  private async reloadFromPush(push?: { vaultId?: string }): Promise<void> {
    try {
      if (push?.vaultId !== undefined) {
        // Scoped: only that vault's tree changed.
        await this.loadTree(push.vaultId, { fresh: false });
        return;
      }
      await this.loadRegistry();
      const ids = this.vaults().map((v) => v.id);
      if (ids.length > 0) {
        await Promise.all(ids.map((id) => this.pullTree(id).catch(() => undefined)));
      } else {
        this.trees.set({});
      }
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    }
  }

  private async loadRegistry(): Promise<void> {
    this.activeVaultId.set(await window.dreyApi.getActiveVaultId());
    this.vaults.set(await window.dreyApi.listVaults());
    this.registryLoaded.set(true);
  }

  /** Whether the vault's folder is there now: with its drive away every file in it reads as missing. */
  async isReachable(vaultId: string | null): Promise<boolean> {
    if (typeof window.dreyApi?.listVaults !== 'function') {
      return true;
    }
    const vaults = await window.dreyApi.listVaults().catch(() => null);
    return vaults !== null && vaults.find((vault) => (vaultId === null ? vault.active : vault.id === vaultId))?.exists !== false;
  }

  /**
   * A vault's tree for a plugin's `api.vault.listFiles()` (the active vault
   * when none is named): it joins the walk this push already started.
   */
  readTree(vaultId?: string): Promise<VaultFileEntry[]> {
    const id = vaultId ?? this.activeVaultId();
    return id === null ? window.dreyApi.listVaultFiles(undefined) : this.treeReads.read(id);
  }

  /** Reads one vault's tree afresh into `trees`: where no watcher runs, a file may be new to Drey. */
  reloadTree(vaultId: string): Promise<void> {
    return this.loadTree(vaultId);
  }

  /**
   * Reloads one vault's tree: after a push it shares the push's walk, after
   * this service's own mutation (the default) it walks afresh.
   */
  private async loadTree(vaultId: string, opts: { readonly fresh: boolean } = { fresh: true }): Promise<void> {
    this.isLoading.set(true);
    this.error.set(null);
    try {
      await this.pullTree(vaultId, opts);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.isLoading.set(false);
    }
  }

  /** `pullTree` = loadTree without touching the shared loading/error state. */
  private async pullTree(vaultId: string, opts?: { readonly fresh: boolean }): Promise<void> {
    try {
      const entries = await this.treeReads.read(vaultId, opts);
      this.trees.update((current) => ({ ...current, [vaultId]: entries }));
      this.markUnread(vaultId, false);
    } catch (err) {
      // A missing folder has an empty tree, and its row says so. One that is there must not look empty.
      const isThere = this.vaults().find((v) => v.id === vaultId)?.exists === true;
      this.trees.update((current) => ({ ...current, [vaultId]: isThere ? (current[vaultId] ?? []) : [] }));
      this.markUnread(vaultId, isThere);
      throw err;
    }
  }

  private markUnread(vaultId: string, unread: boolean): void {
    if (this.unreadVaults().has(vaultId) !== unread) {
      this.unreadVaults.update((current) => new Set(unread ? [...current, vaultId] : [...current].filter((id) => id !== vaultId)));
    }
  }

  // --- Vault registry (ADR-0051) -----------------------------------------

  /** Opens the native picker and registers a new vault. The full-refresh push reloads everything. */
  async addVault(): Promise<VaultRegistration | null> {
    const added = await window.dreyApi.addVault();
    // The main side fires an all-vaults refresh after a successful add;
    // mirror it locally in case the push is consumed out of order.
    await this.loadRegistry();
    return added;
  }

  /** Registry-only removal -- the folder on disk is untouched. */
  async removeVault(vaultId: string): Promise<void> {
    await window.dreyApi.removeVault(vaultId);
    await this.loadRegistry();
    this.trees.update((current) => {
      const next = { ...current };
      delete next[vaultId];
      return next;
    });
  }

  /** Renames a vault's display name (id and folder untouched). */
  async renameVault(vaultId: string, name: string): Promise<VaultRegistration> {
    const updated = await window.dreyApi.renameVault(vaultId, name);
    this.vaults.update((list) =>
      list.map((v) => (v.id === vaultId ? { ...v, name: updated.name } : v)),
    );
    return updated;
  }

  /** Makes `vaultId` the active vault. The all-vaults push reloads everything. */
  async setActiveVault(vaultId: string): Promise<void> {
    await window.dreyApi.setActiveVault(vaultId);
    await this.loadRegistry();
  }

  /** Shows the vault's folder in the OS file manager. */
  async revealVaultFolder(vaultId: string): Promise<void> {
    await window.dreyApi.revealVaultFolder(vaultId);
  }

  /** Reveals a vault-relative file/folder in the OS file manager. */
  async revealPath(relativePath: string, vaultId: string): Promise<void> {
    await window.dreyApi.revealVaultPath(relativePath, vaultId);
  }

  /** Opens a vault document in its default program (ADR-0066). */
  async openExternally(relativePath: string, vaultId: string | null): Promise<void> {
    await window.dreyApi.openVaultFileExternally(relativePath, vaultId ?? undefined);
  }

  /** Opens the OS terminal in a vault-relative folder. */
  async openInTerminal(dirRelativePath: string, vaultId: string): Promise<void> {
    await window.dreyApi.openVaultFolderInTerminal(dirRelativePath, vaultId);
  }

  // --- Filesystem ops (all take the vault they act in) --------------------

  /**
   * Creates a file or folder at `relativePath` in `vaultId` and reloads that
   * vault's tree so the new entry shows. Errors propagate to the caller
   * (the sidebar surfaces them as a one-off alert) rather than landing in
   * `error()` -- a bad name or a name clash shouldn't blank the whole file
   * list the way a failed initial load does.
   */
  async createEntry(
    kind: 'file' | 'directory',
    relativePath: string,
    vaultId: string,
  ): Promise<void> {
    if (typeof window === 'undefined' || !window.dreyApi) {
      return;
    }
    if (kind === 'file') {
      await window.dreyApi.createVaultFile(relativePath, vaultId);
    } else {
      await window.dreyApi.createVaultDirectory(relativePath, vaultId);
    }
    await this.loadTree(vaultId);
  }

  /**
   * Renames / moves an entry and reloads its vault's tree. When
   * `toVaultId` differs the entry moves ACROSS vaults (the main side
   * copies + deletes). Resolves to the new vault-relative path. Errors
   * propagate to the caller (a one-off alert); an entry in use rejects with
   * the catalog's sentence (D-172).
   */
  async renameEntry(
    fromRelativePath: string,
    toRelativePath: string,
    fromVaultId: string,
    toVaultId: string = fromVaultId,
  ): Promise<string> {
    if (typeof window === 'undefined' || !window.dreyApi?.renameVaultEntry) {
      throw new Error('Renaming needs the desktop app.');
    }
    const outcome = await window.dreyApi.renameVaultEntry(
      fromRelativePath,
      toRelativePath,
      fromVaultId,
      toVaultId,
    );
    if (!outcome.ok) {
      throw this.inUseError(outcome, fromRelativePath, toRelativePath, fromVaultId !== toVaultId);
    }
    const next = outcome.path;
    if (fromVaultId === toVaultId) {
      await this.loadTree(fromVaultId);
    } else {
      await Promise.all([this.loadTree(fromVaultId), this.loadTree(toVaultId)]);
    }
    return next;
  }

  /**
   * The sentence for a rename the OS refused (D-172): a move when the entry
   * changes folder or vault, a rename when only its name changes.
   */
  private inUseError(failure: VaultRenameFailure, fromRel: string, toRel: string, crossVault: boolean): Error {
    const parent = (rel: string): string => rel.slice(0, Math.max(0, rel.lastIndexOf('/')));
    const action = crossVault || parent(fromRel) !== parent(toRel) ? 'move' : 'rename';
    return new Error(
      this.i18n.t(failure.entry === 'folder' ? 'files.in_use.folder' : 'files.in_use.file', { action }),
    );
  }

  /** What a link-keeping rename would change (milestone 59). Touches nothing. */
  async previewRename(request: RenameLinksRequest): Promise<RenameLinksPreview> {
    if (typeof window === 'undefined' || !window.dreyApi?.previewVaultRename) {
      return { files: [], assets: [] };
    }
    return window.dreyApi.previewVaultRename(request);
  }

  /**
   * {@link renameEntry} plus the link rewrite and the attachment moves
   * (milestone 59, ADR-0059); reloads the touched trees. Null when the
   * owner cancelled it before anything was written (req-792).
   */
  async renameWithLinks(request: RenameLinksRequest): Promise<RenameLinksResult | null> {
    if (typeof window === 'undefined' || !window.dreyApi?.renameVaultEntryWithLinks) {
      throw new Error('Renaming needs the desktop app.');
    }
    const outcome = await window.dreyApi.renameVaultEntryWithLinks(request);
    if (!outcome.ok && outcome.reason === 'cancelled') {
      return null; // req-792: cancelled before anything was written
    }
    if (!outcome.ok) {
      throw this.inUseError(outcome, request.fromRel, request.toRel, request.fromVaultId !== request.toVaultId);
    }
    const result = outcome.result;
    if (request.fromVaultId === request.toVaultId) {
      await this.loadTree(request.fromVaultId);
    } else {
      await Promise.all([this.loadTree(request.fromVaultId), this.loadTree(request.toVaultId)]);
    }
    return result;
  }

  /** Copies an entry into `destDirRelativePath` (`''` = vault root) and reloads. */
  async copyEntry(
    sourceRelativePath: string,
    destDirRelativePath: string,
    sourceVaultId: string,
    destVaultId: string = sourceVaultId,
  ): Promise<string> {
    if (typeof window === 'undefined' || !window.dreyApi?.copyVaultEntry) {
      throw new Error('Copying needs the desktop app.');
    }
    const next = await window.dreyApi.copyVaultEntry(
      sourceRelativePath,
      destDirRelativePath,
      sourceVaultId,
      destVaultId,
    );
    if (sourceVaultId === destVaultId) {
      await this.loadTree(sourceVaultId);
    } else {
      await Promise.all([this.loadTree(sourceVaultId), this.loadTree(destVaultId)]);
    }
    return next;
  }

  /**
   * Puts entries on the system clipboard as a file list (req-765), so a
   * paste in Explorer copies them; main resolves and checks the paths.
   * Never rejects: without the desktop app it answers `unsupported`.
   */
  async copyToSystemClipboard(entries: readonly VaultEntryRef[]): Promise<SystemClipboardOutcome> {
    if (typeof window === 'undefined' || !window.dreyApi?.copyEntriesToSystemClipboard) {
      return { kind: 'unsupported' };
    }
    try {
      return await window.dreyApi.copyEntriesToSystemClipboard(entries);
    } catch (err) {
      return { kind: 'failed', message: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Duplicates an entry next to itself (`" copy"` suffix) and reloads. */
  async duplicateEntry(sourceRelativePath: string, vaultId: string): Promise<string> {
    if (typeof window === 'undefined' || !window.dreyApi?.duplicateVaultEntry) {
      throw new Error('Duplicating needs the desktop app.');
    }
    const next = await window.dreyApi.duplicateVaultEntry(sourceRelativePath, vaultId);
    await this.loadTree(vaultId);
    return next;
  }

  /**
   * "Export as PDF…" on a tree row (Files panel context menu): main reads
   * the note from disk and owns the whole flow (render, print dialog,
   * write). The save target is deliberately allowed OUTSIDE the vault, so
   * unlike the other ops this resolves to the saved absolute path (`null`
   * on cancel) and touches no tree state -- nothing to reload afterwards.
   */
  async exportPdf(relativePath: string, vaultId: string, content?: string, maps: PdfExportRequest['maps'] = []): Promise<string | null> {
    if (typeof window === 'undefined' || !window.dreyApi?.exportNotePdf) {
      throw new Error('Exporting needs the desktop app.');
    }
    return window.dreyApi.exportNotePdf({ path: relativePath, vaultId, ...(content === undefined ? {} : { content }), ...(maps.length === 0 ? {} : { maps }) });
  }

  /**
   * Deletes a file or folder and reloads the tree. Like `createEntry`,
   * errors propagate to the caller (the sidebar shows a one-off `alert`)
   * rather than blanking the whole list. Deletes go to the OS recycle bin
   * unless `{ trash: false }` is passed (move-semantics callers).
   */
  async deleteEntry(
    relativePath: string,
    vaultId: string,
    opts?: { trash?: boolean },
  ): Promise<void> {
    await this.deleteEntries([relativePath], vaultId, opts);
  }

  /**
   * Deletes several files / folders in one round trip and reloads the tree
   * once (the Files panel's multi-select delete, bug-8). The main process
   * fires a single vault-change re-index for the whole batch; per-path
   * errors propagate to the caller like `deleteEntry`. Resolves to the
   * paths that could not be moved to the recycle bin and were deleted
   * permanently instead (no bin on their volume).
   */
  async deleteEntries(
    relativePaths: string[],
    vaultId: string,
    opts?: { trash?: boolean },
  ): Promise<string[]> {
    if (typeof window === 'undefined' || !window.dreyApi?.deleteVaultEntries) {
      return [];
    }
    const notTrashed = await window.dreyApi.deleteVaultEntries(relativePaths, vaultId, opts);
    await this.loadTree(vaultId);
    return notTrashed;
  }

  /**
   * Persists a pasted / dropped image into the note's vault and
   * returns the note-relative `attachments/<name>` path to put inside
   * `![](...)`. `noteRelPath` is the open document's vault-relative path
   * (`''` when nothing is open -> the vault root's `attachments/`). The
   * vault's tree is reloaded so the new `attachments/` folder shows. Throws
   * when there is no vault / no desktop bridge, so the caller can show a
   * "not saved" notice instead of a silent no-op.
   */
  async saveAsset(
    bytes: Uint8Array,
    ext: string,
    noteRelPath: string,
    vaultId: string | null,
  ): Promise<string> {
    if (typeof window === 'undefined' || typeof window.dreyApi?.saveVaultAsset !== 'function') {
      throw new Error('Saving images needs the desktop app.');
    }
    const rel = await window.dreyApi.saveVaultAsset(bytes, ext, noteRelPath, vaultId ?? undefined);
    if (vaultId !== null) {
      await this.loadTree(vaultId);
    }
    return rel;
  }

  /**
   * Same as {@link saveAsset}, but the stored file keeps (a sanitized form
   * of) `fileName` instead of a timestamp+hash name -- PDFs
   * stay recognisable documents in `attachments/`. Collisions get a
   * `-2`-style suffix main-side, so the returned path is always the one to
   * reference.
   */
  async saveNamedAsset(
    bytes: Uint8Array,
    fileName: string,
    noteRelPath: string,
    vaultId: string | null,
  ): Promise<string> {
    if (typeof window === 'undefined' || typeof window.dreyApi?.saveVaultAsset !== 'function') {
      throw new Error('Saving attachments needs the desktop app.');
    }
    const ext = fileName.toLowerCase().endsWith('.pdf')
      ? 'pdf'
      : (fileName.split('.').pop() ?? 'pdf').toLowerCase();
    const rel = await window.dreyApi.saveVaultAsset(
      bytes,
      ext,
      noteRelPath,
      vaultId ?? undefined,
      fileName,
    );
    if (vaultId !== null) {
      await this.loadTree(vaultId);
    }
    return rel;
  }

  /**
   * Reads a vault file's text -- the Files-panel drag of a text file
   * inlines its contents at the drop point. Throws when the
   * bridge is missing so the caller can show a notice.
   */
  async readTextFile(relativePath: string, vaultId?: string): Promise<string> {
    if (typeof window === 'undefined' || typeof window.dreyApi?.readVaultFile !== 'function') {
      throw new Error('Reading files needs the desktop app.');
    }
    return (await window.dreyApi.readVaultFile(relativePath, vaultId)).content;
  }

  /**
   * Downloads a web image dragged from a browser into the vault
   * and returns the note-relative `attachments/<name>` path. The tree is
   * reloaded. Rejects with a user-facing message (bad URL, not an image,
   * too large, unreachable).
   */
  async saveAssetFromUrl(url: string, noteRelPath: string, vaultId: string | null): Promise<string> {
    if (
      typeof window === 'undefined' ||
      typeof window.dreyApi?.saveVaultAssetFromUrl !== 'function'
    ) {
      throw new Error('Downloading images needs the desktop app.');
    }
    const rel = await window.dreyApi.saveVaultAssetFromUrl(url, noteRelPath, vaultId ?? undefined);
    if (vaultId !== null) {
      await this.loadTree(vaultId);
    }
    return rel;
  }
}
