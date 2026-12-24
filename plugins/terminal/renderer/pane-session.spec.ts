// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, TerminalHandle } from '../../../shared/plugin-api/renderer';
import { PaneSession } from './pane-session';
import { SessionRouter } from './session-router';
import type { PaneState } from './tab-model';

class NoResizeObserver {
  observe(): void {}
  disconnect(): void {}
}

function fakeTerminal(): TerminalHandle {
  const off = () => undefined;
  return {
    onData: () => off,
    onTitleChange: () => off,
    onResize: () => off,
    onFocus: () => off,
    onSearchResults: () => off,
    write: off,
    fit: () => ({ cols: 80, rows: 24 }),
    setConpty: () => undefined,
    dispose: () => undefined,
  } as unknown as TerminalHandle;
}

function fakeApi(create: () => Promise<TerminalHandle>, invoke: (method: string, payload?: unknown) => Promise<unknown>): DreyPluginApi {
  return {
    i18n: { t: (key: string) => key },
    ui: {
      icon: () => document.createElement('span'),
      terminal: { create },
      state: ({ text, action }: { text: string; action: { label: string; run: () => void } }) => {
        const box = document.createElement('div');
        box.textContent = text;
        const button = document.createElement('button');
        button.textContent = action.label;
        button.addEventListener('click', () => action.run());
        box.append(button);
        return box;
      },
    },
    backend: { invoke: (method: string, payload?: unknown) => invoke(method, payload) },
  } as unknown as DreyPluginApi;
}

const PANE: PaneState = { id: 'p1', profileId: 'pwsh', profileName: 'PowerShell 7', cwd: 'C:\\v', title: null, exitCode: null, busy: false };
const EVENTS = { changed: () => undefined, focused: () => undefined, chord: () => false, visible: () => true };

describe('a pane whose terminal or shell cannot start (empty-pane defect)', () => {
  vi.stubGlobal('ResizeObserver', NoResizeObserver);
  afterEach(() => vi.restoreAllMocks());

  it('shows the failure with Restart when the terminal cannot be built, and Restart builds it again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const create = vi.fn<() => Promise<TerminalHandle>>()
      .mockRejectedValueOnce(new Error('chunk did not load'))
      .mockResolvedValue(fakeTerminal());
    const invoke = vi.fn(async () => ({ sessionId: 's1' }));
    const session = new PaneSession(fakeApi(create, invoke), { ...PANE }, new SessionRouter(), EVENTS);
    await session.start();
    const overlay = session.element.querySelector<HTMLElement>('.term-overlay')!;
    expect(overlay.hidden).toBe(false);
    expect(overlay.classList.contains('term-overlay--failed')).toBe(true);
    expect(overlay.textContent).toContain('terminal.state.failed');
    expect(invoke).not.toHaveBeenCalled();

    overlay.querySelector('button')!.click();
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('spawn', expect.objectContaining({ cwd: PANE.cwd })));
    expect(create).toHaveBeenCalledTimes(2);
    expect(overlay.hidden).toBe(true);
    session.dispose();
  });

  it('shows the failure with Restart when the shell is refused, and Restart spawns again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const invoke = vi.fn(async (method: string) => {
      if (method === 'spawn' && invoke.mock.calls.filter(([m]) => m === 'spawn').length === 1) {
        throw new Error('host lost');
      }
      return { sessionId: 's1' };
    });
    const session = new PaneSession(fakeApi(async () => fakeTerminal(), invoke), { ...PANE }, new SessionRouter(), EVENTS);
    await session.start();
    const overlay = session.element.querySelector<HTMLElement>('.term-overlay')!;
    expect(overlay.classList.contains('term-overlay--failed')).toBe(true);
    overlay.querySelector('button')!.click();
    await vi.waitFor(() => expect(overlay.hidden).toBe(true));
    session.dispose();
  });
});

