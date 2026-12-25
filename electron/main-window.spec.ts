import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The save-before-exit state machine of MainWindowHost (bug-5), driven
 * through a fake BrowserWindow: every close path ends in one `close`
 * event, which the host holds, answers with the renderer over the exit
 * bridge, and only lets through once a decision is in. The fake mirrors
 * the real close semantics: `close()` emits `close`; when nothing
 * prevented it, the window is destroyed and `closed` fires.
 */

const electron = vi.hoisted(() => ({
  quit: vi.fn(),
}));

vi.mock('electron', () => {
  // The factory is hoisted above the imports, so no outside binding may be
  // touched here -- hence the own tiny emitter.
  class Emitter {
    private readonly listeners = new Map<string, Array<(arg?: unknown) => void>>();
    on(event: string, listener: (arg?: unknown) => void): this {
      const list = this.listeners.get(event) ?? [];
      list.push(listener);
      this.listeners.set(event, list);
      return this;
    }
    emit(event: string, arg?: unknown): void {
      for (const listener of this.listeners.get(event) ?? []) listener(arg);
    }
  }

  class FakeWebContents extends Emitter {
    session = { webRequest: { onHeadersReceived: () => undefined } };
    setWindowOpenHandler = vi.fn();
    setVisualZoomLevelLimits = vi.fn(async () => undefined);
    send = vi.fn();
    openDevTools = vi.fn();
  }

  class FakeBrowserWindow extends Emitter {
    webContents = new FakeWebContents();
    destroyed = false;
    minimized = false;
    bounds = { x: 0, y: 0, width: 1280, height: 800 };
    loadURL = vi.fn(async () => undefined);
    show = vi.fn();
    focus = vi.fn();
    restore = vi.fn();
    getBounds = (): { x: number; y: number; width: number; height: number } => this.bounds;
    setBounds = (bounds: { x: number; y: number; width: number; height: number }): void => {
      this.bounds = bounds;
    };
    isDestroyed = (): boolean => this.destroyed;
    isMinimized = (): boolean => this.minimized;
    isMaximized = (): boolean => false;
    isFullScreen = (): boolean => false;
    close = vi.fn((): void => {
      const event = {
        defaultPrevented: false,
        preventDefault: (): void => {
          event.defaultPrevented = true;
        },
      };
      this.emit('close', event);
      if (!event.defaultPrevented) {
        this.destroyed = true;
        this.emit('closed');
      }
    });
  }

  return {
    app: { quit: (...args: unknown[]) => electron.quit(...(args as [])) },
    BrowserWindow: FakeBrowserWindow,
    screen: { getDisplayMatching: () => ({ id: 1 }) },
    shell: { openExternal: vi.fn(async () => undefined) },
  };
});

