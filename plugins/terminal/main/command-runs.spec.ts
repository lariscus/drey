import { describe, expect, it, vi } from 'vitest';
import type { CommandRunEvents } from '../../../shared/plugin-api';
import type { JobEnd, RunJob } from './run-job/run-job';
import { RunLeftovers } from './run-job/run-leftovers';
import { CommandRuns, endBeforeQuit, RUN_REPLAY_LIMIT } from './command-runs';
import { KeptTerminals } from './kept-terminals';
import { LeavingPage } from './leaving-page';
import { SessionEnd } from './session-end';
import { SessionRegistry } from './session-registry';
import type { TerminalHost } from './terminal-service';
import { TerminalService } from './terminal-service';

class FakeHost implements TerminalHost {
  readonly spawned: { sessionId: string; file: string; args: readonly string[]; cwd: string }[] = [];
  readonly acks: { sessionId: string; bytes: number }[] = [];
  readonly killed: string[] = [];
  readonly resized: { sessionId: string; cols: number; rows: number }[] = [];
  async spawn(request: { sessionId: string; file: string; args: readonly string[]; cwd: string }): Promise<{ pid: number; title: string; hostPid: number }> {
    this.spawned.push(request);
    return { pid: 4242, title: 'pwsh', hostPid: 11 };
  }
  async busy(): Promise<boolean> {
    return false;
  }
  write(): void {}
  resize(sessionId: string, cols: number, rows: number): void {
    this.resized.push({ sessionId, cols, rows });
  }
  ack(sessionId: string, bytes: number): void {
    this.acks.push({ sessionId, bytes });
  }
  /** Every tree end and PTY kill in the order they happened. */
  readonly order: string[] = [];
  kill(sessionId: string): void {
    this.killed.push(sessionId);
    this.order.push(`pty:${sessionId}`);
  }
}

/** A job whose end and hold are written into the host's order; `takes` false: the shell could not be put in. */
function jobOf(host: FakeHost, takes = true, ends: boolean | null = true): RunJob & { inside: readonly string[] } {
  return {
    name: 'job-1',
    inside: ['MyApp'],
    assign: async (pid, parent) => {
      host.order.push(`assign:${pid}<${parent}`);
      return takes;
    },
    async programs() {
      return this.inside;
    },
    async end() {
      if (ends === true) {
        this.inside = [];
      }
      host.order.push('job');
      return ends;
    },
    close: () => void host.order.push('close'),
  };
}

function harness(treeEnd: () => Promise<void> = async () => undefined, jobFor: (host: FakeHost) => RunJob | null = () => null, atQuit: JobEnd = 'ended') {
  const host = new FakeHost();
  const registry = new SessionRegistry();
  const trees: number[] = [];
  const emitted: { windowId: number; event: string; data: unknown }[] = [];
  const leftovers = new RunLeftovers(() => undefined);
  const runs = new CommandRuns({
    host,
    registry,
    shell: async (command) => ({ file: 'pwsh.exe', args: ['-c', command] }),
    environment: () => ({}),
    newSessionId: () => 'run-1',
    killTree: async (pid) => {
      trees.push(pid);
      await treeEnd();
      host.order.push(`tree:${pid}`);
    },
    killTreeNow: (pid) => void host.order.push(`tree-now:${pid}`),
    log: () => undefined,
    openJob: async () => jobFor(host),
    endJobsNow: (names) => {
      if (names.length > 0) {
        host.order.push(`jobs-now:${names.join(',')}`);
      }
      return new Map(names.map((name) => [name, atQuit]));
    },
    leftovers,
    isDirectory: async (path) => path === 'C:\\work',
    watchWindow: (windowId) => windowId !== GONE,
  });
  const ends = new SessionEnd({
    host,
    registry,
    runs,
    endTree: async (pid) => {
      host.order.push(`shell-tree:${pid}`);
    },
  });
  const kept = new KeptTerminals({ registry, host, runs });
  const page = new LeavingPage({ registry, end: ends, kept, workspace: async () => null });
  const service = new TerminalService({
    host,
    registry,
    end: (sessionId) => ends.end(sessionId),
    profiles: async () => [],
    roots: async () => [],
    environment: () => ({}),
    emit: (windowId, event, data) => void emitted.push({ windowId, event, data }),
    newSessionId: () => 'shell-1',
    runs,
  });
  const heard: string[] = [];
  const events: CommandRunEvents = {
    data: (chunk) => void heard.push(`data:${chunk}`),
    moved: () => void heard.push('moved'),
    exit: (code) => void heard.push(`exit:${code}`),
    left: (programs) => void heard.push(`left:${programs.join(',')}`),
  };
  return { leftovers, host, registry, runs, ends, page, service, trees, emitted, heard, events };
}

