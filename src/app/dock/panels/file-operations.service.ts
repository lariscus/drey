import { Injectable, inject } from '@angular/core';
import { docKey, EditorService } from '../../services/editor.service';
import { holdsUnsavedText } from '../../services/open-doc';
import { writeUnsavedInto, type CopyEnd } from './unsaved-copy';
import { ShownMapsService } from '../../services/shown-maps.service';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { PanelClipEntry, VaultService, clipAfterDelete, clipAfterRelocate, withoutNested } from '../../vault';
import { LinkUpdateService } from '../../link-update';
import { I18nService } from '../../i18n';
import { ToastService } from '../../states';
import { SystemClipboardOutcome, VaultFileEntry, VaultStatus } from '../../../../shared/ipc-api';
import { TreeTarget, isInvalidEntryName, parentDir } from './files-tree';

/**
 * What the Files panel does TO the vaults: create, rename, move, copy,
 * delete, and the vault registry actions. Each operation carries its own
 * confirmation, keeps open tabs and the panel clipboard in step, and shows
 * a failure in the in-renderer message dialog (the native one breaks
 * keyboard focus on Windows, electron#41602) -- none of them throws.
 *
 * It knows nothing about the tree's view state; where the panel has to
 * react (reveal a destination, drop a stale selection) the operation says
 * so through its return value.
 */
