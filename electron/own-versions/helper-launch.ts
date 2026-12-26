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

const HIDDEN = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden'] as const;

/** A text for PowerShell, which takes the curly marks for quotes too. */
const quoted = (text: string): string => `'${text.replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`;

/**
 * The command line of the Start menu entry. The rules of the computer may forbid the helper to run at all; then the
 * command says `refused`, in a box, or as a text where they allow only the simplest commands.
 */
export function wayBackArguments(home: Pick<VersionsHome, 'folder'>, refused: string): readonly string[] {
  const box = "Add-Type -AssemblyName System.Windows.Forms; [void][Windows.Forms.MessageBox]::Show($t, 'Drey')";
  const text = "$f = Join-Path $env:TEMP 'drey-way-back.txt'; Set-Content -LiteralPath $f -Encoding UTF8 -Value $t; Start-Process -FilePath notepad.exe -ArgumentList ([char]34 + $f + [char]34)";
  const say = `$t = ${quoted(refused)}; try { ${box} } catch { ${text} }`;
  return [...HIDDEN, '-Command', `try { & ${quoted(path.join(home.folder, HELPER))} -Back } catch { ${say} }`];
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
    const child = spawn(POWERSHELL, [...HIDDEN, '-File', path.join(this.home.folder, HELPER), '-Change', '-Drey', String(drey)], { cwd: this.home.folder, detached: true, stdio: 'ignore', windowsHide: true });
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
