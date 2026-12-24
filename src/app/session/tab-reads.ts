import type { DreyApi, ExternalFileContent, SessionBackup, VaultFileContent } from '../../../shared/ipc-api';
import { isExternalTab, isTextTab, type SessionTab } from './session-snapshot';
import { copyOf } from './waiting-tabs';

/** What the parallel reads of a restore found for one tab. */
export interface TabReads {
  readonly backup: SessionBackup | null;
  readonly file: VaultFileContent | null;
  /** The file of a tab outside the vaults. */
  readonly outside: ExternalFileContent | null;
  /** Why `file` is not there though the tab has one. */
  readonly failure?: string;
}

export interface ReadTab {
  readonly tab: SessionTab;
  readonly pre: TabReads;
  /** Nothing is opened now: its folder does not give its files yet. */
  readonly waits: boolean;
}

interface Reader {
  readonly api: Pick<DreyApi, 'readSessionBackup' | 'readVaultFile' | 'readExternalFile'> | undefined;
  isReachable(vaultId: string | null): Promise<boolean>;
}

const NOTHING: TabReads = { backup: null, file: null, outside: null };

/**
 * Reads everything the tabs need, all at once: one round trip per tab in turn would be a visible tail.
 * `again`: the tabs have waited, so one with unsaved text goes on waiting where a start opens the text without its file.
 */
export async function readTabs(tabs: readonly SessionTab[], reader: Reader, again = false): Promise<ReadTab[]> {
  const reads = await Promise.all(tabs.map(async (tab) => ({ tab, pre: await readTab(tab, reader.api) })));
  const failed = new Set(reads.filter(({ pre }) => pre.failure !== undefined).map(({ tab }) => tab.vaultId));
  const away = new Set<string | null>();
  for (const vaultId of failed) {
    if (!(await reader.isReachable(vaultId))) {
      away.add(vaultId);
    }
  }
  // Another drive may have the letter now: only a folder that gave one of its files says that another is deleted.
  const known = new Set(reads.filter(({ pre }) => pre.file !== null).map(({ tab }) => tab.vaultId));
  const waits = ({ tab, pre }: { tab: SessionTab; pre: TabReads }): boolean => {
    if (pre.failure === undefined) {
      return false;
    }
    const isDeleted = /\bENOENT\b/.test(pre.failure) && known.has(tab.vaultId);
    return away.has(tab.vaultId) || (!isDeleted && (again || copyOf(tab) === undefined));
  };
  return reads.map((read) => ({ ...read, waits: waits(read) }));
}

async function readTab(tab: SessionTab, api: Reader['api']): Promise<TabReads> {
  // Only text reads anything; images, PDFs and the plugins' tabs load by themselves.
  if (api === undefined || (!isTextTab(tab) && !isExternalTab(tab))) {
    return NOTHING;
  }
  // Before the file: main opens an outside path only once it read the copy that names it.
  const backup = tab.backupId ? ((await api.readSessionBackup(tab.backupId).catch(() => null)) ?? null) : null;
  if (isExternalTab(tab)) {
    return { ...NOTHING, backup, outside: await Promise.resolve(api.readExternalFile?.(tab.path) ?? null).catch(() => null) };
  }
  if (!tab.onDisk) {
    return { ...NOTHING, backup };
  }
  try {
    const { otherEncoding, ...file } = await api.readVaultFile(tab.path, tab.vaultId ?? undefined);
    // A tab with unsaved text gets that text back and stays open to typing: main still refuses its save.
    return { ...NOTHING, backup, file: { ...file, ...(otherEncoding === true && backup === null ? { otherEncoding } : {}) } };
  } catch (error) {
    return { ...NOTHING, backup, failure: String(error) };
  }
}
