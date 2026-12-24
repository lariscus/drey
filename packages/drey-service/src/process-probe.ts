/**
 * What Drey Service and its parts ask of the machine's processes: one exec, and when a process was born.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const isWindows = process.platform === 'win32';
const execFileAsync = promisify(execFile);

/** Exec seam the guard uses (test fake over this). */
export type ExecFn = (cmd: string, args: readonly string[]) => Promise<string>;

/**
 * The process' creation time in epoch ms, or null when it is gone or cannot be read. Both programs are asked in a form
 * that no language, number format or time zone of the machine changes: a whole number, and `ps` in the C locale and in
 * UTC. `ps` prints no zone, and a service that runs on through a journey still counts in the zone it began in: read as
 * local time, a living worker was born hours after its last sign of life and was taken for another program.
 */
export async function processStartMs(pid: number, exec: ExecFn): Promise<number | null> {
  try {
    if (isWindows) {
      const out = await exec(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          `([DateTimeOffset](Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime()).ToUnixTimeMilliseconds()`,
        ],
      );
      return /^\d+$/.test(out.trim()) ? Number(out.trim()) : null;
    }
    const out = await exec('env', ['LC_ALL=C', 'TZ=UTC', 'ps', '-o', 'lstart=', '-p', String(pid)]);
    const parsed = Date.parse(`${out.trim()} UTC`);
    return Number.isNaN(parsed) ? null : parsed;
  } catch {
    return null;
  }
}

/**
 * The process probes' exec (liveness, start time): the program and its
 * arguments stay separate — no shell, no re-parsing. Joining them broke
 * `tasklist /FI "PID eq 42"`: every live process looked dead, and healthy
 * ones were ended.
 */
export const probeExec =
  (cwd: string): ExecFn =>
  async (cmd, args) => {
    const { stdout } = await execFileAsync(cmd, [...args], { cwd, windowsHide: true });
    return stdout;
  };
