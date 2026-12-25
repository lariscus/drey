import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CommandRunEvents } from '../../../../shared/plugin-api';
import { CommandRuns } from '../command-runs';
import { processAlive } from '../process-list';
import { runShellOf } from '../run-shell';
import { SessionRegistry } from '../session-registry';
import { killProcessTree, killProcessTreeNow } from '../tree-kill';
import type { TerminalHost } from '../terminal-service';
import { serviceLaunchCommand } from '../../../../packages/drey-service/src/launch';
import { endJobsNow, RunJobs, type RunJob } from './run-job';
import { RunLeftovers } from './run-leftovers';

/**
 * A command that ends by itself and leaves a detached node, as a step that starts an app does: the starter in between
 * is gone at once, so no walk along parent ids finds what it started. Everything here is this spec's own; each idle
 * node ends by itself after two minutes even when the spec is killed.
 */

const IDLE = 'setTimeout(() => {}, 120000)';
const LAUNCHER = `const c = require('node:child_process').spawn(process.execPath, ['-e', '${IDLE}'], { detached: true, stdio: 'ignore', windowsHide: true, cwd: require('node:os').tmpdir() }); require('node:fs').writeFileSync(process.argv[2], String(c.pid)); c.unref();`;

/**
 * Windows PowerShell, and PowerShell 7 from the Store where this machine has it: what that one starts lies outside
 * every job, so it is found the other way (`job-source.ts`).
 */
const STORE_SHELL = path.join(process.env['LOCALAPPDATA'] ?? '', 'Microsoft', 'WindowsApps', 'pwsh.exe');
// lstat: the alias is a link that stat cannot follow.
const SHELLS = [undefined, ...(fs.lstatSync(STORE_SHELL, { throwIfNoEntry: false }) === undefined ? [] : [STORE_SHELL])];

let dir = '';
const strangers: ChildProcess[] = [];
const jobs: RunJob[] = [];
/** Without its helper a run says nothing of what it left, and a spec here would wait for that: the reason is printed. */
const log = (message: string): void => console.warn(message);
const opener = new RunJobs({ log, readyTimeoutMs: 30_000, answerTimeoutMs: 30_000 });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-run-job-'));
  fs.writeFileSync(path.join(dir, 'launch.cjs'), LAUNCHER);
});

afterEach(async () => {
  for (const job of jobs.splice(0)) {
    await job.end();
    job.close();
  }
  strangers.splice(0).forEach((child) => child.kill());
  fs.rmSync(dir, { recursive: true, force: true });
});

function stranger(): ChildProcess {
  const child = spawn(process.execPath, ['-e', IDLE], { stdio: 'ignore', windowsHide: true });
  strangers.push(child);
  return child;
}

function rig(program?: string) {
  const registry = new SessionRegistry();
  const leftovers = new RunLeftovers(log);
  let runs: CommandRuns;
  const host = {
    spawn: async ({ sessionId, file, args, cwd }: { sessionId: string; file: string; args: readonly string[]; cwd: string }) => {
      const child = spawn(file, [...args], { cwd, stdio: 'ignore', windowsHide: true });
      child.on('exit', (code) => runs.exit(sessionId, code ?? 1));
      return { pid: child.pid!, title: 'shell', hostPid: process.pid };
    },
    kill: () => undefined,
    ack: () => undefined,
  } as unknown as TerminalHost;
  let id = 0;
  runs = new CommandRuns({
    host,
    registry,
    leftovers,
    shell: async (command) => {
      const shell = runShellOf(command, [], process.platform, process.env['SHELL']);
      return { ...shell, file: program ?? shell.file };
    },
    environment: () => process.env as Record<string, string>,
    newSessionId: () => `spec-${process.pid}-${path.basename(dir)}-${id++}`,
    killTree: async (pid) => void (await killProcessTree(pid)),
    killTreeNow: (pid) => void killProcessTreeNow(pid),
    log,
    openJob: async (sessionId) => {
      const job = await opener.open(sessionId);
      if (job !== null) {
        jobs.push(job);
      }
      return job;
    },
    endJobsNow,
    isDirectory: async () => true,
    watchWindow: () => true,
  });
  return { runs, leftovers };
}

