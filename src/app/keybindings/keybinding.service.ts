import { refuseTaken } from '../../../shared/taken-id';
import { warnInLog } from '../services/log.service';
import { ApplicationRef, Injectable, inject, signal } from '@angular/core';
import { deepEqual } from '../../../shared/deep-equal';
import { effectiveChord } from '../../../shared/keybindings';
import type { GlobalChord, GlobalShortcutStatus } from '../../../shared/ipc-api';
import { TERMINAL_KEPT_COMMANDS, insideTerminal } from '../../../shared/terminal/keys';
import { Chord, Command, formatChord, matchesChord, parseChord } from './command';
import { handleSelectAllKey } from './select-all-scope';
import { FIXED_SHORTCUTS, type FixedShortcut } from './fixed-shortcuts';

/**
 * The app's keyboard-command registry. Features `register()` a {@link Command}
 * with a default chord; this service owns the capture-phase `keydown`
 * listener that matches events against the chords in effect and invokes
 * the command, `preventDefault()`-ing so an editor keymap underneath never
 * also sees it.
 *
 * The chord in effect is the user's override if there is one (Settings →
 * Keyboard shortcuts, `keybindings.overrides`), else the
 * command's own. `setOverrides()` feeds the stored overrides in; the
 * chord index is rebuilt from the commands on every change, and the
 * `revision` signal lets menus and tooltips that print a chord
 * (`hint()`) follow at once.
 *
 * Capture phase is deliberate: `Mod+Shift+F` must reach the search panel
 * even while focus is inside CodeMirror, whose own keymap runs on the
 * target during the bubble phase.
 *
 * Mouse side buttons ride the same registry: a {@link Command.mouseButton}
 * (3 = XButton1/back, 4 = XButton2/forward) is matched by a capture-phase
 * `mouseup` listener — `mouseup` rather than `mousedown` so a press in the
 * middle of a drag never fires mid-gesture, and the event is swallowed so
 * Chromium's own back/forward history default action never runs.
 *
 * The matching `mousedown` is swallowed too (`preventDefault()` +
 * `stopPropagation()`, no command): CodeMirror places the caret in its own
 * mousedown listener, which is a regular listener, not a default action —
 * only stopping the propagation in the capture phase keeps the press away
 * from the editor DOM, so the caret never moves and no selection starts.
 *
 * Base commands are registered from `App`; plugins register theirs
 * through the plugin API (ADR-0044).
 *
 * A `global` command (SDK 1.37, req-74 W5a) is deliberately NOT matched
 * in-window: the OS-level `globalShortcut` registration also fires while
 * Drey is focused, so an in-window binding would run it twice. Main
 * pushes the press back (see `App`), which calls `run(id)` — the one
 * path a global command takes.
 */
@Injectable({ providedIn: 'root' })
export class KeybindingService {
  /** Every command as registered — its `keybinding` is its default chord. */
  private readonly commands = new Map<string, Command>();
  private overrides: Readonly<Record<string, string | null>> = {};
  private bindings: Array<{ chord: Chord; command: Command }> = [];
  private mouseBindings = new Map<number, Command>();
  private pauses = 0;
  private readonly app = inject(ApplicationRef);

  /** Bumped whenever a chord in effect may have changed. */
  private readonly revision = signal(0);

