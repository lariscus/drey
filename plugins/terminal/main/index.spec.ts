import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandRunner, MainPluginContext } from '../../../shared/plugin-api';
import type { HostConnection } from './host-connection';
import type { RunJob } from './run-job/run-job';

/** What a quit does with what an ended command left, through the plugin's own wiring: the guard, the answer, the end. */

const fakes = vi.hoisted(() => ({ endJobsNow: vi.fn((_names: readonly string[]) => new Map()), killTreeNow: vi.fn((_pid: number) => null), toHost: undefined as undefined | ((message: unknown) => void), programs: ['MyApp'], leave: (): void => undefined }));

vi.mock('electron', () => ({ webContents: { fromId: (id: number) => ({ id, once: () => undefined, on: (event: string, run: () => void) => event === 'did-navigate' && (fakes.leave = run) }) } }));
vi.mock('./tree-kill', () => ({ killProcessTree: async () => null, killProcessTreeNow: fakes.killTreeNow, endsByItself: () => true }));
vi.mock('./run-job/run-job', () => ({
  endJobsNow: fakes.endJobsNow,
  RunJobs: class {
    async open(): Promise<RunJob> {
      return { name: 'job-1', assign: async () => true, programs: async () => fakes.programs, end: async () => true, close: () => undefined };
    }
  },
}));
vi.mock('./utility-host-launcher', () => ({
  UtilityHostLauncher: class {
    async start(): Promise<HostConnection> {
      let hear: (message: unknown) => void = () => undefined;
      fakes.toHost = (message) => hear(message);
      return {
        pid: 11,
        postMessage: (message) => {
          if (message.type === 'spawn') {
            hear({ type: 'reply', reqId: message.reqId, ok: true, value: { pid: 4242, title: 'shell' } });
          }
        },
        onMessage: (listener) => void (hear = listener),
        onExit: () => undefined,
        kill: () => undefined,
      };
    }
  },
}));

let root = '';
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-index-'));
  fakes.endJobsNow.mockClear();
  fakes.killTreeNow.mockClear();
  fakes.programs = ['MyApp'];
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

async function terminal(confirmClose: boolean, answer: number, workspaces?: () => readonly object[]) {
  let runner!: CommandRunner;
  let guard!: () => Promise<boolean>;
  let ends!: () => Promise<string | null>;
  let quit!: () => void;
  const handlers = new Map<string, (payload: unknown, windowId: number) => unknown>();
  const ask = vi.fn(async (_question: { detail?: string }) => answer);
  const ctx = {
    pluginId: 'terminal',
    app: { userRoot: root, onMainWindowCreated: () => undefined, onWillQuit: (run: () => void) => (quit = run), registerQuitGuard: (run: () => Promise<boolean>, says: () => Promise<string | null>) => ([guard, ends] = [run, says]), ask },
    ipc: { handle: (name: string, run: (payload: unknown, windowId: number) => unknown) => void handlers.set(name, run), emitTo: () => undefined },
    terminal: { registerCommandRunner: (one: CommandRunner) => (runner = one) },
    config: { get: async (key: string) => (key.toLowerCase().includes('close') ? confirmClose : undefined) },
    vault: { listVaults: async () => [], listWorkspaces: async () => workspaces?.() ?? [] },
    i18n: { t: (key: string, values?: object) => `${key} ${JSON.stringify(values ?? {})}` },
    service: { register: () => ({ home: root, start: async () => 'nothing' }) },
    log: () => undefined,
  } as unknown as MainPluginContext;
  await (await import('./index')).default.activate(ctx);
  const { runId } = await runner.run({ command: 'start', cwd: root, windowId: 7, title: 'start' }, { data: () => undefined, moved: () => undefined, exit: () => undefined });
  if (workspaces === undefined) {
    fakes.toHost?.({ type: 'exit', sessionId: runId, exitCode: 0 });
  }
  return { guard, ends, quit: () => quit(), ask, runId, call: async (name: string, payload: unknown) => handlers.get(name)!(payload, 7) };
}

/** The page tells what it shows, goes, and the next one asks what is kept. */
describe('the terminals of a project that was removed', () => {
  it.each([
    { notes: 'only', back: 1 },
    { notes: 'also', back: 0 },
  ] as const)('that is the notes folder ($notes) come back to the open project: $back', async ({ notes, back }) => {
    let front = 'a';
    const { call, runId } = await terminal(true, 0, () => [{ id: 'a', active: front === 'a', notes }, { id: 'b', active: front === 'b' }]);
    await call('layout', { tabs: [], active: 0 });
    front = 'b';
    fakes.leave();
    expect(await call('kept', undefined)).toMatchObject({ sessions: back === 1 ? [runId] : [], elsewhere: back === 0 });
  });
});

describe('quitting while something an ended command left still runs', () => {
  it('says before an installation that it ends, and asks nothing', async () => {
    const { ends, ask } = await terminal(true, 0);
    expect(await ends()).toBe('terminal.quit.left {"programs":"MyApp"}');
    expect(ask).not.toHaveBeenCalled();
  });

  it('names it in the question, and ends it on Quit', async () => {
    const { guard, quit, ask } = await terminal(true, 0);
    expect(await guard()).toBe(true);
    expect(ask.mock.calls[0]?.[0].detail).toBe('terminal.quit.left {"programs":"MyApp"}');
    quit();
    expect(fakes.endJobsNow).toHaveBeenCalledExactlyOnceWith(['job-1']);
  });

  it('leaves it running when the question is switched off', async () => {
    const { guard, quit, ask } = await terminal(false, 0);
    expect(await guard()).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    quit();
    expect(fakes.endJobsNow).toHaveBeenCalledExactlyOnceWith([]);
  });

  // `taskkill` takes 6 s where Windows is slow to list its processes, and the quit stood still for it.
  it.each([
    { programs: [], confirmClose: true, walks: 0 },
    { programs: ['MyApp'], confirmClose: true, walks: 1 },
    { programs: [], confirmClose: false, walks: 1 },
  ])('leaves the end to the host when nothing was found running: $programs, asked $confirmClose', async ({ programs, confirmClose, walks }) => {
    fakes.programs = programs;
    const { guard, quit } = await terminal(confirmClose, 0);
    expect(await guard()).toBe(true);
    quit();
    expect(fakes.killTreeNow).toHaveBeenCalledTimes(walks);
  });
});
