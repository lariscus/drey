// i18n: catalog
import type { DreyPluginApi, TerminalAppearance, TerminalHandle, Unsubscribe } from '../../../shared/plugin-api/renderer';
import { isSpawnFailure, type AdoptResult, type BusyResult, type SpawnFailure, type SpawnResult } from '../shared/protocol';
import { ClipboardAsk } from './clipboard-ask';
import { failureTextKey, invokeFailure, type PaneFailure } from './failure-reason';
import { fileLink } from './file-link';
import { FindBar } from './find-bar';
import { mayPaste } from './paste-ask';
import type { PaneState } from './tab-model';
import type { SessionRouter } from './session-router';
import type { TypeProblem } from './type-command';

/** What a pane tells the panel. */
export interface PaneSessionEvents {
  /** Title, busy or exit changed: redraw the tab and the status bar. */
  changed(): void;
  /** The terminal got focus. */
  focused(paneId: string): void;
  chord(paneId: string, event: KeyboardEvent): boolean;
  /** Whether anybody can see the panel, and with it the busy dots. */
  visible(): boolean;
  /** Where *New terminal* starts: a pane whose folder main refuses starts there instead, once (D-181). */
  startFolder?(): Promise<string | null>;
  /** A file is about to open from the output: a maximized panel would hide it. */
  opening?(): void;
}

/**
 * How often a live session is asked whether a program runs (the busy dot). Each question starts a helper process on
 * Windows, so it is asked only while the dot can be seen, and never twice at once; closing asks for itself.
 */
const BUSY_POLL_MS = 1500;
/** Main takes this much in one `write`; a longer paste goes in pieces. */
const WRITE_PIECE = 512 * 1024;

/**
 * One pane's terminal and its PTY session (req-601b): the xterm from
 * `api.ui.terminal`, the `spawn` / `write` / `resize` / `ack` / `kill`
 * invokes of req-601a and the routed `data` / `exit` events. Output is
 * acknowledged from xterm's write callback with the frame's `chunk.length`,
 * so main's watermarks pause a flood (ADR-0122 §8).
 */
export class PaneSession {
  readonly element: HTMLElement;
  private readonly screen: HTMLElement;
  private readonly overlay: HTMLElement;
  /** The find bar and a program's question about the clipboard, over the top right of the output. */
  private readonly top: HTMLElement;
  private readonly clipboard: ClipboardAsk;
  private findBar: FindBar | null = null;
  private terminal: TerminalHandle | null = null;
  private sessionId: string | null = null;
  /** Where the shell started, as main says. A program that changes folder later tells nobody. */
  private folder: string | null = null;
  private unroute: (() => void) | null = null;
  private readonly offs: Unsubscribe[] = [];
  private busyTimer: ReturnType<typeof setInterval> | null = null;
  private busyAsked = false;
  private resizeObserver: ResizeObserver | null = null;
  private disposed = false;
  private movedFolder = false;
  /** Old output is being drawn: what the terminal answers to a question in it was answered long ago. */
  private replaying = false;
  /** A key is still down from what opened this pane with a command: its repeats must not run the command. */
  private heldOver = false;
  /** What became of the command to type: null once it stands at the prompt (and for a pane without one). */
  typed: Promise<TypeProblem | null> = Promise.resolve(null);

  constructor(
    private readonly api: DreyPluginApi,
    readonly pane: PaneState,
    private readonly router: SessionRouter,
    private readonly events: PaneSessionEvents,
  ) {
    this.element = document.createElement('div');
    this.element.className = 'term-pane';
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', api.i18n.t('terminal.pane.label', { profile: pane.profileName }));
    this.screen = document.createElement('div');
    this.screen.className = 'term-screen';
    this.overlay = document.createElement('div');
    this.overlay.className = 'term-overlay';
    this.overlay.hidden = true;
    this.top = document.createElement('div');
    this.top.className = 'term-top';
    this.clipboard = new ClipboardAsk(api, this.top, pane.profileName, () => this.focus());
    this.element.append(this.screen, this.overlay, this.top);
  }

