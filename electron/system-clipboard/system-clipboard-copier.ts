import type { SystemClipboardOutcome, VaultEntryRef } from '../../shared/ipc-api';
import type { CopyableEntry } from '../vault-manager';
import type { FileListClipboard } from './file-list-clipboard';

/** Resolves a vault entry to its absolute path, or says why it may not be copied (the vault manager). */
export interface CopyableEntryResolver {
  resolveCopyableEntry(relativePath: string, vaultId: string): CopyableEntry;
}

/**
 * The Files panel's copy to the system clipboard (req-765): every entry
 * resolved and checked by the vault manager first, then one write of the
 * whole list. One refused entry refuses the list — the clipboard keeps
 * what it held. Never rejects.
 */
export class SystemClipboardCopier {
  constructor(
    private readonly resolver: CopyableEntryResolver,
    private readonly clipboard: FileListClipboard,
  ) {}

  async copy(entries: readonly VaultEntryRef[]): Promise<SystemClipboardOutcome> {
    if (!this.clipboard.supported) {
      return { kind: 'unsupported' };
    }
    const absolutePaths: string[] = [];
    for (const entry of entries) {
      const resolved = this.resolver.resolveCopyableEntry(entry.relativePath, entry.vaultId);
      if (resolved.kind === 'refused') {
        return { kind: 'refused', vaultId: entry.vaultId, relativePath: entry.relativePath, reason: resolved.reason };
      }
      if (!absolutePaths.includes(resolved.absolutePath)) {
        absolutePaths.push(resolved.absolutePath);
      }
    }
    if (absolutePaths.length === 0) {
      return { kind: 'written', count: 0 };
    }
    try {
      await this.clipboard.writeFileList(absolutePaths);
    } catch (err) {
      return { kind: 'failed', message: err instanceof Error ? err.message : String(err) };
    }
    return { kind: 'written', count: absolutePaths.length };
  }
}
