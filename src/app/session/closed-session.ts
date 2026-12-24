import type { DreyApi } from '../../../shared/ipc-api';
import { backupsNamedIn } from '../workspace';
import { isBrokenList } from './stored-session';

type BackupApi = Partial<Pick<DreyApi, 'listSessionBackups'>>;

/** The unsaved texts the session stored under `key` still names, for a workspace that is not open. A list of the copies that fails counts as all there. */
export async function unsavedIn(key: string, api: BackupApi | null): Promise<string[]> {
  const named = backupsNamedIn(localStorage.getItem(key) ?? '');
  if (named.length === 0 || api?.listSessionBackups === undefined) {
    return named;
  }
  const there = await api.listSessionBackups().catch(() => named);
  return named.filter((id) => there.includes(id));
}

/** The list under `key` lets go of texts that are another list's; a damaged one stays as it is. */
export function giveUpIn(key: string, ids: readonly string[]): void {
  const raw = localStorage.getItem(key);
  if (!isBrokenList(raw) && backupsNamedIn(raw ?? '').some((id) => ids.includes(id))) {
    dropUnsavedIn(key, ids);
  }
}

/** The owner gave these texts up: their tabs leave the stored session. */
export function dropUnsavedIn(key: string, ids: readonly string[]): void {
  const raw = localStorage.getItem(key);
  if (raw === null || ids.length === 0) {
    return;
  }
  const stored = isBrokenList(raw) ? null : (JSON.parse(raw) as { tabs?: unknown });
  if (stored === null || !Array.isArray(stored.tabs)) {
    localStorage.removeItem(key);
  } else {
    const names = (tab: unknown): boolean => ids.includes(String((tab as { backupId?: unknown } | null)?.backupId));
    localStorage.setItem(key, JSON.stringify({ ...stored, tabs: stored.tabs.filter((tab) => !names(tab)) }));
  }
}