  /** Builds the terminal (the first one loads xterm) and starts the shell, or, with `runId`, takes that command run (req-988). `command` is typed at the first prompt, not run. */
  async start(appearance: TerminalAppearance = {}, runId?: string, command?: string): Promise<void> {
    this.heldOver = command !== undefined;
    let terminal: TerminalHandle;
    try {
      terminal = await this.api.ui.terminal.create(this.screen, {
        ...appearance,
        onChord: (event) => this.isHeldOver(event) || this.events.chord(this.pane.id, event),
        onFind: () => this.find(),
        onPaste: async (paste) => {
          const allowed = await mayPaste(this.api, paste);
          this.focus();
          return allowed;
        },
        onClipboardWrite: (text) => this.clipboard.allows(text),
        onFileLink: (link) => fileLink(this.api, link, this.folder ?? this.pane.cwd, () => this.events.opening?.()),
      });
    } catch (error) {
      // The terminal itself could not be built (its chunk did not load): the pane says so, Restart tries again.
      console.error('[terminal] could not create the terminal', error);
      this.typed = Promise.resolve('view');
      this.showFailed('view', () => void this.start(appearance));
      this.events.changed();
      return;
    }
    this.showOverlay(null);
    if (this.disposed) {
      terminal.dispose();
      return;
    }
    this.terminal = terminal;
    this.findBar = new FindBar(this.api, terminal);
    this.top.prepend(this.findBar.element);
    this.offs.push(
      terminal.onData((data) => this.write(data)),
      terminal.onTitleChange((title) => {
        // ConPTY's first title is the shell's executable path: the tab keeps the profile name then.
        this.pane.title = /\.exe$/i.test(title.trim()) ? null : title;
        this.events.changed();
      }),
      terminal.onResize(({ cols, rows }) => {
        if (this.sessionId !== null) {
          void this.api.backend.invoke('resize', { sessionId: this.sessionId, cols, rows });
        }
        this.events.changed();
      }),
      terminal.onFocus(() => this.events.focused(this.pane.id)),
    );
    this.resizeObserver = new ResizeObserver(() => this.fit());
    this.resizeObserver.observe(this.screen);
    await (runId === undefined ? this.spawn(command) : this.adopt(runId));
  }

  get size(): { cols: number; rows: number } | null {
    return this.terminal?.size ?? null;
  }

  get handle(): TerminalHandle | null {
    return this.terminal;
  }

  /** The session while its shell runs: what the ask before closing is about. */
  get liveSession(): string | null {
    return this.pane.exitCode === null ? this.sessionId : null;
  }

  fit(): void {
    if (this.terminal !== null && this.element.isConnected) {
      this.terminal.fit();
    }
  }

  focus(): void {
    this.terminal?.focus();
  }

  find(): void {
    this.findBar?.open();
  }

  setDimmed(dimmed: boolean): void {
    this.terminal?.setDimmed(dimmed);
  }

  /** Starts a new shell in the same pane after the last one exited. */
  async restart(): Promise<void> {
    this.pane.exitCode = null;
    this.pane.title = null;
    this.terminal?.clear();
    this.terminal?.write('\x1bc');
    await this.spawn();
    this.focus();
  }

