import { ipcMain } from 'electron';
import {
  IPC_CHANNELS,
  NoteSaveRequest,
  NoteSaveResult,
  RenameLinksPreview,
  RenameLinksRequest,
  RenameLinksOutcome,
  VaultFileContent,
  VaultFileEntry,
  VaultRegistration,
  VaultRenameFailure,
  VaultRenameOutcome,
} from '../../shared/ipc-api';
import { DailyNoteManager } from '../daily-note';
import { LinkRewriter, RenameCancelledError } from '../../shared/link-rewrite/rewriter';
import { RenameProgressRegistry } from '../rename-progress';
import { NoteManager } from '../note-manager';
import { PluginHost } from '../plugin-host';
import { ExternalVaultChanges } from '../vault-change-announcer';
import { VaultEntryInUseError } from '../vault-entry-in-use';
import { VaultManager } from '../vault-manager';

export interface VaultHandlerDeps {
  vaultManager: VaultManager;
  dailyNotes: DailyNoteManager;
  noteManager: NoteManager;
  pluginHost: PluginHost;
  /** Restarts the vault watcher to match the (possibly new) vault + config. */
  syncVaultWatcher: () => Promise<void>;
  /** One full external-change round: index rebuild + `vault:changed` push. */
  fullVaultRefresh: (force?: boolean) => void;
  /** The change round for named paths of one vault (plugins + renderer push). */
  announceVaultChange: (changes: ExternalVaultChanges) => void;
}

/**
 * Vault filesystem IPC: the vault registry (ADR-0051), the file trees,
 * read/write, asset saves, create/delete/rename/copy/duplicate, the native
 * save dialog, the daily-note content builder, and `note:save`.
 *
 * Every data op takes an optional trailing `vaultId` defaulting to the
 * active vault. Ops that move `.md` content in or out of the plugins'
 * index scope emit vault-change events scoped to that vault, so the
 * plugins rebuild and the renderer sees a consistent picture on its next
 * refresh; a registry mutation (add/remove/rename/set-active) runs the
 * all-vaults refresh round instead. External changes reach the same
 * machinery through the vault watcher / `vault:refresh` (ADR-0045).
 */