/** A window that closed before its command was asked for. */
const GONE = 99;

const REQUEST = { command: 'dotnet test', cwd: 'C:\\work', windowId: 7, title: 'dotnet test' };

describe('CommandRuns (req-988)', () => {
  it('runs nothing for a window that is gone: nobody could see it or end it', async () => {
    const { runs, host, registry, events } = harness();
    await expect(runs.run({ ...REQUEST, windowId: GONE }, events)).rejects.toThrow('the window that asked is gone');
    expect(host.spawned).toEqual([]);
    expect(registry.size).toBe(0);
  });

  it('runs in the folder as a session of the window, its output to the caller and acknowledged', async () => {
    const h = harness();
    const handle = await h.runs.run(REQUEST, h.events);
    expect(handle.runId).toBe('run-1');
    expect(h.host.spawned[0]).toMatchObject({ file: 'pwsh.exe', args: ['-c', 'dotnet test'], cwd: 'C:\\work' });
    expect(h.registry.isOwnedBy('run-1', 7)).toBe(true);
    h.service.hostData('run-1', 'Passed!');
    expect(h.heard).toEqual(['data:Passed!']);
    expect(h.host.acks).toEqual([{ sessionId: 'run-1', bytes: 7 }]);
    expect(h.emitted).toEqual([]);
    h.service.hostExit('run-1', 0);
    expect(h.heard).toEqual(['data:Passed!', 'exit:0']);
    expect(h.registry.has('run-1')).toBe(false);
  });

  it('refuses a folder that is not there', async () => {
    const h = harness();
    await expect(h.runs.run({ ...REQUEST, cwd: 'C:\\gone' }, h.events)).rejects.toThrow('no folder');
    expect(h.host.spawned).toEqual([]);
  });

  it('hands the same session to the panel of its window, with what it printed', async () => {
    const h = harness();
    await h.runs.run(REQUEST, h.events);
    h.service.hostData('run-1', 'line 1\r\n');
    expect(() => h.runs.adopt('run-1', 8, 80, 24)).toThrow('another window');
    const adopted = h.runs.adopt('run-1', 7, 80, 24);
    expect(adopted).toMatchObject({ sessionId: 'run-1', title: 'dotnet test', pid: 4242, replay: 'line 1\r\n' });
    expect(h.host.resized).toEqual([{ sessionId: 'run-1', cols: 80, rows: 24 }]);
    expect(h.heard).toEqual(['data:line 1\r\n', 'moved']);
    // From now on the panel has the output, the caller hears only the end.
    h.service.hostData('run-1', 'line 2');
    expect(h.heard).toEqual(['data:line 1\r\n', 'moved']);
    expect(h.emitted).toEqual([{ windowId: 7, event: 'data', data: { sessionId: 'run-1', chunk: 'line 2', seq: 1 } }]);
    expect(() => h.runs.adopt('run-1', 7, 80, 24)).toThrow('no such run');
    h.service.hostExit('run-1', 1);
    expect(h.heard.at(-1)).toBe('exit:1');
  });

  it('keeps only the newest output for the panel', async () => {
    const h = harness();
    await h.runs.run(REQUEST, h.events);
    h.service.hostData('run-1', 'a'.repeat(RUN_REPLAY_LIMIT));
    h.service.hostData('run-1', 'END');
    expect(h.runs.adopt('run-1', 7, 80, 24).replay.endsWith('END')).toBe(true);
  });

  it('stops the process tree, then the session', async () => {
    const h = harness();
    const handle = await h.runs.run(REQUEST, h.events);
    await handle.stop();
    // Resolved only now: the tree is down and the PTY was told.
    expect(h.host.order).toEqual(['tree:4242', 'pty:run-1']);
  });

  it('ends the PTY also when its tree could not be ended', async () => {
    const h = harness(() => Promise.reject(new Error('taskkill')));
    const handle = await h.runs.run(REQUEST, h.events);
    await expect(handle.stop()).rejects.toThrow('taskkill');
    expect(h.host.killed).toEqual(['run-1']);
  });

  it('stops every run of a closed window', async () => {
    const h = harness();
    await h.runs.run(REQUEST, h.events);
    await h.page.left(8, true);
    expect(h.trees).toEqual([]);
    await h.page.left(7, true);
    expect(h.trees).toEqual([4242]);
  });

  it('ends a closed window\'s trees before their PTYs, even when taskkill takes its time', async () => {
    let finish: () => void = () => undefined;
    const h = harness(() => new Promise<void>((resolve) => (finish = resolve)));
    await h.runs.run(REQUEST, h.events);
    h.registry.add('old-shell', 7, 'pwsh');
    h.registry.started('old-shell', 77);
    const ended = h.page.left(7, true);
    await Promise.resolve();
    expect(h.host.order).not.toContain('pty:run-1');
    // The same window's next page has a shell by the time the tree is down: that one stays.
    h.registry.add('new-shell', 7, 'pwsh');
    finish();
    await ended;
    expect(h.host.order).toEqual(['shell-tree:77', 'pty:old-shell', 'tree:4242', 'pty:run-1']);
  });

  it('ends the whole tree of a run the panel took over when its pane closes', async () => {
    const h = harness();
    await h.runs.run(REQUEST, h.events);
    h.runs.adopt('run-1', 7, 80, 24);
    await h.service.kill({ sessionId: 'run-1' }, 7);
    expect(h.host.order).toEqual(['tree:4242', 'pty:run-1']);
  });

  it('ends a shell the owner closes with everything it started, then its PTY', async () => {
    const h = harness();
    h.registry.add('shell-1', 7, 'pwsh');
    h.registry.started('shell-1', 88);
    await h.service.kill({ sessionId: 'shell-1' }, 7);
    expect(h.host.order).toEqual(['shell-tree:88', 'pty:shell-1']);
  });

  it('leaves the family to the hangup of the PTY where no tree end is given', async () => {
    const h = harness();
    h.registry.add('shell-1', 7, 'bash');
    h.registry.started('shell-1', 88);
    await new SessionEnd({ host: h.host, registry: h.registry, runs: h.runs }).end('shell-1');
    expect(h.host.order).toEqual(['pty:shell-1']);
  });

  it('ends a run whose window went while its shell was starting', async () => {
    const h = harness();
    let started: () => void = () => undefined;
    const spawn = h.host.spawn.bind(h.host);
    h.host.spawn = async (request) => {
      await new Promise<void>((resolve) => (started = resolve));
      return spawn(request);
    };
    const running = h.runs.run(REQUEST, h.events);
    await vi.waitFor(() => expect(h.registry.has('run-1')).toBe(true));
    await h.page.left(7, true);
    started();
    await running;
    expect(h.trees).toEqual([4242]);
  });

  it('ends every run tree, waited for, before the PTY host goes at quit', async () => {
    const h = harness();
    await h.runs.run(REQUEST, h.events);
    endBeforeQuit(h.runs, false, () => void h.host.order.push('dispose'));
    expect(h.host.order).toEqual(['tree-now:4242', 'pty:run-1', 'dispose']);
  });

  it('says what the command left running after its end, and Stop ends that', async () => {
    const h = harness(undefined, jobOf);
    const handle = await h.runs.run(REQUEST, h.events);
    expect(h.host.order).toEqual(['assign:4242<11']);
    h.service.hostExit('run-1', 0);
    await h.leftovers.look();
    expect(h.heard).toEqual(['exit:0', 'left:MyApp']);
    // The window went: an app the step started stays open.
    await h.page.left(7, true);
    expect(h.leftovers.programs()).toEqual(['MyApp']);
    await handle.stop();
    expect(h.heard.at(-1)).toBe('left:');
    expect(h.host.order).toEqual(['assign:4242<11', 'job', 'close']);
  });

  it('stops a running command by its job alone, once, and shows nothing left', async () => {
    const h = harness(undefined, jobOf);
    const handle = await h.runs.run(REQUEST, h.events);
    await Promise.all([handle.stop(), handle.stop()]);
    h.service.hostExit('run-1', 1);
    await h.leftovers.look();
    expect(h.host.order).toEqual(['assign:4242<11', 'job', 'close', 'pty:run-1']);
    expect(h.heard).toEqual(['exit:1']);
  });

  it('falls back to the process tree when the shell could not be put into a job', async () => {
    const h = harness(undefined, (host) => jobOf(host, false));
    const handle = await h.runs.run(REQUEST, h.events);
    await handle.stop();
    expect(h.host.order).toEqual(['assign:4242<11', 'close', 'tree:4242', 'pty:run-1']);
  });

  it('ends at quit by their jobs what runs and what was left', async () => {
    const running = harness(undefined, jobOf);
    await running.runs.run(REQUEST, running.events);
    running.runs.stopAllNow(false);
    expect(running.host.order.slice(1)).toEqual(['jobs-now:job-1', 'pty:run-1']);
    const left = harness(undefined, jobOf);
    await left.runs.run(REQUEST, left.events);
    left.service.hostExit('run-1', 0);
    left.runs.stopAllNow(true);
    expect(left.host.order.slice(1)).toEqual(['jobs-now:job-1']);
  });

  it('leaves at quit what ended commands left when nobody was asked', async () => {
    const h = harness(undefined, jobOf);
    await h.runs.run(REQUEST, h.events);
    h.service.hostExit('run-1', 0);
    h.runs.stopAllNow(false);
    expect(h.host.order.slice(1)).toEqual([]);
  });

  it('never ends the shell by its number once its job was tried: it may be somebody else by now', async () => {
    const stopped = harness(undefined, (host) => jobOf(host, true, false));
    const handle = await stopped.runs.run(REQUEST, stopped.events);
    await handle.stop();
    expect(stopped.host.order).toEqual(['assign:4242<11', 'job', 'pty:run-1']);
    // What could not be ended is shown like any leftover.
    stopped.service.hostExit('run-1', 1);
    await stopped.leftovers.look();
    expect(stopped.heard).toEqual(['exit:1', 'left:MyApp']);
    stopped.leftovers.release();

    const quit = harness(undefined, jobOf, 'left');
    await quit.runs.run(REQUEST, quit.events);
    quit.runs.stopAllNow(true);
    expect(quit.host.order.slice(1)).toEqual(['jobs-now:job-1', 'pty:run-1']);
  });

  it('ends the process tree when the holder of the job is gone, but only while the shell runs', async () => {
    const h = harness(undefined, (host) => jobOf(host, true, null));
    await (await h.runs.run(REQUEST, h.events)).stop();
    expect(h.trees).toEqual([4242]);

    const ended = harness(undefined, (host) => {
      const job = jobOf(host, true, null);
      return { ...job, end: async () => (ended.service.hostExit('run-1', 1), null) };
    });
    await (await ended.runs.run(REQUEST, ended.events)).stop();
    expect(ended.trees).toEqual([]);

    const quit = harness(undefined, jobOf, 'unreachable');
    await quit.runs.run(REQUEST, quit.events);
    quit.runs.stopAllNow(false);
    expect(quit.host.order.slice(1)).toEqual(['jobs-now:job-1', 'tree-now:4242', 'pty:run-1']);
  });

  it('tells a run that still goes from any other session', async () => {
    const h = harness();
    await h.runs.run(REQUEST, h.events);
    expect(h.runs.isLive('run-1')).toBe(true);
    expect(h.runs.isLive('shell-1')).toBe(false);
    h.service.hostExit('run-1', 0);
    expect(h.runs.isLive('run-1')).toBe(false);
  });

  it('ends a run whole, and only the PTY of a shell, when the page is loaded anew', async () => {
    const h = harness();
    await h.runs.run(REQUEST, h.events);
    h.registry.add('shell-1', 7, 'pwsh');
    h.registry.started('shell-1', 88);
    await h.page.left(7, false);
    expect(h.host.order).toEqual(['pty:shell-1', 'tree:4242', 'pty:run-1']);
  });
});
