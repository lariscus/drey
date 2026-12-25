import { spawn } from 'node:child_process';
import * as path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import type { VersionsHome } from './versions-home';

/** The helper and its box, as they are shipped and as they lie in the home of the versions. */
export const HELPER_FILES = ['own-versions-helper.ps1', 'own-versions-box.ps1'] as const;
const [HELPER] = HELPER_FILES;

const BEGINS_WITHIN_MS = 20_000;
const LOOK_MS = 100;
/** The helper of the last change ends as soon as it hears that Drey is up. */
const LEAVES_WITHIN_MS = 5_000;

export const POWERSHELL = path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

/** The helper's command line; `-Back` asks the owner before it does anything. */
export function helperArguments(home: Pick<VersionsHome, 'folder'>, mode: '-Change' | '-Back'): readonly string[] {
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', path.join(home.folder, HELPER), mode];
}

/**
 * The helper that installs once Drey is gone, and asks when the new version does not report. It lies outside the
 * installation folder and uses only what Windows has.
 */
export class HelperLaunch {
  constructor(
    private readonly home: VersionsHome,
    private readonly shipped: string,
  ) {}

  /** Puts the shipped helper where an installer does not reach it. */
  async lay(): Promise<void> {
    for (const name of HELPER_FILES) {
      await this.home.disk.copy(path.join(this.shipped, name), path.join(this.home.folder, name));
    }
  }

  /** Starts it with the order that lies there. Resolves once it is at work, so that no second Drey takes its change for one that was left. */
  async start(drey: number): Promise<boolean> {
    for (const deadline = Date.now() + LEAVES_WITHIN_MS; await this.home.helperWorks(); await pause(LOOK_MS)) {
      if (Date.now() > deadline) {
        return false;
      }
    }
    const child = spawn(POWERSHELL, [...helperArguments(this.home, '-Change'), '-Drey', String(drey)], { cwd: this.home.folder, detached: true, stdio: 'ignore', windowsHide: true });
    let failed = false;
    child.once('error', () => (failed = true));
    child.once('exit', () => (failed = true));
    child.unref();
    for (const deadline = Date.now() + BEGINS_WITHIN_MS; Date.now() < deadline && !failed; ) {
      if (await this.home.helperWorks()) {
        return true;
      }
      await pause(LOOK_MS);
    }
    child.kill();
    return false;
  }
}