describe('the failed pane names its reason (D-181)', () => {
  vi.stubGlobal('ResizeObserver', NoResizeObserver);
  afterEach(() => vi.restoreAllMocks());

  async function failedText(create: () => Promise<TerminalHandle>, invoke: (method: string) => Promise<unknown>): Promise<string> {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const session = new PaneSession(fakeApi(create, invoke), { ...PANE }, new SessionRouter(), EVENTS);
    await session.start();
    const overlay = session.element.querySelector<HTMLElement>('.term-overlay')!;
    expect(overlay.classList.contains('term-overlay--failed')).toBe(true);
    const text = overlay.firstElementChild!.firstChild!.textContent!;
    expect(overlay.querySelector('button')!.textContent).toBe('terminal.action.restart');
    session.dispose();
    return text;
  }

  it.each([
    ['shell', 'terminal.state.failed_shell'],
    ['folder_missing', 'terminal.state.failed_folder_missing'],
    ['folder_outside', 'terminal.state.failed_folder_outside'],
    ['module', 'terminal.state.failed_module'],
    ['host', 'terminal.state.failed_host'],
  ])("main's reason %s shows %s", async (failed, key) => {
    expect(await failedText(async () => fakeTerminal(), async () => ({ failed, detail: 'x' }))).toBe(key);
  });

  it('a terminal that cannot be built says its view did not load', async () => {
    expect(await failedText(() => Promise.reject(new Error('chunk')), async () => ({ sessionId: 's1' }))).toBe('terminal.state.failed_view');
  });

  it('a plugin without its main part says it is switched off until Drey restarts', async () => {
    const off = async (): Promise<unknown> => Promise.reject(new Error('plugin "terminal" has no active main entry'));
    expect(await failedText(async () => fakeTerminal(), off)).toBe('terminal.state.failed_off');
  });

  it('anything else keeps the general sentence', async () => {
    expect(await failedText(async () => fakeTerminal(), () => Promise.reject(new Error('lost')))).toBe('terminal.state.failed');
  });

  it("a pane whose saved folder is gone starts in the start folder, once (the owner's case)", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const cwds: string[] = [];
    const invoke = vi.fn(async (method: string, payload?: unknown) => {
      const cwd = (payload as { cwd?: string } | undefined)?.cwd ?? '';
      cwds.push(cwd);
      return cwd === 'E:/gone' ? { failed: 'folder_missing', detail: 'The start folder does not exist' } : { sessionId: 's1' };
    });
    const pane = { ...PANE, cwd: 'E:/gone' };
    const changed = vi.fn();
    const session = new PaneSession(fakeApi(async () => fakeTerminal(), invoke), pane, new SessionRouter(), {
      ...EVENTS,
      changed,
      startFolder: async () => 'E:/Work',
    });
    await session.start();
    expect(cwds).toEqual(['E:/gone', 'E:/Work']);
    expect(pane.cwd).toBe('E:/Work');
    expect(session.element.querySelector<HTMLElement>('.term-overlay')!.hidden).toBe(true);
    expect(changed).toHaveBeenCalled();
    session.dispose();
  });

  it('a refused folder with no other start folder names the reason', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const refuse = async (): Promise<unknown> => ({ failed: 'folder_outside', detail: 'x' });
    const session = new PaneSession(fakeApi(async () => fakeTerminal(), refuse), { ...PANE }, new SessionRouter(), {
      ...EVENTS,
      startFolder: async () => null,
    });
    await session.start();
    expect(session.element.querySelector('.term-overlay')!.textContent).toContain('terminal.state.failed_folder_outside');
    session.dispose();
  });

  it('Restart after a named failure spawns again and clears the state', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let first = true;
    const invoke = vi.fn(async () => {
      if (first) {
        first = false;
        return { failed: 'shell', detail: 'File not found' };
      }
      return { sessionId: 's1' };
    });
    const session = new PaneSession(fakeApi(async () => fakeTerminal(), invoke), { ...PANE }, new SessionRouter(), EVENTS);
    await session.start();
    const overlay = session.element.querySelector<HTMLElement>('.term-overlay')!;
    overlay.querySelector('button')!.click();
    await vi.waitFor(() => expect(overlay.hidden).toBe(true));
    expect(invoke).toHaveBeenCalledTimes(2);
    session.dispose();
  });
});

describe('the busy dot', () => {
  afterEach(() => void vi.useRealTimers());

  it('is asked for only while the panel can be seen, one question at a time', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('ResizeObserver', NoResizeObserver);
    let visible = false;
    let answer: (value: unknown) => void = () => undefined;
    const asked = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const pane = { ...PANE };
    const session = new PaneSession(
      fakeApi(async () => fakeTerminal(), async (method) => (method === 'busy' ? asked() : { sessionId: 's1' })),
      pane,
      new SessionRouter(),
      { ...EVENTS, visible: () => visible },
    );
    await session.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked).not.toHaveBeenCalled();

    visible = true;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked).toHaveBeenCalledTimes(1);
    answer({ busy: true });
    await vi.advanceTimersByTimeAsync(1500);
    expect(pane.busy).toBe(true);
    expect(asked).toHaveBeenCalledTimes(2);
    session.dispose();
  });
});
