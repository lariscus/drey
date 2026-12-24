import { ipcMain, type BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import type { NewWorkspaceRequest, WorkspacePatch } from '../../shared/ipc/workspace';
import type { WorkspaceManager } from '../workspace';

export interface WorkspaceHandlerDeps {
  workspaces: WorkspaceManager;
  getMainWindow: () => BrowserWindow | null;
  /** A registry-level change: the watcher re-targets, plugins re-read the vault list. */
  fullVaultRefresh: () => void;
  syncVaultWatcher: () => Promise<void>;
}

/**
 * `workspace:*` (ADR-0116, req-494): thin wrappers over `WorkspaceManager`.
 * Every call that changes which folders are registered announces a full
 * refresh, as a vault add/remove did.
 */
export function registerWorkspaceHandlers({ workspaces, getMainWindow, fullVaultRefresh, syncVaultWatcher }: WorkspaceHandlerDeps): void {
  // A clone's progress and end come from no call: pushed as they happen; a finished clone is a new folder.
  workspaces.onChange((sourcesChanged) => {
    if (sourcesChanged) {
      fullVaultRefresh();
      void syncVaultWatcher();
    }
    getMainWindow()?.webContents.send(IPC_CHANNELS.workspaceChanged, workspaces.state());
  });
  const changed = async <T>(result: T): Promise<T> => {
    fullVaultRefresh();
    await syncVaultWatcher();
    return result;
  };
  // The window starts over on this answer and takes no typing until it comes: it never waits for the watcher.
  const openChanged = <T>(result: T): T => {
    fullVaultRefresh();
    void syncVaultWatcher();
    return result;
  };
  ipcMain.handle(IPC_CHANNELS.workspaceGet, () => workspaces.state());
  ipcMain.handle(IPC_CHANNELS.workspaceCreate, async (_e, request: NewWorkspaceRequest) => changed(await workspaces.create(request)));
  ipcMain.handle(IPC_CHANNELS.workspaceOpenFolder, async (_e, mainFolder: string) => changed(await workspaces.openFolder(mainFolder)));
  ipcMain.handle(IPC_CHANNELS.workspaceUpdate, async (_e, id: string, patch: WorkspacePatch) => changed(workspaces.update(id, patch)));
  ipcMain.handle(IPC_CHANNELS.workspaceAddSource, async (_e, id: string, folder?: string, readOnly?: boolean) =>
    changed(await workspaces.addSource(id, folder, readOnly === true)),
  );
  ipcMain.handle(IPC_CHANNELS.workspaceSetReadOnly, async (_e, id: string, name: string, readOnly: boolean) =>
    changed(workspaces.setReadOnly(id, name, readOnly)),
  );
  ipcMain.handle(IPC_CHANNELS.workspaceRemoveSource, async (_e, id: string, name: string) => changed(workspaces.removeSource(id, name)));
  ipcMain.handle(IPC_CHANNELS.workspaceLocate, async (_e, id: string, vaultId: string) => changed(await workspaces.locate(id, vaultId)));
  ipcMain.handle(IPC_CHANNELS.workspaceSwitch, (_e, id: string) => {
    workspaces.switchTo(id);
    openChanged(undefined);
  });
  // D-175: the visible folders are the open workspace's. Forgetting another one changes the list
  // only, so no refresh round runs (it reloads every tree and every plugin's index).
  ipcMain.handle(IPC_CHANNELS.workspaceForget, (_e, id: string) => {
    const wasOpen = workspaces.state().activeId === id;
    const state = workspaces.forget(id);
    return wasOpen ? openChanged(state) : state;
  });
  ipcMain.handle(IPC_CHANNELS.workspacePickFolder, (_e, title: string) => workspaces.pickFolder(title));
  ipcMain.handle(IPC_CHANNELS.workspaceInspectFolder, (_e, folder: string) => workspaces.inspectFolder(folder));
  ipcMain.handle(IPC_CHANNELS.workspaceOpenDefinition, (_e, id: string) => workspaces.openDefinition(id));
  ipcMain.handle(IPC_CHANNELS.workspaceSetDefinitionIn, async (_e, id: string, where: string) => changed(workspaces.setDefinitionIn(id, where)));
  ipcMain.handle(IPC_CHANNELS.workspaceSetNewIn, (_e, folder: string) => workspaces.setNewWorkspacesIn(folder));
  ipcMain.handle(IPC_CHANNELS.workspaceSetNotes, async (_e, folder: string | null) => changed(workspaces.setNotesFolder(folder)));
  ipcMain.handle(IPC_CHANNELS.workspaceCheckRemote, (_e, url: string) => workspaces.checkRemote(url));
  ipcMain.handle(IPC_CHANNELS.workspaceCancelCheck, () => workspaces.cancelCheck());
  ipcMain.handle(IPC_CHANNELS.workspaceAddClone, async (_e, id: string, url: string) => changed(workspaces.addClone(id, url)));
  ipcMain.handle(IPC_CHANNELS.workspaceAddRemote, async (_e, id: string, name: string, url: string) => workspaces.addRemote(id, name, url));
  ipcMain.handle(IPC_CHANNELS.workspaceBranches, (_e, folderOrUrl: string) => workspaces.branches(folderOrUrl));
  ipcMain.handle(IPC_CHANNELS.workspaceSetBranch, (_e, id: string, name: string, branch: string) => workspaces.setBranch(id, name, branch));
  ipcMain.handle(IPC_CHANNELS.workspaceFirstCommit, async (_e, id: string, name: string) => changed(await workspaces.firstCommit(id, name)));
  ipcMain.handle(IPC_CHANNELS.workspaceClone, (_e, id: string, name: string) => workspaces.cloneSource(id, name));
  ipcMain.handle(IPC_CHANNELS.workspaceCloneMissing, (_e, id: string) => workspaces.cloneMissing(id));
  ipcMain.handle(IPC_CHANNELS.workspaceCancelClone, (_e, id: string, name: string) => workspaces.cancelClone(id, name));
}