/** The run's events, and a promise for its end and for the next word on what it left. */
function listener() {
  const words: (readonly string[])[] = [];
  let ended: () => void = () => undefined;
  let waiting: () => void = () => undefined;
  const exited = new Promise<void>((resolve) => (ended = resolve));
  const events: CommandRunEvents = {
    data: () => undefined,
    moved: () => undefined,
    exit: () => ended(),
    left: (programs) => {
      words.push(programs);
      waiting();
    },
  };
  const next = async (): Promise<readonly string[]> => {
    if (words.length === 0) {
      await new Promise<void>((resolve) => (waiting = resolve));
    }
    return words.shift()!;
  };
  return { events, exited, next };
}

const leave = (name: string): string => `& '${process.execPath}' launch.cjs ${name}`;
const pidIn = (name: string): number => Number(fs.readFileSync(path.join(dir, name), 'utf8'));
const request = (command: string) => ({ command, cwd: dir, windowId: 1, title: command });

describe.runIf(process.platform === 'win32')('what a command leaves running, over real processes', () => {
  it.each(SHELLS)('is seen after the command ended, and Stop ends it and nothing else (%s)', async (program) => {
    const { runs } = rig(program);
    const other = stranger();
    const [one, two] = [listener(), listener()];
    const first = await runs.run(request(leave('one.pid')), one.events);
    const second = await runs.run(request(leave('two.pid')), two.events);
    await Promise.all([one.exited, two.exited]);
    expect(await one.next()).toEqual(['node']);
    expect(await two.next()).toEqual(['node']);
    expect(processAlive(pidIn('one.pid'))).toBe(true);

    await first.stop();
    expect(await one.next()).toEqual([]);
    expect(processAlive(pidIn('one.pid'))).toBe(false);
    expect(processAlive(pidIn('two.pid'))).toBe(true);
    expect(processAlive(other.pid!)).toBe(true);
    await second.stop();
    expect(processAlive(pidIn('two.pid'))).toBe(false);
  }, 90_000);

  it('is forgotten once it ended by itself', async () => {
    const { runs, leftovers } = rig();
    const heard = listener();
    await runs.run(request(leave('one.pid')), heard.events);
    expect(await heard.next()).toEqual(['node']);
    process.kill(pidIn('one.pid'));
    expect(await heard.next()).toEqual([]);
    expect(leftovers.programs()).toEqual([]);
  }, 60_000);

  it('ends with a running command that is stopped', async () => {
    const { runs } = rig();
    const heard = listener();
    const started = path.join(dir, 'one.pid');
    const seen = new Promise<void>((resolve) => {
      const watcher = fs.watch(dir, () => {
        if (fs.existsSync(started) && fs.readFileSync(started, 'utf8') !== '') {
          watcher.close();
          resolve();
        }
      });
    });
    const run = await runs.run(request(`${leave('one.pid')}; Start-Sleep 120`), heard.events);
    await seen;
    await run.stop();
    await heard.exited;
    expect(processAlive(pidIn('one.pid'))).toBe(false);
  }, 60_000);

  it.each(SHELLS)('ends at quit, waited for (%s)', async (program) => {
    const { runs } = rig(program);
    const heard = listener();
    await runs.run(request(leave('one.pid')), heard.events);
    expect(await heard.next()).toEqual(['node']);
    runs.stopAllNow(true);
    expect(processAlive(pidIn('one.pid'))).toBe(false);
  }, 60_000);

  it('takes no process in whose parent is not the one named, or that was born too late: its number was given out again', async () => {
    const other = stranger();
    const bornBefore = Date.now();
    const job = (await opener.open(`spec-${process.pid}-parent`))!;
    jobs.push(job);
    expect(await job.assign(other.pid!, other.pid!, Date.now())).toBe(false);
    expect(await job.programs()).toEqual([]);
    expect(await job.end()).toBe(true);
    expect(processAlive(other.pid!)).toBe(true);
    expect(await job.assign(other.pid!, process.pid, bornBefore - 60_000)).toBe(false);
    // Node's clock may run behind the one Windows stamps a process with.
    expect(await job.assign(other.pid!, process.pid, bornBefore - 500)).toBe(true);
    expect(await job.programs()).toEqual(['node']);
  }, 60_000);
});

