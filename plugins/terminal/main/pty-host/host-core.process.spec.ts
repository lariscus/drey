import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FLOW_HIGH_WATERMARK } from '../../shared/protocol';
import { familyOf, processAlive } from '../process-list';
import { RunningPrograms } from '../running-programs';
import { shellEnvironment } from '../shell-environment';
import { killProcessTree } from '../tree-kill';
import { HostCore } from './host-core';
import type { HostNotice, HostSpawnRequest } from './host-messages';
import { NodePtySpawner } from './node-pty-spawner';

/**
 * Real node-pty spawns (req-601a): the host core over the real spawner,
 * as the PTY host runs it, minus the utilityProcess around it, with a shell of the system.
 */
const windows = process.platform === 'win32';
const systemRoot = process.env['SystemRoot'] ?? 'C:\\Windows';
const cmdExe = path.join(systemRoot, 'System32', 'cmd.exe');

/** A shell, and what is typed into it or given to it. */
const SHELL = windows
  ? {
      file: cmdExe,
      once: (command: string) => ['/c', command],
      stays: ['/k'],
      prompt: '>',
      size: 'mode con',
      // The prompt after mode's table, not the table: while it prints, `mode` is still attached to the console.
      sized: /132[^>]*>/,
      waits: 'ping -n 30 127.0.0.1',
      // A reply line of ping itself (`TTL=` in every locale): the echo of the typed command carries the address before ping runs.
      waiting: /TTL=/i,
      // A console of its own, which the shell's console does not list.
      opens: {
        file: path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        args: ['-NoProfile', '-NoLogo', '-NoExit', '-Command', `Start-Process -FilePath '${process.execPath}' -ArgumentList '-e','setInterval(()=>{},1000)' -WindowStyle Hidden; 'opened' + '-ok'`],
      },
    }
  : {
      file: '/bin/sh',
      once: (command: string) => ['-c', command],
      stays: ['-i'],
      prompt: /[$#] $/,
      size: 'stty size',
      sized: /40 132\s[^$#]*[$#] $/,
      waits: 'sh -c "echo up-\\$\\$; sleep 30"',
      waiting: /up-\d/,
      // Each in a group of its own, as from a prompt: one that hears no hangup, and one whose parent is gone.
      opens: { file: '/bin/sh', args: ['-c', 'set -m; nohup sleep 300 > /dev/null 2>&1 & (sleep 300 > /dev/null 2>&1 &); echo opened-ok; exec sh -i'] },
    };

function hasPwsh(): boolean {
  try {
    execFileSync('pwsh', ['-NoProfile', '-Command', 'exit 0'], { stdio: 'ignore', timeout: 20_000, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

class Harness {
  readonly notices: HostNotice[] = [];
  private waiters: Array<() => void> = [];
  readonly core = new HostCore(new NodePtySpawner(), (notice) => {
    this.notices.push(notice);
    this.waiters.forEach((w) => w());
  });
  private reqId = 0;

  spawn(sessionId: string, file: string, args: string[], extra: Partial<HostSpawnRequest> = {}): void {
    this.core.handle({
      type: 'spawn',
      reqId: ++this.reqId,
      sessionId,
      file,
      args,
      cwd: os.tmpdir(),
      env: shellEnvironment(process.env),
      cols: 80,
      rows: 24,
      ...extra,
    });
  }

  output(sessionId: string): string {
    return this.notices
      .filter((n): n is Extract<HostNotice, { type: 'data' }> => n.type === 'data' && n.sessionId === sessionId)
      .map((n) => n.chunk)
      .join('');
  }

  exitOf(sessionId: string): Extract<HostNotice, { type: 'exit' }> | undefined {
    return this.notices.find((n): n is Extract<HostNotice, { type: 'exit' }> => n.type === 'exit' && n.sessionId === sessionId);
  }

  /** Resolves when `predicate` holds after a notice (the host's own event, no clock polling). */
  until(predicate: () => boolean, label: string, ms = 30_000): Promise<void> {
    if (predicate()) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${label}`)), ms);
      const check = (): void => {
        if (predicate()) {
          clearTimeout(timer);
          this.waiters = this.waiters.filter((w) => w !== check);
          resolve();
        }
      };
      this.waiters.push(check);
    });
  }
}

describe('PTY host with real node-pty', () => {
  let harness: Harness;
  const atPrompt = (sessionId: string): boolean => (typeof SHELL.prompt === 'string' ? harness.output(sessionId).includes(SHELL.prompt) : SHELL.prompt.test(harness.output(sessionId)));

  afterEach(async () => {
    await harness.core.dispose();
  });

  it('runs one command and reports the exit', async () => {
    harness = new Harness();
    harness.spawn('echo', SHELL.file, SHELL.once('echo drey-terminal-ok'));
    await harness.until(() => harness.exitOf('echo') !== undefined, 'the exit');
    expect(harness.notices[0]).toMatchObject({ type: 'reply', ok: true });
    expect(harness.output('echo')).toContain('drey-terminal-ok');
    expect(harness.exitOf('echo')?.exitCode).toBe(0);
  });

  it.runIf(windows && hasPwsh())('runs pwsh -NoProfile', async () => {
    harness = new Harness();
    // node-pty looks a bare name up on PATH only with its extension.
    harness.spawn('pwsh', 'pwsh.exe', ['-NoProfile', '-NoLogo', '-Command', 'Write-Output ("pw" + "sh-ok"); exit 3']);
    await harness.until(() => harness.notices.some((n) => n.type === 'reply'), 'the spawn reply');
    expect(harness.notices[0]).toMatchObject({ type: 'reply', ok: true });
    await harness.until(() => harness.exitOf('pwsh') !== undefined, 'the pwsh exit');
    expect(harness.output('pwsh')).toContain('pwsh-ok');
    expect(harness.exitOf('pwsh')?.exitCode).toBe(3);
  });

  it('types into a shell, resizes it, sees busy while a program runs, and kills it', async () => {
    harness = new Harness();
    harness.spawn('live', SHELL.file, [...SHELL.stays]);
    await harness.until(() => atPrompt('live'), 'the prompt');
    harness.core.handle({ type: 'resize', sessionId: 'live', cols: 132, rows: 40 });
    harness.core.handle({ type: 'write', sessionId: 'live', data: `${SHELL.size}\r` });
    await harness.until(() => SHELL.sized.test(harness.output('live').split(SHELL.size)[1] ?? ''), 'the prompt after the size with 132 columns');

    harness.core.handle({ type: 'busy', reqId: 500, sessionId: 'live' });
    await harness.until(() => harness.notices.some((n) => n.type === 'reply' && n.reqId === 500), 'busy (idle)');
    expect(harness.notices.find((n) => n.type === 'reply' && n.reqId === 500)).toMatchObject({ ok: true, value: { busy: false } });

    harness.core.handle({ type: 'write', sessionId: 'live', data: `${SHELL.waits}\r` });
    await harness.until(() => SHELL.waiting.test(harness.output('live')), 'output of the program');
    harness.core.handle({ type: 'busy', reqId: 501, sessionId: 'live' });
    await harness.until(() => harness.notices.some((n) => n.type === 'reply' && n.reqId === 501), 'busy (running)');
    expect(harness.notices.find((n) => n.type === 'reply' && n.reqId === 501)).toMatchObject({ ok: true, value: { busy: true } });

    harness.core.handle({ type: 'kill', sessionId: 'live' });
    await harness.until(() => harness.exitOf('live') !== undefined, 'the exit after kill');
    expect(harness.core.sessionCount).toBe(0);
  });

  it('finds a program opened from the shell that does not have its terminal, and ends it with the shell', async () => {
    harness = new Harness();
    harness.spawn('idle', SHELL.file, [...SHELL.stays]);
    harness.spawn('editor', SHELL.opens.file, SHELL.opens.args);
    await harness.until(() => atPrompt('idle') && harness.output('editor').includes('opened-ok'), 'both shells');
    const pidOf = (sessionId: string): number => {
      const reqId = ['idle', 'editor'].indexOf(sessionId) + 1;
      return (harness.notices.find((n) => n.type === 'reply' && n.reqId === reqId) as { value: { pid: number } }).value.pid;
    };
    let opened: readonly number[] = [];
    try {
      const spawner = new NodePtySpawner();
      expect(await spawner.busy(pidOf('editor'))).toBe(false);
      const programs = new RunningPrograms({ host: { busy: (id) => spawner.busy(pidOf(id)) }, registry: { pidOf }, runs: { isLive: () => false }, family: familyOf });
      expect(await programs.count(['idle'])).toBe(0);
      expect(await programs.count(['idle', 'editor'])).toBe(1);
      opened = (await familyOf([pidOf('editor')]))!.filter(({ parentPid }) => parentPid === pidOf('editor')).map(({ pid }) => pid);
    } finally {
      expect(await killProcessTree(pidOf('editor'))).toBeNull();
    }
    expect(opened.length).toBeGreaterThan(0);
    await expect.poll(() => opened.filter((pid) => processAlive(pid)), { timeout: 10_000 }).toEqual([]);
    expect(processAlive(pidOf('idle'))).toBe(true);
    expect(await familyOf([0x7ffffffc])).toBeNull();
  });

  it('holds a flood back until it is acknowledged', async () => {
    harness = new Harness();
    // About 4 MB of output; without acks the host must stop near the watermark.
    // One write, not 40,000 echo lines: each line of a `for /L` loop is a round trip
    // cmd -> conhost -> the host, and on a busy machine those arrive at a few per second.
    const flood = "process.stdout.write(('0123456789'.repeat(10) + '\\n').repeat(40000))";
    harness.spawn('flood', process.execPath, ['-e', flood]);
    await harness.until(() => harness.output('flood').length > FLOW_HIGH_WATERMARK, 'the first watermark');
    // Give the paused PTY time to prove it stays paused.
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const heldBack = harness.output('flood').length;
    expect(harness.exitOf('flood')).toBeUndefined();
    // ConPTY keeps a little in its pipe; a flood running free would be megabytes ahead.
    expect(heldBack).toBeLessThan(FLOW_HIGH_WATERMARK * 4);

    // Now acknowledge everything that arrives, like xterm's write callback.
    let acked = 0;
    const ackAll = (): void => {
      const seen = harness.output('flood').length;
      harness.core.handle({ type: 'ack', sessionId: 'flood', bytes: seen - acked });
      acked = seen;
    };
    ackAll();
    await harness.until(
      () => {
        ackAll();
        return harness.exitOf('flood') !== undefined;
      },
      'the flood to finish',
      120_000,
    );
    expect(harness.output('flood').length).toBeGreaterThan(40000 * 100);
  });
});