  /** The outcome of main's last system-wide registration round. */
  private readonly globalStatuses = signal<readonly GlobalShortcutStatus[]>([]);

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onKeydown, { capture: true });
      window.addEventListener('mousedown', this.onMousedown, { capture: true });
      window.addEventListener('mouseup', this.onMouseup, { capture: true });
    }
  }

  /** Adds a command. An id that is taken stays with the earlier command, as in the other registries of the base. */
  register(command: Command): void {
    if (this.commands.has(command.id)) {
      refuseTaken(warnInLog, 'command', command.id); // i18n-ignore: a log line's noun
      return;
    }
    this.commands.set(command.id, command);
    this.reindex();
  }

  /**
   * Removes a command -- only the very object that was registered under the id, so a later
   * registration of the same id survives the earlier owner's removal (a disabled plugin, req-606).
   */
  unregister(command: Command): void {
    if (this.commands.get(command.id) !== command) {
      return;
    }
    this.commands.delete(command.id);
    this.reindex();
  }

  /** The user's overrides (`keybindings.overrides`); a no-op when unchanged. */
  setOverrides(overrides: Readonly<Record<string, string | null>>): void {
    if (deepEqual(this.overrides, overrides)) {
      return;
    }
    this.overrides = { ...overrides };
    this.reindex();
  }

  /**
   * All registered commands, each with the chord IN EFFECT as its
   * `keybinding` (undefined when it has none) — the palette and the
   * shortcuts page list these. Reactive.
   */
  all(): Command[] {
    this.revision();
    return [...this.commands.values()].filter((command) => command.hidden !== true).map((command) => {
      const { keybinding: _default, ...rest } = command;
      const chord = this.resolve(command);
      return chord !== undefined ? { ...rest, keybinding: chord } : rest;
    });
  }

  /**
   * The shortcuts the registry knows but does not run -- the editor's own
   * keys and typing triggers. The shortcuts page and Settings list them
   * after the commands (req-484).
   */
  fixed(): readonly FixedShortcut[] {
    return FIXED_SHORTCUTS;
  }

  /** Whether a command with this id is registered. Reactive. */
  isRegistered(id: string): boolean {
    this.revision();
    return this.commands.has(id);
  }

  /** The command's own chord, before any override. */
  defaultChord(id: string): string | undefined {
    return this.commands.get(id)?.keybinding;
  }

  /** The chord in effect for a command. Reactive. */
  chordFor(id: string): string | undefined {
    this.revision();
    const command = this.commands.get(id);
    return command ? this.resolve(command) : undefined;
  }

  /** The chord in effect as the menus print it (`Ctrl Shift F`), `''` for none. Reactive. */
  hint(id: string): string {
    return formatChord(this.chordFor(id));
  }

  /**
   * The global commands with the chord in effect (SDK 1.37) — what `App`
   * pushes to main for system-wide registration. Reactive: re-read on
   * every registry or override change.
   */
  globalChords(): GlobalChord[] {
    this.revision();
    const out: GlobalChord[] = [];
    for (const command of this.commands.values()) {
      if (!command.global || command.hidden === true) {
        continue;
      }
      const chord = this.resolve(command);
      if (chord !== undefined) {
        out.push({ id: command.id, chord });
      }
    }
    return out;
  }

  /** Main's answer to the last global sync (see `App`); feeds the "in use" hint. */
  setGlobalStatuses(statuses: readonly GlobalShortcutStatus[]): void {
    this.globalStatuses.set(statuses);
  }

  /** Whether a global command's chord did not register — another program owns the combo. Reactive. */
  globalRegistrationFailed(id: string): boolean {
    const status = this.globalStatuses().find((entry) => entry.id === id);
    return status !== undefined && !status.registered;
  }

  /** A tooltip with the command's chord appended: `Toggle line numbers (Ctrl G)`. Reactive. */
  titled(label: string, id: string): string {
    const hint = this.hint(id);
    return hint ? `${label} (${hint})` : label;
  }

  /**
   * Stops matching chords until the returned function is called — the
   * Settings page's recorder needs the raw key press, not the command it
   * would run.
   */
  pause(): () => void {
    this.pauses++;
    let resumed = false;
    return () => {
      if (!resumed) {
        resumed = true;
        this.pauses--;
      }
    };
  }

  /**
   * Invokes a command by id (the palette / tests / cross-feature calls use
   * this). Unknown ids are a no-op; `payload` is passed through to the
   * command (see {@link Command.run}).
   */
  run(id: string, payload?: unknown): void {
    const command = this.commands.get(id);
    if (command !== undefined && !isBlocked(command)) {
      command.run(payload);
    }
  }

  /** Why the command cannot run now; `null` when it can. Reactive. */
  blocked(id: string): string | null {
    this.revision();
    return this.commands.get(id)?.blocked?.() ?? null;
  }

  /** Whether a command with this id is registered, so {@link run} would do something. */
  has(id: string): boolean {
    return this.commands.has(id);
  }

  private resolve(command: Command): string | undefined {
    return effectiveChord(command.id, command.keybinding, this.overrides);
  }

  /**
   * Rebuilds the chord and mouse indexes from the commands. A chord the
   * user chose wins over a default that names the same keys; between two
   * defaults the first registered wins. Rebuilding (rather than patching)
   * also drops the chord of a removed command. A global command never enters the
   * in-window bindings: the OS-level registration fires it while Drey is
   * focused too, so a window binding would double every press.
   */
  private reindex(): void {
    const chosen: Array<{ chord: Chord; command: Command }> = [];
    const defaults: Array<{ chord: Chord; command: Command }> = [];
    const mouse = new Map<number, Command>();
    for (const command of this.commands.values()) {
      if (command.hidden === true) {
        continue;
      }
      const chord = this.resolve(command);
      const overridden = Object.prototype.hasOwnProperty.call(this.overrides, command.id);
      if (chord && !command.global) {
        (overridden ? chosen : defaults).push({ chord: parseChord(chord), command });
      }
      if (!overridden && !command.global) {
        for (const alias of command.alsoBound ?? []) {
          defaults.push({ chord: parseChord(alias), command });
        }
      }
      if (command.mouseButton !== undefined) {
        mouse.set(command.mouseButton, command);
      }
    }
    this.bindings = [...chosen, ...defaults];
    this.mouseBindings = mouse;
    this.revision.update((n) => n + 1);
  }

  private readonly onKeydown = (event: KeyboardEvent): void => {
    if (event.repeat || this.pauses > 0) {
      return;
    }
    const hit = this.bindings.find((b) => matchesChord(event, b.chord));
    // req-601b: inside a terminal only the short list Drey keeps runs; every other
    // chord (Ctrl+S, Ctrl+W, F1 …) goes on to the program.
    if (hit && insideTerminal(event.target) && !TERMINAL_KEPT_COMMANDS.has(hit.command.id)) {
      return;
    }
    if (hit) {
      event.preventDefault();
      event.stopPropagation();
      if (!isBlocked(hit.command)) {
        hit.command.run();
      }
      // What the command opened is on the screen, with the caret in it, before the next key is read: a letter typed
      // right after Ctrl+N would else go into the note shown before.
      this.app.tick();
      return;
    }
    handleSelectAllKey(event);
  };

  /** Swallows the press of a bound side button (caret stay, no selection
   * start); the command itself fires on `mouseup`. */
  private readonly onMousedown = (event: MouseEvent): void => {
    if (this.mouseBindings.has(event.button)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  private readonly onMouseup = (event: MouseEvent): void => {
    const hit = this.mouseBindings.get(event.button);
    if (hit) {
      event.preventDefault();
      event.stopPropagation();
      hit.run();
    }
  };
}

const isBlocked = (command: Command): boolean => (command.blocked?.() ?? null) !== null;
