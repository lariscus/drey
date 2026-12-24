/**
 * The window's IPC (req-165/166): each channel of the contract answered by
 * the service window process's main side. Arguments are checked here — the
 * renderer names runs, components and actions, never a URL or a path.
 */
import { clipboard, ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import {
  SERVICE_WINDOW_CHANNELS as CH,
  type ActionReply,
  type ComponentAction,
  type RunAction,
} from '../../shared/service-window/contract';
import { i18n } from '../../shared/i18n';
import type { Confirmations } from './confirmations';
import type { DreyLauncher } from './drey-launcher';
import type { ServiceCalls } from './service-calls';
import { isLive, logLineOf, sessionNameOf, sessionsOf, streamEventsOf, type SessionName } from './snapshot-map';
import type { SnapshotSource } from './snapshot-source';
import type { ServiceWindowController } from './window-controller';

const COMPONENT = /^[a-z][a-z0-9-]*$/;
const COMPONENT_ACTIONS: ReadonlySet<string> = new Set(['restart', 'stop', 'start']);
const RUN_ACTIONS: ReadonlySet<string> = new Set(['send', 'interrupt', 'resume', 'stop']);
const BAD = (): ActionReply => ({ ok: false, error: i18n.t('service_tray.error.bad_request') });

export interface WindowIpcDeps {
  readonly calls: ServiceCalls;
  readonly snapshots: SnapshotSource;
  readonly confirmations: Confirmations;
  readonly drey: DreyLauncher;
  readonly window: ServiceWindowController;
}

export class WindowIpc {
  constructor(private readonly deps: WindowIpcDeps) {}

  /** Only the service window's own page may call. */
  private fromWindow(event: IpcMainInvokeEvent): boolean {
    return this.deps.window.current?.webContents.id === event.sender.id;
  }

  private handle(channel: string, fn: (...args: unknown[]) => Promise<unknown>): void {
    ipcMain.handle(channel, (event, ...args: unknown[]) => (this.fromWindow(event) ? fn(...args) : Promise.reject(new Error(i18n.t('service_tray.error.not_window')))));
  }

  register(): void {
    const { calls, snapshots } = this.deps;
    this.handle(CH.snapshot, () => snapshots.snapshot());
    this.handle(CH.runs, async () => sessionsOf(await calls.runs(), new Date()));
    this.handle(CH.stream, (key) => this.named(key, async (run) => streamEventsOf(await calls.stream(run)), []));
    this.handle(CH.instruction, (key) => this.named(key, (run) => calls.instruction(run), null));
    this.handle(CH.logTail, async () => (await calls.logTail()).split('\n').map(logLineOf).filter((line) => line !== null));
    this.handle(CH.component, (id, action) => this.component(id, action));
    this.handle(CH.run, (key, action, text) => this.run(key, action, text));
    this.handle(CH.copyAttach, (key) => this.copyAttach(key));
    this.handle(CH.openWorktree, (key) => this.openWorktree(key));
    this.handle(CH.openDrey, async () => this.deps.drey.open());
    this.handle(CH.quitService, () => this.quitService());
    ipcMain.on(CH.windowControl, (event, action: unknown) => {
      const win = this.deps.window.current;
      if (win === null || win.webContents.id !== event.sender.id) {
        return;
      }
      if (action === 'minimize') {
        win.minimize();
      } else if (action === 'maximize') {
        if (win.isMaximized()) {
          win.unmaximize();
        } else {
          win.maximize();
        }
      } else if (action === 'close') {
        win.close();
      }
    });
  }

  /** Asks for the session the key names; `otherwise` for a key that names none. */
  private named<T>(key: unknown, ask: (run: SessionName) => Promise<T>, otherwise: T): Promise<T> {
    const run = sessionNameOf(key);
    return run === null ? Promise.resolve(otherwise) : ask(run);
  }

  private component(id: unknown, action: unknown): Promise<ActionReply> {
    if (typeof id !== 'string' || !COMPONENT.test(id) || !COMPONENT_ACTIONS.has(String(action))) {
      return Promise.resolve(BAD());
    }
    return this.deps.calls.component(id, action as ComponentAction);
  }

  private run(key: unknown, action: unknown, text: unknown): Promise<ActionReply> {
    const run = sessionNameOf(key);
    if (run === null || !RUN_ACTIONS.has(String(action))) {
      return Promise.resolve(BAD());
    }
    if (action === 'send' && (typeof text !== 'string' || text.trim() === '' || text.length > 100_000)) {
      return Promise.resolve(BAD());
    }
    return this.deps.calls.runAction(run, action as RunAction, action === 'send' ? (text as string) : undefined);
  }

  private async copyAttach(key: unknown): Promise<ActionReply> {
    const command = await this.named(key, (run) => this.deps.calls.attachCommand(run), null);
    if (command === null) {
      return { ok: false, error: i18n.t('service_tray.error.no_session') };
    }
    await clipboard.writeText(command);
    return { ok: true };
  }

  private async openWorktree(key: unknown): Promise<ActionReply> {
    const name = sessionNameOf(key);
    const run = name === null ? undefined : (await this.deps.calls.runs()).find(({ part, info }) => part === name.part && info['id'] === name.id);
    const worktree = run?.info['folder'];
    const dir = typeof worktree === 'string' ? worktree : '';
    if (dir === '') {
      return { ok: false, error: i18n.t('service_tray.error.no_worktree') };
    }
    const error = await shell.openPath(dir);
    return error === '' ? { ok: true } : { ok: false, error };
  }

  private async quitService(): Promise<ActionReply> {
    const live = (await this.deps.calls.runs()).filter(isLive).length;
    if (!(await this.deps.confirmations.quitService(live))) {
      return { ok: false, error: 'cancelled' };
    }
    return this.deps.calls.shutdown();
  }
}
