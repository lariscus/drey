/** The copies of unsaved text a window leaves for its next start (ADR-0043), as they cross IPC. */

/** The state of the file a tab's unsaved text was typed over: its time and its text (`\n` lines). */
export interface SessionBackupBase {
  readonly modifiedMs: number;
  readonly content: string;
}

export interface SessionBackupMeta {
  readonly base?: SessionBackupBase;
  /** The absolute path of a file outside every vault: main lets the next run open it again. */
  readonly external?: string;
}

export interface SessionBackup extends SessionBackupMeta {
  readonly content: string;
  /** When the copy was written: what a copy without a `base` (from an older Drey) is judged by. */
  readonly savedMs: number;
}
