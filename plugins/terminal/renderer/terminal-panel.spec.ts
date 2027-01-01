// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { TerminalPanel } from './terminal-panel';

/** The panel over a fake host: when its shells end, and when they do not. */

let calls: string[];
/** What main answers to a method, and what it was asked. */
let answers: Record<string, unknown>;
let payloads: Record<string, unknown[]>;
let written: string[];
let sizeSeen: () => void;

const PROFILE = { id: 'pwsh', name: 'PowerShell', isDefault: true, hidden: false };
const off = (): void => undefined;

function fakeApi(): DreyPluginApi {
  let n = 0;
  return {
    i18n: { t: (key: string) => key },
    settings: { get: () => Promise.resolve(undefined), set: () => Promise.resolve() },
    ui: {
      icon: () => document.createElement('span'),
      createStatusItem: () => ({ update: off }),
      onPanelMaximizedChange: () => off,
      panelMaximized: () => false,
      revealWidget: off,
      terminal: {
        create: () =>
          Promise.resolve({ onData: () => off, onTitleChange: () => off, onResize: () => off, onFocus: () => off, onSearchResults: () => off, fit: () => ({ cols: 80, rows: 24 }), focus: off, setDimmed: off, dispose: off, write: (text: string) => void (text !== '' && written.push(text)), size: null }),
      },
    },
    backend: {
      invoke: (method: string, payload: unknown) => {
        calls.push(method);
        (payloads[method] ??= []).push(payload);
        return Promise.resolve(method === 'spawn' ? { sessionId: `s${++n}`, title: '', pid: 1 } : (answers[method] ?? null));
      },
    },
  } as unknown as DreyPluginApi;
}

const panelOver = (api: DreyPluginApi): TerminalPanel =>
  new TerminalPanel(api, {
    widgetId: 'terminal',
    profiles: () => Promise.resolve([PROFILE as never]),
    startFolder: () => Promise.resolve('C:/v'),
    restoredFolders: () => Promise.resolve((saved: string) => saved),
  });

beforeEach(() => {
  [calls, written, answers, payloads] = [[], [], {}, {}];
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) {
      sizeSeen = callback;
    }
    observe = off;
    disconnect = off;
  });
});

describe('the Terminal panel taken off the page', () => {
  it('keeps its shells and shows the same ones where it is mounted next', async () => {
    const api = fakeApi();
    const panel = panelOver(api);
    const first = document.createElement('div');
    const leave = panel.mount(first);
    await panel.newTerminal();
    const shell = first.querySelector('.term-pane');
    expect(shell).not.toBeNull();
    leave();
    expect(calls).not.toContain('kill');
    const second = document.createElement('div');
    panel.mount(second);
    expect(second.querySelector('.term-pane')).toBe(shell);
    expect(calls.filter((method) => method === 'spawn')).toHaveLength(1);
    panel.dispose();
    expect(calls).toContain('kill');
    expect(sizeSeen).toBeTypeOf('function');
  });
});

describe('a switch of the workspace', () => {
  const leaf = (sessionId?: string) => ({ kind: 'leaf', profileId: 'pwsh', cwd: 'C:/v', ...(sessionId === undefined ? {} : { sessionId }) });

  it('hands main the tabs with their terminals, and ends none', async () => {
    const panel = panelOver(fakeApi());
    panel.mount(document.createElement('div'));
    await panel.newTerminal();
    await panel.handOver();
    expect(payloads['layout']!.at(-1)).toEqual({ tabs: [leaf('s1')], active: 0 });
    expect(calls).not.toContain('kill');
  });

  it('takes the terminals back on the return, each in its place, and starts none for them', async () => {
    const tabs = [{ kind: 'split', direction: 'right', ratio: 0.5, first: leaf('a'), second: leaf('b') }, leaf('c')];
    answers = { kept: { tabs, active: 0, sessions: ['a', 'b', 'c', 'run'], elsewhere: false }, adopt: { sessionId: 'x', title: '', pid: 1, replay: 'so far' } };
    const panel = panelOver(fakeApi());
    const el = document.createElement('div');
    panel.mount(el);
    await panel.newTerminal();
    expect((payloads['adopt'] as { sessionId: string }[]).map((p) => p.sessionId)).toEqual(['a', 'b', 'c', 'run']);
    expect(written).toEqual(['so far', 'so far', 'so far', 'so far']);
    expect(calls.filter((method) => method === 'spawn')).toHaveLength(1);
    await panel.handOver();
    expect((payloads['layout']!.at(-1) as { tabs: unknown[] }).tabs).toHaveLength(4);
  });

  it('does not open the tabs of the project whose terminals run on elsewhere a second time', async () => {
    answers = { kept: { tabs: [], active: 0, sessions: [], elsewhere: true } };
    const api = fakeApi();
    (api.settings as { get: unknown }).get = () => Promise.resolve({ tabs: [leaf(), leaf()], active: 0 });
    const panel = panelOver(api);
    panel.mount(document.createElement('div'));
    await panel.newTerminal();
    expect(calls.filter((method) => method === 'spawn')).toHaveLength(1);
  });

  it('puts terminals that were found late beside the tabs there are', async () => {
    answers = { kept: { tabs: [], active: 0, sessions: [], elsewhere: false }, adopt: { sessionId: 'late', title: '', pid: 1, replay: 'so far' } };
    const panel = panelOver(fakeApi());
    panel.mount(document.createElement('div'));
    await panel.newTerminal();
    answers['kept'] = { tabs: [leaf('late')], active: 0, sessions: ['late'], elsewhere: false };
    await panel.takeFound();
    await panel.handOver();
    expect(payloads['layout']!.at(-1)).toMatchObject({ tabs: [{ sessionId: 's1' }, { sessionId: 'late' }], active: 0 });
  });

  it('says of one that ended meanwhile that it did', async () => {
    answers = { kept: { tabs: [leaf('a')], active: 0, sessions: ['a'], elsewhere: false }, adopt: { sessionId: 'a', title: '', pid: 0, replay: 'done', exitCode: 3 } };
    const panel = panelOver(fakeApi());
    const el = document.createElement('div');
    panel.mount(el);
    Object.defineProperty(el.firstElementChild, 'clientHeight', { value: 200 });
    sizeSeen();
    await vi.waitFor(() => expect(calls).toContain('adopt'));
    await vi.waitFor(() => expect(written).toEqual(['done']));
    await panel.handOver();
    expect(payloads['layout']!.at(-1)).toEqual({ tabs: [leaf()], active: 0 });
  });
});

describe('the head of the panel', () => {
  it('names the shortcut *New terminal* has now', () => {
    let [shortcut, changed] = ['Ctrl Shift `', off];
    const api = { ...fakeApi(), i18n: { t: (key: string, params?: { shortcut?: string }) => `${key} ${params?.shortcut ?? ''}`.trim() }, commands: { shortcut: () => shortcut, onShortcutsChange: (listener: () => void) => ((changed = listener), off) } } as unknown as DreyPluginApi;
    const head = document.createElement('div');
    panelOver(api).header.mountTitle(head);
    const title = (): string => head.querySelector<HTMLButtonElement>('button[aria-label="terminal.cmd.new"]')!.title;
    expect(title()).toBe('terminal.action.with_shortcut Ctrl Shift `');
    shortcut = 'Ctrl K';
    changed();
    expect(title()).toBe('terminal.action.with_shortcut Ctrl K');
    shortcut = '';
    changed();
    expect(title()).toBe('terminal.cmd.new');
  });
});
