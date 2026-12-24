import { appendFileSync } from 'node:fs';
import type { SpawnedShell } from './pty-host-client';

/** The variable the e2e fixture sets to the file a launch records its shells in (D-335). */
export const SHELL_RECORD_ENV = 'DREY_TERMINAL_SHELL_RECORD';

/** One line of the record: what the suite's sweep needs to prove a leftover process is this launch's. */
export interface ShellRecordLine {
  readonly pid: number;
  readonly hostPid: number;
  readonly file: string;
  /** `Date.now()` when the spawn was answered; the process was created shortly before. */
  readonly startedAt: number;
  /** When the spawn was asked for and the host started (D-334); the suite's sweep does not need them. */
  readonly requestedAt?: number;
  readonly hostStartedAt?: number;
}

/** One JSON line per shell; anything else (no host pid) is not recorded. */
export function recordLine(shell: SpawnedShell, now: number): string | null {
  if (shell.hostPid === undefined) {
    return null;
  }
  const line: ShellRecordLine = {
    pid: shell.pid,
    hostPid: shell.hostPid,
    file: shell.file,
    startedAt: now,
    requestedAt: shell.requestedAt,
    ...(shell.hostStartedAt !== undefined ? { hostStartedAt: shell.hostStartedAt } : {}),
  };
  return `${JSON.stringify(line)}\n`;
}

/**
 * The recorder for `PtyHostClientOptions.onSpawned`, or undefined when the variable is not set — it is set only by
 * the e2e fixture. A shell's working directory and environment cannot be read from outside the process on Windows,
 * so the suite cannot otherwise tell its own leftover shells from the owner's; this record lets its sweep end
 * exactly the ones a launch started. A failed write never fails a spawn.
 */
export function shellRecorderFrom(
  env: Readonly<Record<string, string | undefined>>,
  append: (file: string, text: string) => void = (file, text) => appendFileSync(file, text),
): ((shell: SpawnedShell) => void) | undefined {
  const file = env[SHELL_RECORD_ENV];
  if (file === undefined || file === '') {
    return undefined;
  }
  return (shell) => {
    const line = recordLine(shell, Date.now());
    if (line === null) {
      return;
    }
    try {
      append(file, line);
    } catch {
      // The record serves the suite's sweep only.
    }
  };
}