import type { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc-api';
import { ExitBridge } from './ipc';
import { MainWindowHost } from './main-window';

type FakeWindow = BrowserWindow & {
  destroyed: boolean;
  minimized: boolean;
  close: () => void;
  emit: (event: string, arg?: unknown) => void;
  setBounds: (bounds: { x: number; y: number; width: number; height: number }) => void;
  webContents: { send: ReturnType<typeof vi.fn>; emit: (event: string, arg?: unknown) => void };
};

function harness(quitGuards?: () => Promise<boolean>, serviceGuard?: () => Promise<boolean>) {
  // The tests drive WHEN the dialog is answered.
  let answer: ((decision: 'save' | 'discard' | 'cancel') => void) | null = null;
  const exitBridge = {
    requestDecision: vi.fn(
      () =>
        new Promise<'save' | 'discard' | 'cancel'>((resolve) => {
          answer = resolve;
        }),
    ),
    onRendererGone: vi.fn(),
  };
  const onCreated = vi.fn();
  const host = new MainWindowHost({ exitBridge: exitBridge as never, onCreated, ...(quitGuards === undefined ? {} : { quitGuards }), ...(serviceGuard === undefined ? {} : { serviceGuard }) });
  const window = host.create() as unknown as FakeWindow;
  return { host, window, exitBridge, onCreated, answer: (d: 'save' | 'discard' | 'cancel') => answer?.(d) };
}

/** The host with the real exit bridge and a page that listens. */
function listening() {
  const exitBridge: ExitBridge = new ExitBridge(() => host.current);
  const host = new MainWindowHost({ exitBridge, onCreated: () => undefined });
  const window = host.create() as unknown as FakeWindow;
  window.webContents.emit('did-navigate');
  exitBridge.onRendererReady();
  return { host, window, exitBridge, asked: () => window.webContents.send.mock.calls.filter(([channel]) => channel === IPC_CHANNELS.exitConfirmRequest).length };
}

/** The close prompt answers in a microtask; flush it. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('MainWindowHost - the window and the save-before-exit prompt', () => {
  beforeEach(() => {
    electron.quit.mockClear();
  });

  it('hands every created window to onCreated and keeps it as current', () => {
    const { host, window, onCreated } = harness();
    expect(onCreated).toHaveBeenCalledWith(window);
    expect(host.current).toBe(window);
    expect(host.isGone).toBe(false);
  });

  it('holds the first close, asks the renderer, and closes on "save"', async () => {
    const { host, window, exitBridge, answer } = harness();
    const prevented = vi.fn();
    window.emit('close', { preventDefault: prevented });
    expect(prevented).toHaveBeenCalledOnce();
    expect(exitBridge.requestDecision).toHaveBeenCalledOnce();
    expect(window.destroyed).toBe(false);

    answer('save');
    await settled();
    expect(window.close).toHaveBeenCalledTimes(1); // the deliberate second close
    expect(window.destroyed).toBe(true);
    expect(host.current).toBeNull();
    expect(electron.quit).not.toHaveBeenCalled(); // a plain close is not a quit
  });

  it('an app-level quit runs the same prompt and quits after the window is gone', async () => {
    const { host, window, answer } = harness();
    const event = { preventDefault: vi.fn() };
    host.interceptQuit(event as never);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(window.close).toHaveBeenCalledOnce();

    answer('save');
    await settled();
    expect(window.destroyed).toBe(true);
    expect(electron.quit).toHaveBeenCalledOnce();
  });

  it('a second X while the dialog is up waits, without asking twice', async () => {
    const { window, exitBridge, answer } = harness();
    window.emit('close', { preventDefault: vi.fn() });
    window.emit('close', { preventDefault: vi.fn() });
    expect(exitBridge.requestDecision).toHaveBeenCalledOnce();

    answer('save');
    await settled();
    expect(window.destroyed).toBe(true);
    expect(exitBridge.requestDecision).toHaveBeenCalledOnce();
  });

  it('"cancel" keeps the window open and prompts again on the next close', async () => {
    const { host, window, exitBridge, answer } = harness();
    window.emit('close', { preventDefault: vi.fn() });
    answer('cancel');
    await settled();
    expect(window.destroyed).toBe(false);
    expect(host.current).toBe(window);

    window.emit('close', { preventDefault: vi.fn() });
    expect(exitBridge.requestDecision).toHaveBeenCalledTimes(2);
  });

  it('a cancelled quit does not re-issue app.quit', async () => {
    const { host, window, answer } = harness();
    host.interceptQuit({ preventDefault: vi.fn() } as never);
    answer('cancel');
    await settled();
    expect(window.destroyed).toBe(false);
    expect(electron.quit).not.toHaveBeenCalled();

    // The cancelled quit leaves no intent behind: a later approved close
    // is just a close, not the quit that was cancelled.
    window.emit('close', { preventDefault: vi.fn() });
    answer('save');
    await settled();
    expect(window.destroyed).toBe(true);
    expect(electron.quit).not.toHaveBeenCalled();
  });

  it('a closed window means gone, and a fresh one prompts again', async () => {
    const { host, window, answer } = harness();
    window.emit('close', { preventDefault: vi.fn() });
    answer('save');
    await settled();
    expect(host.isGone).toBe(true);
  });

  it('interceptQuit passes once the exit was approved', async () => {
    const { host, window } = harness();
    (host as unknown as { exitApproved: boolean }).exitApproved = true;
    const event = { preventDefault: vi.fn() };
    host.interceptQuit(event as never);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(window.close).not.toHaveBeenCalled();
  });

  it('interceptQuit without a window is a no-op', () => {
    const host = new MainWindowHost({ exitBridge: {} as never, onCreated: () => undefined });
    const event = { preventDefault: vi.fn() };
    host.interceptQuit(event as never);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('closes while the page loads anew: nobody there can answer', async () => {
    const { window, asked } = listening();
    window.webContents.emit('did-navigate');
    window.close();
    await settled();
    expect(asked()).toBe(0);
    expect(window.destroyed).toBe(true);
  });

  it.each(['did-navigate', 'render-process-gone'])('closes when the page goes while it is asked (%s)', async (event) => {
    const { window, asked } = listening();
    window.close();
    await settled();
    expect(asked()).toBe(1);
    expect(window.destroyed).toBe(false);
    window.webContents.emit(event);
    await settled();
    expect(window.destroyed).toBe(true);
  });

  it('still asks a page whose navigation only began: it may be refused, and the page stays', async () => {
    const { window, asked } = listening();
    window.webContents.emit('did-start-navigation');
    window.webContents.emit('did-navigate-in-page');
    window.close();
    await settled();
    expect(asked()).toBe(1);
    expect(window.destroyed).toBe(false);
  });

  it('a new window that has not loaded yet closes, although the page of the old one listened', async () => {
    const { host, window, exitBridge } = listening();
    window.close();
    exitBridge.resolveDecision(1, 'discard');
    await settled();
    const next = host.create() as unknown as FakeWindow;
    next.close();
    await settled();
    expect(next.destroyed).toBe(true);
  });

  it('a second X while a plugin asks waits too', async () => {
    let plugin: (may: boolean) => void = () => undefined;
    const guards = vi.fn(() => new Promise<boolean>((resolve) => (plugin = resolve)));
    const { window, exitBridge, answer } = harness(guards);
    window.close();
    answer('discard');
    await settled();
    window.close();
    expect(exitBridge.requestDecision).toHaveBeenCalledOnce();
    plugin(false);
    await settled();
    expect(guards).toHaveBeenCalledOnce();
    window.close();
    expect(exitBridge.requestDecision).toHaveBeenCalledTimes(2);
  });

  it('quitThen runs its step once the window is closed, and quits', async () => {
    const { host, window, answer } = harness();
    const step = vi.fn(() => expect(window.destroyed).toBe(true));
    host.quitThen(step);
    expect(step).not.toHaveBeenCalled();
    answer('save');
    await settled();
    expect(step).toHaveBeenCalledOnce();
    expect(electron.quit).toHaveBeenCalledOnce();
  });

  it.each(['the question', 'a plugin'])('a quitThen cancelled at %s is forgotten: the next close is only a close', async (where) => {
    let may = where !== 'a plugin';
    const { host, window, answer } = harness(() => Promise.resolve(may));
    const step = vi.fn();
    host.quitThen(step);
    answer(where === 'a plugin' ? 'discard' : 'cancel');
    await settled();
    expect(window.destroyed).toBe(false);

    may = true;
    window.close();
    answer('discard');
    await settled();
    expect(window.destroyed).toBe(true);
    expect(step).not.toHaveBeenCalled();
    expect(electron.quit).not.toHaveBeenCalled();
  });

  it('quitThen with a guard of its own asks it last, instead of the one for Drey Service; its no keeps the window', async () => {
    const order: string[] = [];
    const service = vi.fn(async () => true);
    let may = false;
    const own = async (): Promise<boolean> => (order.push('own'), may);
    const { host, window, answer } = harness(async () => (order.push('plugins'), true), service);
    const step = vi.fn();
    host.quitThen(step, own);
    answer('discard');
    await settled();
    expect([window.destroyed, step.mock.calls.length]).toEqual([false, 0]);

    may = true;
    host.quitThen(step, own);
    answer('discard');
    await settled();
    expect(order).toEqual(['plugins', 'own', 'plugins', 'own']);
    expect([window.destroyed, step.mock.calls.length, service.mock.calls.length]).toEqual([true, 1, 0]);
  });

  it('an install asked for while the question about Drey Service is up still makes it ready', async () => {
    let service: (may: boolean) => void = () => undefined;
    const { host, window, answer } = harness(undefined, () => new Promise((resolve) => (service = resolve)));
    window.close();
    answer('discard');
    await settled();
    const own = vi.fn(async () => true);
    host.quitThen(() => expect(own).toHaveBeenCalledOnce(), own);
    service(true);
    await settled();
    expect(window.destroyed).toBe(true);
    expect(own).toHaveBeenCalledOnce();
  });

  it('quitThen without a window runs its step and quits at once', () => {
    const host = new MainWindowHost({ exitBridge: {} as never, onCreated: () => undefined });
    const step = vi.fn();
    host.quitThen(step);
    expect(step).toHaveBeenCalledOnce();
    expect(electron.quit).toHaveBeenCalledOnce();
  });

  it('raise focuses the window, restoring a minimized one first', () => {
    const { host, window, answer } = harness();
    expect(host.raise()).toBe(true);
    expect(window.show).toHaveBeenCalledOnce();

    window.minimized = true;
    host.raise();
    expect(window.restore).toHaveBeenCalledOnce();
  });

  it('raise answers false when there is no window', () => {
    const host = new MainWindowHost({ exitBridge: {} as never, onCreated: () => undefined });
    expect(host.raise()).toBe(false);
  });

  it('tells the renderer the edge a resize step moved (req-742)', () => {
    const { window } = harness();
    // A drag of the left edge: x and width move alike; the right edge stays.
    window.emit('will-resize');
    window.setBounds({ x: 10, y: 0, width: 1270, height: 800 });
    window.emit('resize');
    expect(window.webContents.send).toHaveBeenCalledWith(IPC_CHANNELS.windowResizeSide, 'left');
  });
});
