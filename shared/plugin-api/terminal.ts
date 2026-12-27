import type { Unsubscribe } from './main-plugin-api';

/**
 * The terminal seam (SDK 1.101, req-601b, ADR-0044):
 * the base owns xterm.js 6 and its addons, loads them as a lazy
 * chunk on the first `ui.terminal.create`, and hands the plugin a terminal
 * already themed from the tokens (re-themed when the mode flips), in
 * `--font-mono`, with `minimumContrastRatio` 4.5 and the key filter of
 * `shared/terminal/keys.ts`. The plugin feeds it a PTY's output and sends its input on —
 * it never imports xterm at runtime.
 */

/** How a terminal looks (SDK 1.102): every field optional, the base's default where absent. */
export interface TerminalAppearance {
  /** A font family; absent or empty = `--font-mono`. */
  readonly fontFamily?: string;
  /** Font size in px; default 13 (its own setting). */
  readonly fontSize?: number;
  /** Default `block`. */
  readonly cursorStyle?: 'block' | 'bar' | 'underline';
  /** Default true. */
  readonly cursorBlink?: boolean;
  /** Lines kept above the screen; default 10 000. */
  readonly scrollback?: number;
}

/** Options of `ui.terminal.create`. */
export interface TerminalOptions extends TerminalAppearance {
  /**
   * The plugin's own chords, asked first on every key-down inside this
   * terminal (split, focus a neighbour, close a pane, next tab). Return true
   * when the plugin handled it: the key then reaches neither the program nor
   * Drey.
   */
  onChord?(event: KeyboardEvent): boolean;
  /** `Ctrl+F` inside the terminal. */
  onFind?(): void;
  /**
   * SDK 1.226: asked before a text from the clipboard goes to the program, whichever way it was pasted. False: nothing
   * is pasted. Absent: everything is.
   */
  onPaste?(paste: TerminalPaste): boolean | Promise<boolean>;
  /**
   * SDK 1.226: a program wants to put `text` on the clipboard (OSC 52). The base writes it only when the answer is
   * true; absent: never. What is on the clipboard is never told to a program.
   */
  onClipboardWrite?(text: string): boolean | Promise<boolean>;
  /**
   * SDK 1.252: the output names a file and a line in it (`path:12`, `path(12,5):`). Resolves to what a Ctrl+click on it
   * does, or null: then it is no link. Asked when the pointer comes over the line. Absent: no such links.
   */
  onFileLink?(link: TerminalFileLink): Promise<(() => void) | null>;
}

/** A file named in the output (SDK 1.252): the path as it stands there, the line and the column from 1. */
export interface TerminalFileLink {
  readonly path: string;
  readonly line: number;
  readonly column?: number;
}

/** A text about to be pasted (SDK 1.226). */
export interface TerminalPaste {
  readonly text: string;
  /** The program marks a paste as one block (bracketed paste). Without it every line break counts as Enter. */
  readonly bracketed: boolean;
}

export interface TerminalSize {
  readonly cols: number;
  readonly rows: number;
}

/** What `searchNext` / `searchPrevious` look for. */
export interface TerminalSearchOptions {
  readonly caseSensitive?: boolean;
  readonly regex?: boolean;
  readonly wholeWord?: boolean;
}

/** How many hits a search has now (SDK 1.226); output that arrives changes it. */
export interface TerminalSearchResults {
  readonly count: number;
  /** The selected hit, from 0 at the top; null when none is selected or not all were counted. */
  readonly index: number | null;
  /** There may be more than `count`: counting stops at the newest 1000. */
  readonly more: boolean;
  /** Why nothing was searched: the pattern is not valid, or it took too long and was stopped. */
  readonly problem?: 'invalid' | 'slow';
}

/** One terminal, mounted into the element given to `create`. */
export interface TerminalHandle {
  /** The current grid. */
  readonly size: TerminalSize;
  /**
   * Feeds output. `done` runs once xterm has parsed it — acknowledge flow
   * control from there.
   */
  write(data: string, done?: () => void): void;
  /** Input the program should get: typed keys, a paste, a mouse report. */
  onData(listener: (data: string) => void): Unsubscribe;
  /** The program's window title (OSC 0 / 2). */
  onTitleChange(listener: (title: string) => void): Unsubscribe;
  /** The grid changed (a `fit` after the element was resized). */
  onResize(listener: (size: TerminalSize) => void): Unsubscribe;
  onFocus(listener: () => void): Unsubscribe;
  /** Sizes the grid to the element; call after a layout change. Returns the size. */
  fit(): TerminalSize;
  focus(): void;
  blur(): void;
  hasSelection(): boolean;
  selection(): string;
  selectAll(): void;
  /** Copies the selection to the clipboard; false when there is none. */
  copy(): Promise<boolean>;
  /** Pastes the clipboard's text (bracketed when the program asked for it). */
  paste(): Promise<void>;
  /** Clears the scrollback and the screen but keeps the prompt line. */
  clear(): void;
  /**
   * Searches the text, the lines above the screen included: marks every hit, selects the next one and scrolls to it,
   * clear of the first three rows, where a find bar may lie. The answer comes to `onSearchResults`, for a long text
   * after a moment; a newer search ends the older. Output never moves the selection.
   */
  searchNext(term: string, options?: TerminalSearchOptions): void;
  searchPrevious(term: string, options?: TerminalSearchOptions): void;
  /** Takes the marks away; the selected hit stays selected. */
  clearSearch(): void;
  /** SDK 1.226: after each search, and when output changes the number. */
  onSearchResults(listener: (results: TerminalSearchResults) => void): Unsubscribe;
  /**
   * The output comes from Windows' ConPTY of this build (SDK 1.101): xterm.js
   * then leaves the reflow on a resize to a ConPTY that does it itself
   * (build 21376 and later) instead of reflowing the screen twice.
   */
  setConpty(buildNumber: number): void;
  /** Changes how it looks while it runs (Settings → Terminal, SDK 1.102); the grid refits. */
  configure(appearance: TerminalAppearance): void;
  /** Draws the terminal quieter while it is not the focused pane. */
  setDimmed(dimmed: boolean): void;
  dispose(): void;
}

/** `api.ui.terminal`. */
export interface TerminalSeam {
  /**
   * Creates a terminal inside `element` (which it fills). The first call
   * loads xterm.js; later ones resolve at once.
   */
  create(element: HTMLElement, options?: TerminalOptions): Promise<TerminalHandle>;
}
