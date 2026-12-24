import { ipcMain } from 'electron';
import { IPC_CHANNELS, SystemClipboardOutcome, VaultEntryRef } from '../../shared/ipc-api';
import type { SystemClipboardCopier } from '../system-clipboard';

export interface ClipboardHandlerDeps {
  systemClipboard: SystemClipboardCopier;
}

/** The entries of the request, or `null` when the payload is not a list of `{ vaultId, relativePath }`. */
export function parseEntryRefs(raw: unknown): VaultEntryRef[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const entries: VaultEntryRef[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item !== 'object' || item === null) {
      return null;
    }
    const { vaultId, relativePath } = item as Record<string, unknown>;
    if (typeof vaultId !== 'string' || typeof relativePath !== 'string') {
      return null;
    }
    entries.push({ vaultId, relativePath });
  }
  return entries;
}

/** System clipboard IPC (req-765): the Files panel's copy as a file list. */
export function registerClipboardHandlers({ systemClipboard }: ClipboardHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.clipboardCopyEntries, (_event, raw: unknown): Promise<SystemClipboardOutcome> => {
    const entries = parseEntryRefs(raw);
    if (entries === null) {
      return Promise.resolve({ kind: 'failed', message: 'bad request' });
    }
    return systemClipboard.copy(entries);
  });
}
