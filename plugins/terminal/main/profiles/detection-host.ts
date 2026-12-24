import { execFile } from 'node:child_process';
import fs from 'node:fs';

/**
 * What profile detection reads from the machine (req-601c):
 * the environment, files and folders, and the output of a helper program
 * (`reg.exe`, `wsl.exe`, `vswhere.exe`). The sources take it as a port, so
 * their specs run against a fake machine.
 */
export interface DetectionHost {
  readonly env: Readonly<Record<string, string | undefined>>;
  exists(file: string): boolean;
  /** The entries of a folder, empty when it is missing or unreadable. */
  listDir(dir: string): string[];
  /** A file's text, null when it is missing or unreadable. */
  readText(file: string): string | null;
  /** Runs a helper without a shell and returns its stdout bytes, null on a failure or after 5 s. */
  run(file: string, args: readonly string[]): Promise<Buffer | null>;
}

const RUN_TIMEOUT_MS = 5_000;

export function nodeDetectionHost(env: NodeJS.ProcessEnv = process.env): DetectionHost {
  return {
    env,
    exists: (file) => {
      try {
        // lstat: an app execution alias (WindowsApps\pwsh.exe) is a link stat cannot follow.
        fs.lstatSync(file);
        return true;
      } catch {
        return false;
      }
    },
    listDir: (dir) => {
      try {
        return fs.readdirSync(dir);
      } catch {
        return [];
      }
    },
    readText: (file) => {
      try {
        return fs.readFileSync(file, 'utf8');
      } catch {
        return null;
      }
    },
    run: (file, args) =>
      new Promise((resolve) => {
        execFile(file, [...args], { encoding: 'buffer', timeout: RUN_TIMEOUT_MS, windowsHide: true }, (error, stdout) => {
          resolve(error === null ? stdout : null);
        });
      }),
  };
}
