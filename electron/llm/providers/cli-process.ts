/**
 * What the CLI backends need of the operating system: how a program is spawned, and whether it is there.
 */
import type { ChildProcess } from 'node:child_process';
import { statSync } from 'node:fs';
import * as path from 'node:path';
import { killTree, WAITED_KILL, type KillSeam } from '../../../shared/node/process-tree';

const isWindows = process.platform === 'win32';

/**
 * How a CLI is spawned. Windows goes through the shell, because npm installs CLIs as `.cmd` files; elsewhere the CLI
 * leads its own process group, so a stop (`killTree`) reaches what it started.
 */
export const CLI_SPAWN = { windowsHide: true, shell: isWindows, detached: !isWindows } as const;

/**
 * Whether PATH holds `exe` (a call runs in an empty folder, so nothing is found beside it). Only Windows needs to ask:
 * its shell answers a missing program with an exit code and a sentence in the language of the system, never with ENOENT.
 */
export function isOnPath(exe: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const value = (name: string): string => Object.entries(env).find(([key]) => key.toUpperCase() === name)?.[1] ?? '';
  const endings = (value('PATHEXT') || '.COM;.EXE;.BAT;.CMD').split(';').filter((ending) => ending !== '');
  const folders = value('PATH').split(';').map((folder) => folder.trim().replace(/^"|"$/g, '')).filter((folder) => folder !== '');
  return folders.some((folder) => endings.some((ending) => isFile(path.join(folder, exe + ending))));
}

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/** The one sentence for a CLI that is not installed, or null when it is there and failed for another reason. */
export function missingCli(exe: string, failure: { readonly code?: string }, windows = isWindows): string | null {
  return failure.code === 'ENOENT' || (windows && !isOnPath(exe)) ? `${exe} was not found. Install the CLI and make sure it is on PATH.` : null;
}

/** The CLIs that answer a call right now. Without an end of their own they would work on after Drey has quit. */
export class RunningClis {
  private readonly silences = new Map<ChildProcess, () => void>();

  /** `silence`: makes the call deaf, so that the end of its CLI is no failure of the turn. */
  add(child: ChildProcess, silence: () => void): void {
    this.silences.set(child, silence);
    child.once('close', () => this.silences.delete(child));
  }

  endAll(seam: KillSeam = WAITED_KILL): void {
    const running = [...this.silences];
    this.silences.clear();
    for (const [child, silence] of running) {
      silence();
      killTree(child, {}, seam);
    }
  }
}

export const runningClis = new RunningClis();

/**
 * For the quit only: ends every running CLI with all it started. The turns are not stopped the way Stop does it,
 * because a stopped turn takes its question out of the chat note, and at a quit the question is to stay there.
 */
export function endRunningClis(): void {
  runningClis.endAll();
}