describe.runIf(process.platform === 'win32')('what is let be, with everything below it', () => {
  /** The pids the script wrote, ended and waited for: nobody else ends what is let be. */
  function end(names: readonly string[]): void {
    const pids = names.map(pidIn).join(',');
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-Process -Id ${pids} -ErrorAction SilentlyContinue | ForEach-Object { $_.Kill(); $_.WaitForExit() }`], { windowsHide: true });
  }

  /** Starts `args` detached from node, with a short-lived node in between, as the real ones are started by some tool. */
  const start = (file: string, args: readonly string[], name: string): string =>
    `const c = require('node:child_process').spawn(${JSON.stringify(file)}, ${JSON.stringify(args)}, { detached: true, stdio: 'ignore', windowsHide: true, cwd: require('node:os').tmpdir() }); require('node:fs').writeFileSync(${JSON.stringify(name)}, String(c.pid)); c.unref();`;

  /** Writes its child's pid beside itself, then idles. */
  const PARENT = (name: string): string =>
    `const c = require('node:child_process').spawn(process.execPath, ['-e', '${IDLE}'], { detached: true, stdio: 'ignore', windowsHide: true }); require('node:fs').writeFileSync(${JSON.stringify(name)}, String(c.pid)); ${IDLE}`;

  it.each(SHELLS)('is Drey Service and what it runs; the app beside it ends (%s)', async (program) => {
    const { runs } = rig(program);
    const entry = path.join(dir, 'drey-service', 'src', 'service-entry.js');
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(entry, PARENT(path.join(dir, 'worker.pid')));
    const service = serviceLaunchCommand({ entry, home: dir, vaultPath: null, execPath: process.execPath });
    fs.writeFileSync(path.join(dir, 'service.cjs'), start(service.command, service.args, 'service.pid'));
    const heard = listener();
    const run = await runs.run(request(`& '${process.execPath}' service.cjs; ${leave('app.pid')}; while (-not (Test-Path worker.pid)) { Start-Sleep -Milliseconds 50 }`), heard.events);
    expect(await heard.next()).toEqual(['node']);
    await run.stop();
    expect(await heard.next()).toEqual([]);
    expect(processAlive(pidIn('app.pid'))).toBe(false);
    expect(processAlive(pidIn('service.pid'))).toBe(true);
    expect(processAlive(pidIn('worker.pid'))).toBe(true);
    end(['service.pid', 'worker.pid']);
  }, 90_000);

  it('is the browser somebody goes on working in, not one a test tool started for itself', async () => {
    const { runs } = rig();
    const browser = path.join(dir, 'chrome.exe');
    fs.copyFileSync(process.execPath, browser);
    fs.writeFileSync(path.join(dir, 'surf.cjs'), start(browser, ['-e', PARENT(path.join(dir, 'tab.pid'))], 'surf.pid'));
    fs.writeFileSync(path.join(dir, 'test.cjs'), start(browser, ['-e', IDLE, '--', '--user-data-dir=x'], 'test.pid'));
    const heard = listener();
    const run = await runs.run(request(`& '${process.execPath}' surf.cjs; & '${process.execPath}' test.cjs; while (-not (Test-Path tab.pid)) { Start-Sleep -Milliseconds 50 }`), heard.events);
    expect(await heard.next()).toEqual(['chrome']);
    await run.stop();
    expect(await heard.next()).toEqual([]);
    expect(processAlive(pidIn('test.pid'))).toBe(false);
    expect(processAlive(pidIn('surf.pid'))).toBe(true);
    expect(processAlive(pidIn('tab.pid'))).toBe(true);
    end(['surf.pid', 'tab.pid']);
  }, 90_000);
});
