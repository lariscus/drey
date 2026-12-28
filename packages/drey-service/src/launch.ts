/**
 * How Drey Service is started — the one seam (req-164).
 *
 * **Process mode (the owner's Q3, decided here, 2026-11-08):** plain Node
 * under Electron's binary (`ELECTRON_RUN_AS_NODE`), not a headless Electron
 * (`Drey.exe --drey-service`). The owner's ruling made the service
 * optional, so neither case needs Electron: "enabled → starts with Windows"
 * is a hidden `wscript` launcher that sets the variable, "disabled → dies
 * with Drey" is the service's own with-Drey mode — and Node mode costs no
 * Chromium (the ~50–80 MB the owner watches). The tray and the window of
 * req-165 are a separate small Electron process the service starts
 * ({@link windowLaunchCommand}). The spawn from Drey, the log-in entry and
 * the window process are built here and only here.
 */
import { execFile, spawn } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { atomicReplace } from '../../../packages/workspace/src/atomic-note-write';
import type { NamedPart } from './load-parts';
import { StartLog } from './start-log';

export interface LaunchCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

export interface LaunchTarget {
  /** The built service entry. */
  readonly entry: string;
  readonly home: string;
  /** The vault of the start; null for a start that reads the last one from the config (the log-in start). */
  readonly vaultPath: string | null;
  /** Drey's app folder when the entry lies outside it (`--drey`, a part shipped apart from Drey); absent or null = the entry finds it. */
  readonly drey?: string | null;
  /** The service entries of plugins the service loads (`--part`). */
  readonly parts?: readonly NamedPart[];
  /** The plugins folder of a Drey with a data folder of its own (`--plugins`); absent or null = the usual one. */
  readonly plugins?: string | null;
  /** The binary to run; the current process's (Electron's) by default. */
  readonly execPath?: string;
  /** Drey's own program when `execPath` is a copy of it (`--app`): the icon and the window need the whole of Electron. */
  readonly app?: string | null;
}

/** The service's command for a spawn from Drey (and from the e2e fixtures through Drey). */
export function serviceLaunchCommand(target: LaunchTarget): LaunchCommand {
  const exec = target.execPath ?? process.execPath;
  return {
    command: exec,
    args: [target.entry, '--home', target.home, ...(target.vaultPath === null ? [] : ['--vault', target.vaultPath]), ...(target.drey == null ? [] : ['--drey', target.drey]), ...(target.app == null ? [] : ['--app', target.app]), ...(target.plugins == null ? [] : ['--plugins', target.plugins]), ...(target.parts ?? []).flatMap(({ id, entry, from }) => ['--part', `${id}=${entry}`, ...(from === undefined ? [] : ['--part-from', `${id}=${from}`])])],
    env: { ELECTRON_RUN_AS_NODE: '1' },
  };
}

/**
 * Starts the service detached: it outlives the Drey that started it. What it prints while it starts goes to `service-start.log`,
 * and how it ended, as long as the program that started it runs.
 */
export function spawnService(cmd: LaunchCommand, home: string): number | null {
  const log = new StartLog(home);
  const child = log.into((output) => spawn(cmd.command, [...cmd.args], {
    // Drey may have been started in its own folder, and Windows keeps the folder a process stands in from being replaced.
    cwd: home,
    env: { ...process.env, ...cmd.env },
    detached: true,
    stdio: ['ignore', output, output],
    windowsHide: true,
  }));
  const name = `Drey Service (pid ${child.pid ?? '?'})`;
  log.say(`${name} started`);
  child.once('exit', (code, signal) => log.say(`${name} ended with ${code === null ? `signal ${signal}` : `exit code ${code}`}`));
  child.unref();
  return child.pid ?? null;
}

/** The flag `electron/boot.ts` branches on: Drey's binary runs the service window process instead of Drey. */
export const SERVICE_WINDOW_FLAG = '--drey-service-window';

export type WindowMode = 'tray' | 'open';

export interface WindowTarget {
  /** The app root (the folder of `package.json`); a dev Electron needs it as its first argument. Null when unknown: a packaged `Drey.exe` needs none. */
  readonly appRoot: string | null;
  readonly home: string;
  /** The service the window process belongs to: it leaves when that service is gone. */
  readonly servicePid: number;
  readonly mode: WindowMode;
  /** The binary to run; the current process's (Electron's) by default. */
  readonly execPath?: string;
}

export interface WindowLaunchCommand {
  readonly command: string;
  readonly args: readonly string[];
  /** Variables the child must NOT inherit: without `ELECTRON_RUN_AS_NODE` the binary is Electron again. */
  readonly unsetEnv: readonly string[];
}

/** A dev checkout's bare `electron(.exe)` runs the app folder it is given; a packaged `Drey.exe` runs its own. */
export function isBareElectron(execPath: string): boolean {
  return /^electron(\.exe)?$/i.test(path.basename(execPath));
}

/**
 * The service window process (req-165, ADR-0092):
 * Electron's binary — this very one, minus `ELECTRON_RUN_AS_NODE` — with
 * the flag, the home and the service's pid. `tray` keeps the tray icon,
 * `open` opens the window (a running window process takes it over through
 * Electron's single-instance lock).
 */
