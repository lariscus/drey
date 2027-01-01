import { fork } from 'node:child_process';
import path from 'node:path';
import type * as NodePty from 'node-pty';
import { hasForegroundProgram } from '../linux-processes';
import { PtyModuleError, type PtyProcess, type PtySpawner, type PtySpawnOptions } from './pty-port';

/**
 * Inbox ConPTY (node-pty's default), not the `conpty.dll` + `OpenConsole.exe`
 * node-pty ships: that switch is marked experimental upstream. The files are
 * packaged unpacked anyway (ADR-0122), so turning this on is a one-line change.
 */
const USE_BUNDLED_CONPTY = false;

/** How long the console-list agent may take before `busy` answers "no". */
const BUSY_TIMEOUT_MS = 5_000;

/**
 * A path inside `app.asar` → the same path under `app.asar.unpacked`.
 * node-pty is unpacked whole (electron-builder.yml `asarUnpack`), and it
 * starts a worker thread and forks a helper from its own `__dirname` — both
 * need real files, so the module is loaded from the unpacked copy and its
 * `__dirname` points there.
 */
export function unpackedPath(file: string): string {
  return file.replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
}

function loadNodePty(): typeof NodePty {
  try {
    const entry = unpackedPath(require.resolve('node-pty'));
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- the unpacked copy must be required by path
    return require(entry) as typeof NodePty;
  } catch (error) {
    throw new PtyModuleError(error);
  }
}

/** The real spawner, used only inside the PTY host process. */
export class NodePtySpawner implements PtySpawner {
  private module: typeof NodePty | null = null;

  spawn(options: PtySpawnOptions): PtyProcess {
    this.module ??= loadNodePty();
    const pty = this.module.spawn(options.file, [...options.args], {
      name: 'xterm-256color',
      cols: options.cols,
      rows: options.rows,
      cwd: options.cwd,
      env: { ...options.env },
      useConpty: true,
      useConptyDll: USE_BUNDLED_CONPTY,
    });
    return {
      pid: pty.pid,
      onData: (listener) => void pty.onData(listener),
      onExit: (listener) => void pty.onExit(listener),
      write: (data) => pty.write(data),
      resize: (cols, rows) => pty.resize(cols, rows),
      pause: () => pty.pause(),
      resume: () => pty.resume(),
      kill: () => pty.kill(),
    };
  }

  busy(pid: number): Promise<boolean> {
    if (process.platform !== 'win32') {
      return Promise.resolve(hasForegroundProgram(pid));
    }
    const agent = path.join(path.dirname(unpackedPath(require.resolve('node-pty'))), 'conpty_console_list_agent.js');
    return consoleProcessCount(agent, pid).then((others) => others > 0);
  }
}

/**
 * node-pty's own helper lists the processes attached to a console; it must
 * run in a process of its own (a process has one console). The list holds
 * the shell and the helper itself — anything else is a running program.
 */
function consoleProcessCount(agentScript: string, shellPid: number): Promise<number> {
  return new Promise((resolve) => {
    const child = fork(agentScript, [String(shellPid)], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const timer = setTimeout(() => {
      child.kill();
      resolve(0);
    }, BUSY_TIMEOUT_MS);
    child.once('message', (message: unknown) => {
      clearTimeout(timer);
      const list = (message as { consoleProcessList?: unknown }).consoleProcessList;
      const pids = Array.isArray(list) ? list.filter((p): p is number => typeof p === 'number') : [];
      resolve(pids.filter((p) => p !== shellPid && p !== child.pid).length);
    });
    child.once('error', () => {
      clearTimeout(timer);
      resolve(0);
    });
  });
}
