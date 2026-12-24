import type { SidecarOp } from '../../../shared/review';
import { COMMENTS_BACKUP_ID } from '../services/comments-backup-id';

/** Changes of one note's comments that are not in its comments file yet. */
export interface KeptOps {
  readonly vaultId: string;
  readonly path: string;
  readonly ops: readonly SidecarOp[];
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null;

/** The unwritten comments beside the session's unsaved texts, for the next start (a reload, a crash, an exit). */
export class OutboxStore {
  /** Whether the copy may hold something: only then is one written or removed again. */
  private filled = false;
  private last: Promise<boolean> = Promise.resolve(true);

  private get api() {
    return typeof window !== 'undefined' ? window.dreyApi : undefined;
  }

  /** What an earlier run left; an entry that does not read as one is left out. */
  async read(): Promise<KeptOps[]> {
    const kept = (await this.api?.readSessionBackup?.(COMMENTS_BACKUP_ID).catch(() => null)) ?? null;
    if (kept === null) {
      return [];
    }
    this.filled = true;
    const { readSidecarOps } = await import('../../../shared/review');
    const entryOf = (value: unknown): KeptOps[] => {
      try {
        const { vaultId, path, ops } = isRecord(value) ? value : {};
        return typeof vaultId === 'string' && typeof path === 'string' ? [{ vaultId, path, ops: readSidecarOps(ops) }] : [];
      } catch {
        return [];
      }
    };
    try {
      const stored: unknown = JSON.parse(kept.content);
      return Array.isArray(stored) ? stored.flatMap(entryOf) : [];
    } catch {
      return [];
    }
  }

  /** Keeps `entries` in place of what was kept. False: they are in this window only. */
  write(entries: readonly KeptOps[]): Promise<boolean> {
    if (entries.length === 0 && !this.filled) {
      return Promise.resolve(true);
    }
    this.filled = entries.length > 0;
    const text = JSON.stringify(entries);
    // One after the other: an older state never lands on a newer one.
    this.last = this.last.then(() => this.put(entries.length === 0 ? null : text));
    return this.last;
  }

  private async put(text: string | null): Promise<boolean> {
    const { api } = this;
    try {
      if (text === null) {
        await api?.deleteSessionBackups?.([COMMENTS_BACKUP_ID]);
        return true;
      }
      if (api?.writeSessionBackup === undefined) {
        return false;
      }
      await api.writeSessionBackup(COMMENTS_BACKUP_ID, text);
      return true;
    } catch {
      return false;
    }
  }
}