export function windowLaunchCommand(target: WindowTarget): WindowLaunchCommand {
  const exec = target.execPath ?? process.execPath;
  return {
    command: exec,
    args: [
      ...(isBareElectron(exec) && target.appRoot !== null ? [target.appRoot] : []),
      SERVICE_WINDOW_FLAG,
      '--home',
      target.home,
      '--service-pid',
      String(target.servicePid),
      `--${target.mode}`,
    ],
    unsetEnv: ['ELECTRON_RUN_AS_NODE'],
  };
}

/** One spawned window process. */
export interface WindowChild {
  readonly pid: number | null;
  onExit(listener: (code: number | null) => void): void;
  kill(): void;
}

/** Starts a window process as a child of the service (not detached: the service ends it). */
export function spawnWindow(cmd: WindowLaunchCommand): WindowChild {
  const env = { ...process.env };
  for (const key of cmd.unsetEnv) {
    delete env[key];
  }
  const child = spawn(cmd.command, [...cmd.args], { env, stdio: 'ignore', windowsHide: false });
  return {
    pid: child.pid ?? null,
    onExit: (listener) => {
      child.once('exit', (code) => listener(code));
      child.once('error', () => listener(null));
    },
    kill: () => {
      child.kill();
    },
  };
}

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
export const AUTOSTART_VALUE = 'DreyService';
export const AUTOSTART_LAUNCHER = 'start-service.vbs';

/** The VBScript string literal of a value: doubled quotes inside quotes. */
const vbs = (value: string): string => `"${value.replace(/"/g, '""')}"`;

/**
 * The log-in launcher, written into the service home. A `Run` entry cannot
 * carry an environment variable, so `wscript` sets it for the process and
 * starts the service with a hidden window (style 0) — no console at log-in.
 */
export function autostartLauncherScript(target: LaunchTarget): string {
  const cmd = serviceLaunchCommand(target);
  // Every argument quoted inside the command string (paths have spaces).
  const line = [cmd.command, ...cmd.args].map((arg) => vbs(`"${arg}"`)).join(' & " " & ');
  const env = Object.entries(cmd.env)
    .map(([key, value]) => `shell.Environment("Process")(${vbs(key)}) = ${vbs(value)}`)
    .join('\r\n');
  return ['Set shell = CreateObject("WScript.Shell")', env, `shell.Run ${line}, 0, False`, ''].join('\r\n');
}

/**
 * The launcher file's bytes: UTF-16LE with a BOM. wscript reads a file without a BOM as the ANSI code page, which
 * breaks a profile path with characters outside it (`C:\Users\Jürgen`); with the BOM it reads Unicode.
 */
export const LAUNCHER_BOM = '\ufeff';

/** The `Run` value: wscript over this home's launcher. */
export function autostartCommandLine(home: string): string {
  return `wscript.exe "${path.join(home, AUTOSTART_LAUNCHER)}"`;
}

export type RegExec = (args: readonly string[]) => Promise<string>;

const realReg: RegExec = async (args) => (await promisify(execFile)('reg.exe', [...args], { windowsHide: true })).stdout;

/**
 * Start with Windows on or off (opt-in, off by default; on only while the
 * service is enabled): the per-user `Run` value plus the launcher. Off removes
 * the value only when it is this home's — a test home never removes the
 * owner's entry (HKCU is not isolated by `USERPROFILE`). A value that stays is
 * an error, and its launcher stays with it: Windows would report a missing one at every sign-in.
 */
export async function setAutostart(on: boolean, target: LaunchTarget, reg: RegExec = realReg): Promise<void> {
  if (process.platform !== 'win32') {
    throw new Error('start with the system is only built for Windows');
  }
  const launcher = path.join(target.home, AUTOSTART_LAUNCHER);
  if (on) {
    // Written whole (temp + rename): every service start writes it again, and a log-in may read it meanwhile.
    await atomicReplace(launcher, LAUNCHER_BOM + autostartLauncherScript({ ...target, vaultPath: null }), { encoding: 'utf16le' });
    await reg(['add', RUN_KEY, '/v', AUTOSTART_VALUE, '/t', 'REG_SZ', '/d', autostartCommandLine(target.home), '/f']);
    return;
  }
  const registered = async (): Promise<boolean> => (await autostartEntry(reg))?.toLowerCase().includes(launcher.toLowerCase()) === true;
  if (await registered()) {
    try {
      await reg(['delete', RUN_KEY, '/v', AUTOSTART_VALUE, '/f']);
    } catch (error) {
      if (await registered()) {
        throw error;
      }
    }
  }
  await fsp.rm(launcher, { force: true });
}

/** The registered log-in command, or null when start with Windows is off. */
export async function autostartEntry(reg: RegExec = realReg): Promise<string | null> {
  if (process.platform !== 'win32') {
    return null;
  }
  try {
    const out = await reg(['query', RUN_KEY, '/v', AUTOSTART_VALUE]);
    const line = out.split(/\r?\n/).find((l) => l.includes(AUTOSTART_VALUE));
    const match = line === undefined ? null : /REG_SZ\s+(.*)$/.exec(line);
    return match === null ? null : match[1]!.trim();
  } catch {
    return null;
  }
}
