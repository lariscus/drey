import { ipcMain } from 'electron';
import { OUTSIDE_VAULTS_HISTORY_ID } from '../../shared/external-open';
import { IPC_CHANNELS, NoteHistoryEntry, SessionBackup, SessionBackupMeta } from '../../shared/ipc-api';
import { NoteHistoryStore } from '../../packages/workspace/src/note-history/note-history-store';
import { allowKey, type ExternalFileGate } from '../external-open';
import { SessionBackupStore } from '../session';
import { VaultManager } from '../vault-manager';

export interface SessionHandlerDeps {
  sessionBackups: SessionBackupStore;
  noteHistory: NoteHistoryStore;
  vaultManager: VaultManager;
  externalFiles: Pick<ExternalFileGate, 'mayKeep' | 'admitKept' | 'serves'>;
}

/**
 * Session-history backup store IPC (ADR-0043). The layout / open-tab list
 * is persisted renderer-side in `localStorage`; these channels only carry
 * the buffer text that has no file on disk to reload from. The path of a
 * file outside the vaults is kept beside its text only when main itself
 * admitted it in this run, and admits it again in the next: the renderer
 * cannot name one. The same for the versions of such a file: they are
 * answered only while main serves the file itself.
 */
export function registerSessionHandlers({
  sessionBackups,
  noteHistory,
  vaultManager,
  externalFiles,
}: SessionHandlerDeps): void {
  /** Where a document's versions lie: under its vault, or the one index of files outside every vault; null for one main does not serve. */
  const place = (relativePath: string, vaultId?: string): { vaultId: string; relPath: string } | null => {
    if (vaultId !== OUTSIDE_VAULTS_HISTORY_ID) {
      return { vaultId: vaultManager.resolveVaultId(vaultId), relPath: relativePath };
    }
    return externalFiles.serves(relativePath) ? { vaultId, relPath: allowKey(relativePath) } : null;
  };

  /**
   * Copies whose id is in the list of tabs on disk. The window stores that list before it sends a text, but Chromium
   * keeps it in memory for some seconds, and a copy no list names is never given back. So the first text of a copy
   * has the list written at once.
   */
  const named = new Set<string>();

  // Local note history (ADR-0060) -- the read side and the one renderer
  // write: text that exists only in a tab.
  ipcMain.handle(
    IPC_CHANNELS.historyList,
    async (_e, relativePath: string, vaultId?: string): Promise<NoteHistoryEntry[]> => {
      const at = place(relativePath, vaultId);
      return at === null ? [] : noteHistory.list(at.vaultId, at.relPath);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.historyRead,
    async (_e, relativePath: string, entryId: string, vaultId?: string): Promise<string | null> => {
      const at = place(relativePath, vaultId);
      return at === null ? null : noteHistory.read(at.vaultId, at.relPath, entryId);
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.historyCapture,
    async (_e, relativePath: string, content: string, origin: string, vaultId?: string): Promise<boolean> => {
      const at = place(relativePath, vaultId);
      return at !== null && noteHistory.capture({ ...at, content, origin });
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.sessionWriteBackup,
    (event, id: string, content: string, meta?: SessionBackupMeta): Promise<void> => {
      if (!named.has(id)) {
        named.add(id);
        event.sender.session.flushStorageData();
      }
      const { external, base } = meta ?? {};
      const kept = external !== undefined && externalFiles.mayKeep(external) ? { external } : {};
      return sessionBackups.write(id, content, { ...(base === undefined ? {} : { base }), ...kept });
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.sessionReadBackup,
    async (_e, id: string): Promise<SessionBackup | null> => {
      const backup = await sessionBackups.read(id);
      named.add(id);
      if (backup?.external !== undefined) {
        externalFiles.admitKept(backup.external);
      }
      return backup;
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.sessionListBackups,
    (): Promise<string[]> => sessionBackups.list(),
  );
  ipcMain.handle(
    IPC_CHANNELS.sessionDeleteBackups,
    (_e, ids: string[]): Promise<void> => sessionBackups.delete(ids),
  );
}
