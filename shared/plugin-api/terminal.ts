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
  /** `Ctrl+F` inside the terminal (the find bar is req-601d). */
  onFind?(): void;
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
  /** Search over the buffer (the find bar comes with req-601d). */
  searchNext(term: string, options?: TerminalSearchOptions): boolean;
  searchPrevious(term: string, options?: TerminalSearchOptions): boolean;
  clearSearch(): void;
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