export function registerVaultHandlers({
  vaultManager,
  dailyNotes,
  noteManager,
  pluginHost,
  syncVaultWatcher,
  fullVaultRefresh,
  announceVaultChange,
}: VaultHandlerDeps): void {
  // A rename the OS refused because the entry is in use answers as a value
  // (D-172); every other failure still rejects.
  const orInUse = async <T>(run: () => Promise<T>): Promise<T | VaultRenameFailure> => {
    try {
      return await run();
    } catch (error) {
      if (error instanceof VaultEntryInUseError) {
        return error.toFailure();
      }
      throw error;
    }
  };
  // One round per mutation, scoped to the vault it touched (D-161): the
  // plugins re-sweep that vault alone, reading only the notes whose stamp
  // changed. A vault-less refresh stays the registry's round.
  const refreshVault = (vaultId: string | undefined): void => {
    pluginHost.emitVaultChange({ kind: 'refresh', vaultId: vaultManager.resolveVaultId(vaultId) });
  };
  // A move into another vault touches two indexes: every vault is read again.
  const announceRename = (from: { vaultId: string; path: string }, to: { vaultId: string; path: string }): void => {
    pluginHost.emitVaultChange({ kind: 'rename', ...to, from });
    if (from.vaultId !== to.vaultId) {
      fullVaultRefresh();
    }
  };

  ipcMain.handle(IPC_CHANNELS.vaultGetActive, (): string | null =>
    vaultManager.getActiveVaultPath(),
  );

  // --- Vault registry (ADR-0051) -----------------------------------------
  // Every mutation runs the FULL refresh round (all-vaults): the plugins
  // rebuild their indexes for the new registry and the renderer reloads
  // the registry + all trees via the payload-less `vault:changed` push.
  // This is also what fixes the old `vault:select` gap, where a switch
  // rebuilt main-side indexes but never pushed to the renderer.
  ipcMain.handle(IPC_CHANNELS.vaultList, () => vaultManager.listVaults());
  ipcMain.handle(IPC_CHANNELS.vaultGetActiveId, (): string | null =>
    vaultManager.getActiveVaultId(),
  );
  ipcMain.handle(IPC_CHANNELS.vaultAdd, async (): Promise<VaultRegistration | null> => {
    const added = await vaultManager.addVault();
    if (added !== null) {
      await syncVaultWatcher();
      fullVaultRefresh();
    }
    return added;
  });
  ipcMain.handle(IPC_CHANNELS.vaultRemove, async (_event, vaultId: string): Promise<void> => {
    vaultManager.removeVault(vaultId);
    await syncVaultWatcher();
    fullVaultRefresh();
  });
  ipcMain.handle(
    IPC_CHANNELS.vaultRenameVault,
    (_event, vaultId: string, name: string) => vaultManager.renameVault(vaultId, name),
  );
  ipcMain.handle(IPC_CHANNELS.vaultSetActive, async (_event, vaultId: string): Promise<void> => {
    vaultManager.setActiveVault(vaultId);
    await syncVaultWatcher();
    fullVaultRefresh();
  });
  ipcMain.handle(IPC_CHANNELS.vaultRevealFolder, (_event, vaultId: string): void => {
    vaultManager.revealVaultFolder(vaultId);
  });
  ipcMain.handle(IPC_CHANNELS.vaultRevealPath, (_event, relativePath: string, vaultId: string): void => {
    vaultManager.revealPath(relativePath, vaultId);
  });
  ipcMain.handle(
    IPC_CHANNELS.vaultOpenInTerminal,
    async (_event, dirRelativePath: string, vaultId: string): Promise<void> => {
      await vaultManager.openTerminalIn(dirRelativePath, vaultId);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultOpenExternally,
    async (_event, relativePath: string, vaultId?: string): Promise<void> => {
      await vaultManager.openExternally(relativePath, vaultId);
    },
  );

  // --- Filesystem ops -----------------------------------------------------
  // The manual refresh (Files panel button / ADR-0045): one full round in
  // main -- index rebuild plus the renderer push -- instead of the old
  // tree-only pull that left the tag/task indexes stale. Awaits plugin
  // activation first (milestone 61): the renderer fires this from its
  // VaultService constructor while main may still be activating plugins;
  // without the gate the round would land on unregistered vault hooks and
  // the boot would come up with empty indexes.
  ipcMain.handle(IPC_CHANNELS.vaultRefresh, async (_event, force?: boolean): Promise<void> => {
    await pluginHost.activationDone();
    fullVaultRefresh(force === true);
  });
  ipcMain.handle(
    IPC_CHANNELS.vaultListFiles,
    (_event, vaultId?: string): Promise<VaultFileEntry[]> => vaultManager.listFiles(vaultId),
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultReadFile,
    (_event, relativePath: string, vaultId?: string): Promise<VaultFileContent> =>
      vaultManager.readFile(relativePath, vaultId),
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultReadFileIfPresent,
    (_event, relativePath: string, vaultId?: string): Promise<VaultFileContent | null> =>
      vaultManager.readFileIfPresent(relativePath, vaultId),
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultWriteFile,
    async (
      _event,
      relativePath: string,
      content: string,
      vaultId?: string,
      opts?: { announce?: boolean; baseModifiedMs?: number },
    ): Promise<number> => {
      const resolvedVaultId = vaultManager.resolveVaultId(vaultId);
      const modifiedMs = await vaultManager.writeFile(relativePath, content, resolvedVaultId, {
        origin: 'app',
        ...(opts?.baseModifiedMs === undefined ? {} : { baseModifiedMs: opts.baseModifiedMs, mustExist: true }),
      });
      if (opts?.announce === true) {
        // The caller asked for the whole round (milestone 64): plugins AND
        // the renderer push, so the tree and open views follow the write.
        announceVaultChange({
          vaultId: resolvedVaultId,
          changedPaths: [relativePath],
          deletedPaths: [],
        });
        return modifiedMs;
      }
      // A raw write bypasses the note:save pipeline — tell plugins directly.
      pluginHost.emitVaultChange({ kind: 'write', path: relativePath, vaultId: resolvedVaultId });
      return modifiedMs;
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultReadBinary,
    (_event, relativePath: string, vaultId?: string): Promise<Uint8Array> =>
      vaultManager.readBinaryFile(relativePath, vaultId),
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultWriteBinary,
    async (
      _event,
      relativePath: string,
      bytes: Uint8Array,
      vaultId?: string,
      opts?: { announce?: boolean; replaces?: Uint8Array },
    ): Promise<number> => {
      const resolvedVaultId = vaultManager.resolveVaultId(vaultId);
      const modifiedMs = await vaultManager.writeBinaryFile(relativePath, bytes, resolvedVaultId, opts?.replaces === undefined ? {} : { replaces: opts.replaces });
      if (opts?.announce === true) {
        announceVaultChange({
          vaultId: resolvedVaultId,
          changedPaths: [relativePath],
          deletedPaths: [],
        });
      }
      return modifiedMs;
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultSaveAsset,
    (
      _event,
      bytes: Uint8Array,
      ext: string,
      noteRelPath: string,
      vaultId?: string,
      preferredName?: string,
    ): Promise<string> => vaultManager.saveAsset(bytes, ext, noteRelPath, vaultId, preferredName),
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultSaveAssetFromUrl,
    (_event, url: string, noteRelPath: string, vaultId?: string): Promise<string> =>
      vaultManager.saveAssetFromUrl(url, noteRelPath, vaultId),
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultCreateFile,
    async (_event, relativePath: string, vaultId?: string): Promise<string> => {
      const resolvedVaultId = vaultManager.resolveVaultId(vaultId);
      const path = await vaultManager.createFile(relativePath, resolvedVaultId);
      // Notes may already link to it, so the indexes have to know it before its first save.
      if (path.toLowerCase().endsWith('.md')) {
        pluginHost.emitVaultChange({ kind: 'write', path, vaultId: resolvedVaultId });
      }
      return path;
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultCreateDirectory,
    (_event, relativePath: string, vaultId?: string): Promise<string> =>
      vaultManager.createDirectory(relativePath, vaultId),
  );
  // Delete (multi-select, bug-8): one round trip, one re-index for the whole
  // batch. Missing targets are not errors, so overlapping paths (a folder
  // and a file inside it) just work. Resolves to the paths that fell back
  // to a permanent delete (no recycle bin on their volume) -- empty when
  // everything was trashed or `trash: false` was asked for anyway. No file
  // watcher -- the tag / task indexes would otherwise still list entries
  // from the deleted files until the next full rebuild.
  ipcMain.handle(
    IPC_CHANNELS.vaultDeleteMany,
    async (
      _event,
      relativePaths: string[],
      vaultId?: string,
      opts?: { trash?: boolean },
    ): Promise<string[]> => {
      const notTrashed: string[] = [];
      for (const relativePath of relativePaths) {
        const result = await vaultManager.deleteEntry(relativePath, vaultId, opts);
        // By its path too: a plugin that keeps something for a note lets it go with the note.
        pluginHost.emitVaultChange({ kind: 'delete', path: relativePath, vaultId: vaultManager.resolveVaultId(vaultId) });
        if (opts?.trash !== false && !result.trashed) {
          notTrashed.push(relativePath);
        }
      }
      refreshVault(vaultId);
      return notTrashed;
    },
  );
  // Rename / copy / duplicate can move `.md` content in or out of the
  // indexes' scope, so each re-sweeps its vault (same reason as
  // `vault:delete-many`): one scoped event, one round. A cross-vault move
  // touches two indexes -- the all-vaults round covers it.
  ipcMain.handle(
    IPC_CHANNELS.vaultRename,
    async (
      _event,
      fromRel: string,
      toRel: string,
      fromVaultId?: string,
      toVaultId?: string,
    ): Promise<VaultRenameOutcome> =>
      orInUse(async () => {
        const resolvedFrom = vaultManager.resolveVaultId(fromVaultId);
        const resolvedTo = vaultManager.resolveVaultId(toVaultId ?? fromVaultId);
        const next = await vaultManager.renameEntry(fromRel, toRel, resolvedFrom, resolvedTo);
        announceRename({ vaultId: resolvedFrom, path: fromRel }, { vaultId: resolvedTo, path: next });
        return { ok: true, path: next };
      }),
  );
  // The rename that keeps links intact (milestone 59, ADR-0059). The index
  // round is the plain rename's; the renderer re-reads the rewritten notes'
  // clean tabs itself, AFTER it has re-keyed them to the new paths.
  const linkRewriter = new LinkRewriter(vaultManager);
  const resolveRenameRequest = (request: RenameLinksRequest): RenameLinksRequest => {
    const fromVaultId = vaultManager.resolveVaultId(request.fromVaultId);
    return {
      ...request,
      fromVaultId,
      toVaultId: vaultManager.resolveVaultId(request.toVaultId ?? fromVaultId),
      buffers: Array.isArray(request.buffers) ? request.buffers : [],
    };
  };
  // req-792: each link-keeping rename reports how far it is to the window
  // that asked, and can be cancelled until it starts to write.
  const renameOps = new RenameProgressRegistry();
  const watchRename = (event: Electron.IpcMainInvokeEvent, request: RenameLinksRequest) =>
    renameOps.watch(event.sender.id, request.opId, (progress) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send(IPC_CHANNELS.vaultRenameProgress, progress);
      }
    });
  ipcMain.handle(IPC_CHANNELS.vaultRenameCancel, (event, opId: string): void => renameOps.cancel(event.sender.id, opId));
  ipcMain.handle(
    IPC_CHANNELS.vaultRenamePreview,
    async (event, request: RenameLinksRequest): Promise<RenameLinksPreview> => {
      try {
        return await linkRewriter.preview(resolveRenameRequest(request), watchRename(event, request));
      } catch (error) {
        if (error instanceof RenameCancelledError) {
          return { files: [], assets: [], cancelled: true };
        }
        throw error;
      } finally {
        renameOps.end(event.sender.id, request.opId);
      }
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultRenameWithLinks,
    (event, request: RenameLinksRequest): Promise<RenameLinksOutcome> =>
      orInUse(async () => {
        const resolved = resolveRenameRequest(request);
        let result;
        try {
          result = await linkRewriter.apply(resolved, watchRename(event, request));
        } catch (error) {
          if (error instanceof RenameCancelledError) {
            return { ok: false, reason: 'cancelled' } as const;
          }
          throw error;
        } finally {
          renameOps.end(event.sender.id, request.opId);
        }
        announceRename({ vaultId: resolved.fromVaultId!, path: result.from ?? resolved.fromRel }, { vaultId: resolved.toVaultId!, path: result.path });
        return { ok: true, result };
      }),
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultCopy,
    async (
      _event,
      srcRel: string,
      destDirRel: string,
      srcVaultId?: string,
      destVaultId?: string,
    ): Promise<string> => {
      const resolvedFrom = vaultManager.resolveVaultId(srcVaultId);
      const resolvedTo = vaultManager.resolveVaultId(destVaultId ?? srcVaultId);
      const next = await vaultManager.copyEntry(srcRel, destDirRel, resolvedFrom, resolvedTo);
      if (resolvedFrom === resolvedTo) {
        refreshVault(resolvedTo);
      } else {
        fullVaultRefresh();
      }
      return next;
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultDuplicate,
    async (_event, srcRel: string, vaultId?: string): Promise<string> => {
      const next = await vaultManager.duplicateEntry(srcRel, vaultId);
      refreshVault(vaultId);
      return next;
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.vaultPickSavePath,
    (_event, suggestedName: string, vaultId?: string): Promise<string | null> =>
      vaultManager.pickSavePath(suggestedName, vaultId),
  );
  ipcMain.handle(IPC_CHANNELS.dailyBuildContent, (_event, date: string): Promise<string> =>
    dailyNotes.noteContentFor(date),
  );
  ipcMain.handle(
    IPC_CHANNELS.noteSave,
    (_event, request: NoteSaveRequest): Promise<NoteSaveResult> => noteManager.saveNote(request),
  );
}
