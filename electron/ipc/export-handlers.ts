import { BrowserWindow, ipcMain } from 'electron';
import { IPC_CHANNELS, PdfExportRequest } from '../../shared/ipc-api';
import { exportNoteToPdf } from '../pdf-export';
import { VaultManager } from '../vault-manager';

/** The read point's verdict on one note (`judgeRead`). */
export type JudgeNote = (path: string, opts: { readonly vaultId: string; readonly mayReadPrivate: boolean }) => Promise<{ readonly closed: string | null }>;

/**
 * Note-export IPC: the "Export as PDF…" flow shared by the editor `⋯`
 * menu, the tab context menu and the Files panel row. Dialog parenting and
 * vault resolution live in `electron/pdf-export.ts`; this is the bridge.
 * With it what the maps of a note ask: whether the note is open to every model.
 */
export function registerExportHandlers(
  getMainWindow: () => BrowserWindow | null,
  vaultManager: VaultManager,
  judge: JudgeNote,
): void {
  ipcMain.handle(
    IPC_CHANNELS.isOpenToModels,
    async (_event, path: unknown, vaultId: unknown): Promise<boolean> =>
      typeof path === 'string' && typeof vaultId === 'string' && (await judge(path, { vaultId, mayReadPrivate: false })).closed === null,
  );
  ipcMain.handle(
    IPC_CHANNELS.exportNotePdf,
    (_event, request: PdfExportRequest): Promise<string | null> =>
      exportNoteToPdf({ vaultManager, getParentWindow: getMainWindow }, request),
  );
}