  /** Ends the shell; the pane stays and shows its exit. */
  kill(): void {
    if (this.sessionId !== null) {
      void this.api.backend.invoke('kill', { sessionId: this.sessionId });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.kill();
    this.stopSession();
    this.resizeObserver?.disconnect();
    for (const off of this.offs.splice(0)) {
      off();
    }
    this.findBar?.dispose();
    this.terminal?.dispose();
    this.terminal = null;
    this.element.remove();
  }

  private isHeldOver(event: KeyboardEvent): boolean {
    this.heldOver &&= event.repeat;
    return this.heldOver;
  }

  private async spawn(command?: string): Promise<void> {
    const terminal = this.terminal;
    if (terminal === null) {
      return;
    }
    this.showOverlay(null);
    const { cols, rows } = terminal.fit();
    let answer: SpawnResult | SpawnFailure;
    try {
      answer = (await this.api.backend.invoke('spawn', {
        profileId: this.pane.profileId,
        cwd: this.pane.cwd,
        cols: Math.max(1, cols),
        rows: Math.max(1, rows),
        ...(this.pane.here === true ? { here: true } : {}),
        ...(command === undefined ? {} : { typed: command }),
      })) as SpawnResult | SpawnFailure;
    } catch (error) {
      // No main part to answer (the plugin switched on after Drey started) or a lost IPC.
      console.error('[terminal] could not start the shell', error);
      this.typed = Promise.resolve(invokeFailure(error));
      this.showFailed(invokeFailure(error), () => void this.spawn());
      this.events.changed();
      return;
    }
    // A command belongs to its folder, and so does a terminal opened in one: no other one takes its place.
    if (command === undefined && this.pane.here !== true && isSpawnFailure(answer) && (await this.moveToStartFolder(answer))) {
      return this.spawn();
    }
    if (isSpawnFailure(answer)) {
      // Main named the reason: no shell, a folder it refuses, node-pty that would not load, a stopped host.
      console.error(`[terminal] could not start the shell (${answer.failed}): ${answer.detail}`);
      this.typed = Promise.resolve(answer.failed);
      this.showFailed(answer.failed, () => void this.spawn());
      this.events.changed();
      return;
    }
    this.attach(answer);
    if (command !== undefined) {
      this.typed = this.api.backend.invoke('typed', { sessionId: answer.sessionId }).then((failure) => failure as TypeProblem | null, () => 'unknown' as const);
    }
  }

  /**
   * Takes a command run another plugin started in this window (`terminal.takeRun`), or a terminal that ran on while
   * its workspace was not in front (ADR-0149): what it printed so far, then
   * its output from now on — the same session, so Stop, the quit guard and the exit are as for any shell.
   */
  private async adopt(runId: string): Promise<void> {
    const terminal = this.terminal;
    if (terminal === null) {
      return;
    }
    const { cols, rows } = terminal.fit();
    let answer: AdoptResult;
    try {
      answer = (await this.api.backend.invoke('adopt', { sessionId: runId, cols: Math.max(1, cols), rows: Math.max(1, rows) })) as AdoptResult;
    } catch (error) {
      // The run ended or was taken already: the pane offers a fresh shell instead.
      console.error('[terminal] could not take the run', error);
      this.showFailed(invokeFailure(error), () => void this.spawn());
      this.events.changed();
      return;
    }
    this.pane.title = answer.title === '' ? null : answer.title;
    this.replaying = true;
    terminal.write(answer.replay, () => {
      this.replaying = false;
    });
    if (answer.exitCode === undefined) {
      this.attach(answer);
    } else {
      this.exited(answer.exitCode);
    }
  }

  /** The pane's terminal now shows this session: its output, its exit, the busy dot. */
  private attach(result: SpawnResult | AdoptResult): void {
    const terminal = this.terminal;
    if (terminal === null || this.disposed) {
      void this.api.backend.invoke('kill', { sessionId: result.sessionId });
      return;
    }
    if (result.conptyBuild !== undefined) {
      terminal.setConpty(result.conptyBuild);
    }
    this.sessionId = result.sessionId;
    this.folder = result.cwd ?? null;
    // Once all that stood before is drawn: what an ended shell or old output wrote must not reach the clipboard.
    terminal.write('', () => {
      if (this.sessionId === result.sessionId) {
        this.clipboard.start();
      }
    });
    this.unroute = this.router.register(result.sessionId, {
      data: ({ chunk }) => terminal.write(chunk, () => this.ack(result.sessionId, chunk.length)),
      exit: ({ exitCode }) => this.exited(exitCode),
    });
    this.busyTimer = setInterval(() => void this.pollBusy(), BUSY_POLL_MS);
    this.events.changed();
  }

  /**
   * A folder main refuses (gone, or outside the open workspace — a saved
   * layout is the device's, not the workspace's): the pane moves to the start
   * folder once and keeps it. False when there is none or it is the same.
   */
  private async moveToStartFolder(answer: SpawnFailure): Promise<boolean> {
    if (this.movedFolder || (answer.failed !== 'folder_missing' && answer.failed !== 'folder_outside')) {
      return false;
    }
    this.movedFolder = true;
    const folder = (await this.events.startFolder?.()) ?? null;
    if (folder === null || folder === this.pane.cwd || this.disposed) {
      return false;
    }
    console.warn(`[terminal] ${answer.detail}: starting in the workspace's start folder instead`);
    this.pane.cwd = folder;
    this.events.changed();
    return true;
  }

  private write(data: string): void {
    if (this.sessionId !== null && this.pane.exitCode === null && !this.replaying) {
      for (let at = 0; at < data.length; ) {
        // Never between the two halves of a character outside the basic plane.
        const end = at + WRITE_PIECE;
        const piece = data.slice(at, /[\ud800-\udbff]/.test(data.charAt(end - 1)) ? end + 1 : end);
        void this.api.backend.invoke('write', { sessionId: this.sessionId, data: piece });
        at += piece.length;
      }
    }
  }

  private ack(sessionId: string, bytes: number): void {
    if (this.sessionId === sessionId) {
      void this.api.backend.invoke('ack', { sessionId, bytes });
    }
  }

  private async pollBusy(): Promise<void> {
    const sessionId = this.sessionId;
    if (sessionId === null || this.busyAsked || !this.events.visible()) {
      return;
    }
    this.busyAsked = true;
    try {
      const { busy } = (await this.api.backend.invoke('busy', { sessionId })) as BusyResult;
      if (busy !== this.pane.busy && this.sessionId === sessionId) {
        this.pane.busy = busy;
        this.events.changed();
      }
    } catch {
      // A session that ended between two polls: the exit event says so.
    } finally {
      this.busyAsked = false;
    }
  }

  private exited(exitCode: number): void {
    this.stopSession();
    this.pane.exitCode = exitCode;
    this.pane.busy = false;
    this.showOverlay(exitCode);
    this.events.changed();
  }

  private stopSession(): void {
    if (this.busyTimer !== null) {
      clearInterval(this.busyTimer);
      this.busyTimer = null;
    }
    this.unroute?.();
    this.unroute = null;
    this.sessionId = null;
    this.clipboard.stop();
  }

  /** The exited bar (*Exited (code)* and *Restart*), or none for `null`. */
  private showOverlay(exitCode: number | null): void {
    this.overlay.replaceChildren();
    this.overlay.hidden = exitCode === null;
    this.overlay.classList.remove('term-overlay--failed');
    if (exitCode === null) {
      return;
    }
    const text = document.createElement('span');
    text.className = 'term-exit-text';
    text.textContent = this.api.i18n.t('terminal.state.exited', { code: exitCode });
    const restart = document.createElement('button');
    restart.type = 'button';
    restart.className = 'btn term-restart';
    restart.textContent = this.api.i18n.t('terminal.action.restart');
    restart.addEventListener('click', () => void this.restart());
    this.overlay.append(text, restart);
  }

  /** The failed state: the reason in one sentence and *Restart*, which runs `retry`. */
  private showFailed(failure: PaneFailure, retry: () => void): void {
    this.overlay.replaceChildren(
      this.api.ui.state({
        kind: 'failed',
        text: this.api.i18n.t(failureTextKey(failure)),
        action: { label: this.api.i18n.t('terminal.action.restart'), run: retry },
      }),
    );
    this.overlay.classList.add('term-overlay--failed');
    this.overlay.hidden = false;
  }
}
