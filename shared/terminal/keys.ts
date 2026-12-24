/**
 * The terminal's key filter (req-601b): while a terminal has
 * focus it gets every key except a short list Drey keeps. Two halves:
 *
 * - `TERMINAL_KEPT_COMMANDS` — the app commands whose chords still run with
 *   focus in a terminal (the keybinding service skips every other command
 *   there, so `Ctrl+S`, `Ctrl+W`, `F1` … reach the program);
 * - `terminalKeyAction` — what the terminal itself does with a key press:
 *   copy, paste, find, or hand it to the program.
 *
 * Pure, so the base seam and its specs share it.
 */

/** Command ids that keep their chord while focus is inside a terminal. */
export const TERMINAL_KEPT_COMMANDS: ReadonlySet<string> = new Set([
  'palette.files', // the quick switcher
  'palette.commands', // the command palette
  'dock.toggleLeft',
  'dock.toggleRight',
  'search.open', // the Find panel
  'terminal.new', // Ctrl+Shift+`
  'terminal.newWithProfile', // Ctrl+Shift+Alt+`
  'pane.focusNext', // F6: the way out of the terminal
  'pane.focusPrev', // Shift+F6
]);

/** The attribute the seam sets on every terminal's host element. */
export const TERMINAL_HOST_ATTRIBUTE = 'data-drey-terminal';

/** What a key press in a terminal does. */
export type TerminalKeyAction = 'program' | 'copy' | 'paste' | 'find';

/** The parts of a `KeyboardEvent` the filter reads. */
export interface TerminalKeyLike {
  readonly type: string;
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

/**
 * The Windows Terminal way: `Ctrl+C` copies while there is a selection and
 * interrupts otherwise; `Ctrl+V` pastes; `Ctrl+Shift+C` / `Ctrl+Shift+V`
 * always copy / paste; `Ctrl+F` opens find. Everything else, key-ups
 * included, goes to the program.
 */
export function terminalKeyAction(event: TerminalKeyLike, hasSelection: boolean): TerminalKeyAction {
  if (event.type !== 'keydown' || !event.ctrlKey || event.altKey || event.metaKey) {
    return 'program';
  }
  const key = event.key.toLowerCase();
  if (event.shiftKey) {
    if (key === 'c') {
      return 'copy';
    }
    return key === 'v' ? 'paste' : 'program';
  }
  if (key === 'c') {
    return hasSelection ? 'copy' : 'program';
  }
  if (key === 'v') {
    return 'paste';
  }
  return key === 'f' ? 'find' : 'program';
}

/** True when `target` sits inside a terminal the seam created. */
export function insideTerminal(target: EventTarget | null): boolean {
  const element = target as { closest?: (selector: string) => unknown } | null;
  return typeof element?.closest === 'function' && element.closest(`[${TERMINAL_HOST_ATTRIBUTE}]`) !== null;
}