@Injectable({ providedIn: 'root' })
export class FileOperationsService {
  private readonly vault = inject(VaultService);
  private readonly editor = inject(EditorService);
  private readonly shownMaps = inject(ShownMapsService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly linkUpdate = inject(LinkUpdateService);
  private readonly toasts = inject(ToastService);
  private readonly i18n = inject(I18nService);

  /** Registers another vault via the native folder picker. */
  addVault(): Promise<boolean> {
    return this.guarded(() => this.vault.addVault());
  }

  /** Makes this vault the target for daily notes, capture, chats, new notes. */
  setActiveVault(vaultId: string): Promise<boolean> {
    return this.guarded(() => this.vault.setActiveVault(vaultId));
  }

  /** Changes a vault's display name; an empty name changes nothing. */
  async renameVault(vaultId: string, rawName: string): Promise<void> {
    const name = rawName.trim();
    if (!name) {
      return;
    }
    await this.guarded(() => this.vault.renameVault(vaultId, name));
  }

  revealVault(vaultId: string): Promise<boolean> {
    return this.guarded(() => this.vault.revealVaultFolder(vaultId));
  }

  /**
   * Registry-only removal: the folder and its files stay on disk. Open tabs
   * of this vault close first -- clean ones silently, each dirty one
   * through its own prompt; a cancelled prompt aborts the removal.
   */
  async removeVault(vault: VaultStatus): Promise<void> {
    const tabs = this.editor.openDocs().filter((d) => d.vaultId === vault.id);
    const removeConfirmed = await this.dialogs.confirm({
      title: 'Remove folder',
      message:
        `Remove folder "${vault.name}" from the list? Its files stay on disk.` +
        (tabs.length > 0 ? ` ${tabs.length} open tab(s) will be closed.` : ''),
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!removeConfirmed) {
      return;
    }
    for (const doc of tabs) {
      if (!(await this.editor.closeTab(doc.key))) {
        return; // a dirty-tab prompt was cancelled -- keep the vault
      }
    }
    await this.guarded(() => this.vault.removeVault(vault.id));
  }

  /** Opens a file the ordinary way: it replaces the focused pane's clean tab. */
  open(vaultId: string, relativePath: string): void {
    void this.editor.openFile(relativePath, vaultId);
  }

  /** Opens a file pinned, so the next plain open does not replace it. */
  openPinned(vaultId: string, relativePath: string): void {
    void this.editor.openFile(relativePath, vaultId, { pinned: true });
  }

  /** Opens every *file* among `targets`; folders are skipped. */
  openAll(targets: readonly TreeTarget[]): void {
    let first = true;
    for (const target of targets) {
      if (target.entry.type === 'file') {
        // Only the first open replaces the focused clean tab (`openFile`'s
        // default); the rest must open alongside it, not close each other.
        void this.editor.openFile(target.entry.relativePath, target.vaultId, {
          keepFocused: !first,
        });
        first = false;
      }
    }
  }

  /** Reveals the file/folder in the OS file manager (selected in its parent). */
  reveal(vaultId: string, relativePath: string): Promise<boolean> {
    return this.guarded(() => this.vault.revealPath(relativePath, vaultId));
  }

  /** Opens the OS terminal in a vault folder. */
  openInTerminal(vaultId: string, dir: string): Promise<boolean> {
    return this.guarded(() => this.vault.openInTerminal(dir, vaultId));
  }

  /**
   * Marks `targets` for a later `paste` and puts the same entries on the
   * system clipboard as a file list, so a paste in Explorer copies them
   * (req-765). The in-app mark stands whatever the system clipboard does;
   * a refusal or failure there is shown, a platform without a file-list
   * clipboard stays silent.
   */
  async copy(targets: readonly TreeTarget[]): Promise<void> {
    const clip = withoutNested(
      targets.map((t) => ({ vaultId: t.vaultId, path: t.entry.relativePath, name: t.entry.name })),
    );
    if (clip.length === 0) {
      return;
    }
    this.vault.clipboard.set(clip);
    const outcome = await this.vault.copyToSystemClipboard(
      clip.map((e) => ({ vaultId: e.vaultId, relativePath: e.path })),
    );
    const problem = this.systemClipboardProblem(outcome);
    if (problem !== null) {
      await this.dialogs.message({ message: problem });
    }
  }

  /** The sentence for a system clipboard that did not take the copy, `null` when there is nothing to say. */
  private systemClipboardProblem(outcome: SystemClipboardOutcome): string | null {
    switch (outcome.kind) {
      case 'refused':
        return this.i18n.t('files.system_clipboard.refused', { path: outcome.relativePath, reason: outcome.reason });
      case 'failed':
        return this.i18n.t('files.system_clipboard.failed', { message: outcome.message });
      default:
        return null;
    }
  }

  /**
   * Copies every marked entry into `dir` of `vaultId`, one after the
   * other; a refused or failed entry is shown and the rest still copy.
   * True when at least one copy was made.
   */
  async paste(vaultId: string, dir: string): Promise<boolean> {
    let copied = false;
    for (const clip of this.vault.clipboard()) {
      if (await this.pasteOne(clip, vaultId, dir)) {
        copied = true;
      }
    }
    return copied;
  }

  private async pasteOne(clip: PanelClipEntry, vaultId: string, dir: string): Promise<boolean> {
    return this.copied(clip, vaultId, () => this.vault.copyEntry(clip.path, dir, clip.vaultId, vaultId));
  }

  async duplicate(vaultId: string, relativePath: string): Promise<boolean> {
    return this.copied({ vaultId, path: relativePath }, vaultId, () => this.vault.duplicateEntry(relativePath, vaultId));
  }

  /** Runs `copy`, which answers the new path, and gives the copy the unsaved text of the open tabs. */
  private copied(from: CopyEnd, vaultId: string, copy: () => Promise<string>): Promise<boolean> {
    return this.guarded(async () => {
      const path = await copy();
      await writeUnsavedInto(this.editor.docsUnder(from.vaultId, from.path), from, { vaultId, path });
    });
  }

  /** "Export as PDF…" on a .md file: an open tab's text, unsaved edits included, else the file. */
  exportPdf(vaultId: string, relativePath: string): Promise<boolean> {
    const doc = this.editor.docFor(docKey(vaultId, relativePath));
    const content = doc?.kind === 'text' ? doc.bufferContent : undefined;
    const maps = doc?.kind === 'text' ? this.shownMaps.of(doc) : [];
    return this.guarded(() => this.vault.exportPdf(relativePath, vaultId, content, maps));
  }

  /**
   * Creates a file (opened afterwards; `.md` when the name has no
   * extension) or a folder in `dir`. An empty name does nothing.
   */
  async create(
    kind: 'file' | 'directory',
    vaultId: string,
    dir: string,
    rawName: string,
  ): Promise<void> {
    const name = rawName.trim();
    if (!name) {
      return;
    }
    if (isInvalidEntryName(name)) {
      void this.dialogs.message({ message: `Invalid name: ${name}` });
      return;
    }
    const finalName = kind === 'file' && !name.includes('.') ? `${name}.md` : name;
    const relativePath = dir ? `${dir}/${finalName}` : finalName;
    await this.guarded(async () => {
      await this.vault.createEntry(kind, relativePath, vaultId);
      if (kind === 'file') {
        await this.editor.openFile(relativePath, vaultId);
      }
    });
  }

  /**
   * Renames an entry in place. Links and attachments follow (milestone 59;
   * the user may cancel there), and so does the panel clipboard. An empty
   * or unchanged name does nothing.
   */
  async rename(vaultId: string, entry: VaultFileEntry, rawName: string): Promise<void> {
    const nextName = rawName.trim();
    if (!nextName || nextName === entry.name) {
      return;
    }
    if (isInvalidEntryName(nextName)) {
      void this.dialogs.message({ message: `Invalid name: ${nextName}` });
      return;
    }
    const parent = parentDir(entry.relativePath);
    const toPath = parent ? `${parent}/${nextName}` : nextName;
    await this.relocate({ fromVaultId: vaultId, fromRel: entry.relativePath, toVaultId: vaultId, toRel: toPath });
  }

  /**
   * Moves an entry into `destDir` (req-23), possibly of ANOTHER vault
   * (ADR-0051: copy + delete in main, the assistant sidecar travels along).
   * Open tabs are re-pointed keeping unsaved buffers. True when the entry
   * moved -- false when the user cancelled the link update or it failed.
   */
  async move(fromVaultId: string, fromRel: string, toVaultId: string, destDir: string, undoable = true): Promise<boolean> {
    const name = fromRel.slice(fromRel.lastIndexOf('/') + 1);
    const toRel = destDir ? `${destDir}/${name}` : name;
    const moved = await this.relocate({ fromVaultId, fromRel, toVaultId, toRel });
    if (moved && undoable) {
      // Done, nothing to decide: a toast, and Undo moves it back (req-413).
      const place = destDir.slice(destDir.lastIndexOf('/') + 1);
      this.toasts.show({
        text: place === '' ? this.i18n.t('files.moved_root') : this.i18n.t('files.moved', { place }),
        action: {
          label: this.i18n.t('common.undo'),
          run: () => void this.move(toVaultId, toRel, fromVaultId, parentDir(fromRel), false),
        },
      });
    }
    return moved;
  }

  /**
   * One `confirm`, per-path tab/clipboard cleanup, one batched IPC delete
   * PER VAULT (a selection can span vaults since ADR-0051). True once the
   * user confirmed -- the panel then drops its selection, also when the
   * delete itself failed.
   */
  async deleteEntries(targets: readonly TreeTarget[]): Promise<boolean> {
    if (targets.length === 0) {
      return false;
    }
    const byVault = new Map<string, string[]>();
    for (const target of targets) {
      const list = byVault.get(target.vaultId) ?? [];
      list.push(target.entry.relativePath);
      byVault.set(target.vaultId, list);
    }
    const what =
      targets.length === 1
        ? targets[0].entry.type === 'directory'
          ? 'folder'
          : 'file'
        : `${targets.length} items`;
    const names = targets.map((t) => `"${t.entry.relativePath}"`).join(', ');
    const deleteConfirmed = await this.dialogs.confirm({
      title: `Delete ${what}`,
      message: `${names} will be moved to the recycle bin.${this.unsavedUnder(targets)}`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!deleteConfirmed) {
      return false;
    }
    const notTrashed: string[] = [];
    const failures: string[] = [];
    // A vault that fails (its drive is gone) does not keep the others from what was confirmed.
    for (const [vaultId, paths] of byVault) {
      try {
        await this.deleteInVault(vaultId, paths, notTrashed);
      } catch (err) {
        failures.push(err instanceof Error ? err.message : String(err));
      }
    }
    if (notTrashed.length > 0) {
      // The volume has no recycle bin (network share, some removable
      // drives): the delete stood, but permanently -- say so.
      await this.dialogs.message({
        title: 'Deleted permanently',
        message:
          notTrashed.length === 1
            ? `"${notTrashed[0]}" could not be moved to the recycle bin and was deleted permanently.`
            : `${notTrashed.length} items could not be moved to the recycle bin and were deleted permanently.`,
      });
    }
    if (failures.length > 0) {
      void this.dialogs.message({ message: failures.join('\n') });
    }
    return true;
  }

  private async deleteInVault(vaultId: string, paths: string[], notTrashed: string[]): Promise<void> {
    await this.editor.deleteWithTabs(vaultId, paths, async () => {
      notTrashed.push(...(await this.vault.deleteEntries(paths, vaultId)));
    });
    for (const path of paths) {
      this.vault.clipboard.update((clip) => clipAfterDelete(clip, vaultId, path));
    }
  }

  /** What the delete question adds about open notes with unsaved changes: the recycle bin only gets what was saved. */
  private unsavedUnder(targets: readonly TreeTarget[]): string {
    const docs = targets.flatMap((target) => this.editor.docsUnder(target.vaultId, target.entry.relativePath)).filter(holdsUnsavedText);
    const files = [...new Set(docs.map((doc) => `"${doc.path}"`))].join(', ');
    return files === '' ? '' : ` ${this.i18n.t('files.delete.unsaved', { files })}`;
  }

  /**
   * The shared half of rename and move: the link-aware rename, then the clipboard follows.
   */
  private async relocate(follow: { fromVaultId: string; fromRel: string; toVaultId: string; toRel: string }): Promise<boolean> {
    let relocated = false;
    await this.guarded(async () => {
      // null = the user cancelled the link-update dialog.
      if (
        (await this.linkUpdate.rename(
          follow.fromVaultId,
          follow.fromRel,
          follow.toVaultId,
          follow.toRel,
        )) === null
      ) {
        return;
      }
      this.followClipboard(follow, follow.toRel);
      relocated = true;
    });
    return relocated;
  }

  /** Marked entries at or under a relocated entry follow it to `toRel`. */
  private followClipboard(follow: { fromVaultId: string; fromRel: string; toVaultId: string }, toRel: string): void {
    this.vault.clipboard.update((clip) =>
      clipAfterRelocate(clip, { vaultId: follow.fromVaultId, path: follow.fromRel }, { vaultId: follow.toVaultId, path: toRel }),
    );
  }

  /** Runs one operation; a failure is shown, not thrown. False when it failed. */
  private async guarded(run: () => Promise<unknown>): Promise<boolean> {
    try {
      await run();
      return true;
    } catch (err) {
      void this.dialogs.message({ message: err instanceof Error ? err.message : String(err) });
      return false;
    }
  }
}
