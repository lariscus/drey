import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Whether Playwright can clear its output folder (D-335). Playwright removes `test-results/` before
 * anything of the suite runs, and on a folder a process holds open it retries for about 13 minutes without a word,
 * then runs anyway. A folder that is some process's working directory (or holds an open file) can be neither
 * removed nor renamed on Windows, so each top-level entry is renamed and renamed back: nothing is lost, and a held
 * one fails at once.
 */

export interface RenamePort {
  rename(from: string, to: string): void;
  list(dir: string): string[];
}

const nodeRename: RenamePort = {
  rename: (from, to) => fs.renameSync(from, to),
  list: (dir) => fs.readdirSync(dir),
};

/** The entries of `dir` that could not be moved, each with the error code; [] when `dir` does not exist. */
export function heldEntries(dir: string, port: RenamePort = nodeRename): string[] {
  let names: string[];
  try {
    names = port.list(dir);
  } catch {
    return [];
  }
  const held: string[] = [];
  for (const name of names) {
    const from = path.join(dir, name);
    const probe = `${from}.drey-probe-${process.pid}`;
    try {
      port.rename(from, probe);
    } catch (error) {
      held.push(`${name} (${(error as NodeJS.ErrnoException).code ?? String(error)})`);
      continue;
    }
    port.rename(probe, from);
  }
  return held;
}

/** The message a run stops with when Playwright could not clear its output folder. */
export function heldMessage(dir: string, held: readonly string[]): string {
  return [
    `e2e preflight: ${held.length} folder(s) in ${dir} are held open by a process, so Playwright could not clear it`,
    '(it would retry for about 13 minutes, then run with the stale folder):',
    ...held.map((entry) => `  ${entry}`),
    'The sweep ended every process it could prove was the suite\'s; what holds these is not provably ours',
    '(a shell of your own cd\'d into the vault, an Explorer window, an editor). End it, or find it with',
    'Resource Monitor -> CPU -> Associated Handles -> search the folder name, then run again.',
  ].join('\n');
}
