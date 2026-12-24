// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, PluginCommand, TerminalOptions } from '../../../shared/plugin-api/renderer';
import { TerminalPanel } from './terminal-panel';
import { registerTypeCommand } from './type-command';

/** The commands other plugins run, over the real panel and a fake main. */

const off = (): void => undefined;
let invoked: [string, unknown][];
let toasts: string[];
let options: TerminalOptions[];
let answers: Record<string, () => unknown>;
let commands: Map<string, PluginCommand>;

beforeEach(() => {
  [invoked, toasts, options, commands] = [[], [], [], new Map()];
  let n = 0;
  answers = { checkTyped: () => ({ profileId: 'pwsh', profileName: 'PowerShell' }), spawn: () => ({ sessionId: `s${++n}`, title: '', pid: 1 }) };
  vi.stubGlobal('ResizeObserver', class {
    observe = off;
    disconnect = off;
  });
  const api = {
    i18n: { t: (key: string) => key },
    settings: { get: async () => undefined, set: async () => undefined },
    commands: { register: (command: PluginCommand) => void commands.set(command.id, command) },
    ui: {
      icon: () => document.createElement('span'),
      state: () => document.createElement('div'),
      toast: ({ text }: { text: string }) => void toasts.push(text),
      createStatusItem: () => ({ update: off }),
      onPanelMaximizedChange: () => off,
      panelMaximized: () => false,
      revealWidget: off,
      terminal: {
        create: async (_el: HTMLElement, given: TerminalOptions) => {
          options.push(given);
          return { onData: () => off, onTitleChange: () => off, onResize: () => off, onFocus: () => off, onSearchResults: () => off, write: off, fit: () => ({ cols: 80, rows: 24 }), focus: off, setDimmed: off, dispose: off, size: null };
        },
      },
    },
    backend: {
      invoke: async (method: string, payload: unknown) => {
        invoked.push([method, payload]);
        return answers[method]?.() ?? null;
      },
    },
  } as unknown as DreyPluginApi;
  const panel = new TerminalPanel(api, { widgetId: 'terminal', profiles: async () => [], startFolder: async () => 'C:/v', restoredFolders: async () => (saved) => saved });
  panel.mount(document.createElement('div'));
  registerTypeCommand(api, panel);
});

const run = (id: string, payload: object = { command: 'git status', cwd: 'C:/v/repo' }): Promise<string | null> =>
  new Promise((answer) => commands.get(id)!.run({ ...payload, answer }));
const spawns = (): unknown[] => invoked.filter(([method]) => method === 'spawn').map(([, payload]) => payload);

describe('terminal.typeCommand', () => {
  it('opens a new terminal every time, and sends the command nowhere but with its start', async () => {
    await expect(run('terminal.typeCommand')).resolves.toBeNull();
    await expect(run('terminal.typeCommand')).resolves.toBeNull();
    const start = { profileId: 'pwsh', cwd: 'C:/v/repo', cols: 80, rows: 24, typed: 'git status' };
    expect(spawns()).toEqual([start, start]);
    expect(invoked.filter(([method]) => method === 'write')).toEqual([]);
    expect([...commands.values()].every(({ hidden }) => hidden)).toBe(true);
  });

  it('opens nothing for a refused command and says why', async () => {
    answers['checkTyped'] = () => ({ refused: 'lines' });
    await expect(run('terminal.typeCommand')).resolves.toBe('terminal.type.lines');
    expect(spawns()).toEqual([]);
    expect(toasts).toEqual(['terminal.type.lines']);
  });

  it('takes no other folder when main refuses this one, and says when the command was left out', async () => {
    vi.spyOn(console, 'error').mockImplementation(off);
    answers['typed'] = () => 'not_ready';
    await expect(run('terminal.typeCommand')).resolves.toBe('terminal.type.not_ready');
    answers['spawn'] = () => ({ failed: 'folder_missing', detail: '' });
    await expect(run('terminal.typeCommand')).resolves.toBe('terminal.state.failed_folder_missing');
    expect(spawns()).toHaveLength(2);
  });

  it('swallows the repeats of a key held since the click, until a fresh one', async () => {
    await run('terminal.typeCommand');
    const enter = (repeat: boolean): boolean => options[0]!.onChord!(new KeyboardEvent('keydown', { key: 'Enter', repeat }));
    expect([enter(true), enter(true), enter(false), enter(true)]).toEqual([true, true, false, false]);
  });
});

describe('terminal.canTypeCommand', () => {
  it('starts nothing and says nothing by itself; without the main part it names the restart', async () => {
    await expect(run('terminal.canTypeCommand')).resolves.toBeNull();
    answers['checkTyped'] = () => {
      throw new Error('plugin "terminal" has no active main entry');
    };
    await expect(run('terminal.canTypeCommand')).resolves.toBe('terminal.state.failed_off');
    await expect(run('terminal.canTypeCommand', { command: 42 })).resolves.toBe('terminal.state.failed_off');
    expect(invoked.at(-1)).toEqual(['checkTyped', { command: '', cwd: '' }]);
    expect([spawns(), toasts]).toEqual([[], []]);
  });
});
