import { ipcMain } from 'electron';
import * as os from 'node:os';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import { applySidecarOps, readSidecarOps, type AppliedOps } from '../../shared/review';
import { VaultManager } from '../vault-manager';

export interface ReviewHandlerDeps {
  vaultManager: VaultManager;
}

/** A note's MRSF review sidecar (ADR-0113): read, change it comment by comment, the owner's name. */
export function registerReviewHandlers({ vaultManager }: ReviewHandlerDeps): void {
  ipcMain.handle(
    IPC_CHANNELS.reviewRead,
    (_event, vaultId: string, notePath: string): Promise<string | null> =>
      vaultManager.readReviewSidecar(notePath, vaultId),
  );
  ipcMain.handle(
    IPC_CHANNELS.reviewChange,
    async (_event, vaultId: string, notePath: string, sent: unknown): Promise<AppliedOps> => {
      const ops = readSidecarOps(sent);
      let applied: AppliedOps = { text: null, missed: [] };
      await vaultManager.changeReviewSidecar(
        notePath,
        (text) => {
          applied = applySidecarOps(text, notePath, ops);
          return applied.text;
        },
        vaultId,
      );
      return applied;
    },
  );
  ipcMain.handle(IPC_CHANNELS.reviewAuthor, (): string => ownerName());
}

/** The OS account's name; the comment's `author` when the owner writes one. */
function ownerName(): string {
  try {
    return os.userInfo().username;
  } catch {
    return '';
  }
}
