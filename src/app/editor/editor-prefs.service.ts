import { Injectable, signal } from '@angular/core';

/**
 * Which mode the editor shows. One `EditorView` runs all three; `'live'`
 * adds the Live Preview extensions (ADR-0009), `'source'` shows the raw
 * Markdown, `'view'` renders read-only through the Live Preview engine
 * (no reveal-on-selection, links open on a plain click). All share the
 * same typography (`editor-theme.ts`).
 */
export type EditorViewMode = 'source' | 'live' | 'view';

/** `localStorage` key for editor-wide preferences. */
const PREFS_KEY = 'drey.editor';

function readPrefs(): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
}

function writePrefs(patch: Record<string, unknown>): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...readPrefs(), ...patch }));
  } catch {
    // Private-mode / storage-disabled: a non-persisted session is fine.
  }
}

/**
 * Per-machine editor preferences backed by `localStorage` -- the default
 * view mode a freshly opened note lands in, whether the line-number
 * gutter is shown and whether the formatting strip is pinned into the
 * meta bar. Split out of `EditorService` (ADR-0016 style): the
 * registry/save facade shouldn't also own storage plumbing. `EditorService`
 * injects this and re-exposes `lineNumbers` / `toggleLineNumbers` so its
 * public surface is unchanged for the ~4 consumers (`menu.service`, `App`,
 * the editor surface).
 */
@Injectable({ providedIn: 'root' })
export class EditorPrefsService {
  /**
   * The mode a freshly opened note lands in: whatever the user last switched
   * to via the `⋯` menu, defaulting to `'live'`. A stored `'preview'` (the
   * pre-ADR-0009 name of the rendered mode) migrates to `'live'` by falling
   * through the checks.
   */
  defaultMode(): EditorViewMode {
    const stored = readPrefs()['defaultMode'];
    return stored === 'source' || stored === 'view' ? stored : 'live';
  }

  setDefaultMode(mode: EditorViewMode): void {
    writePrefs({ defaultMode: mode });
  }

  /**
   * Whether the editor shows a line-number gutter. App-wide, persisted per
   * machine like the default view mode. Toggled from the meta bar and
   * View -> "Line numbers".
   */
  readonly lineNumbers = signal(readPrefs()['lineNumbers'] === true);

  toggleLineNumbers(): void {
    this.lineNumbers.update((v) => !v);
    writePrefs({ lineNumbers: this.lineNumbers() });
  }

  /**
   * The same switch for a source file (anything that is not Markdown: code,
   * JSON, YAML, a ticket's read-only changed file). On unless the machine
   * switched it off -- a note keeps its own choice above (owner request
   * 2026-12-19, req-1003).
   */
  readonly sourceLineNumbers = signal(readPrefs()['sourceLineNumbers'] !== false);

  toggleSourceLineNumbers(): void {
    this.sourceLineNumbers.update((v) => !v);
    writePrefs({ sourceLineNumbers: this.sourceLineNumbers() });
  }

  /**
   * Whether the formatting strip is pinned into the editor's meta bar
   * (req-41). App-wide and persisted like the line numbers. Off unless
   * pinned (req-728, the polish pass: it was pinned unless released) --
   * and a stored choice is kept: `true` stays pinned, `false` stays
   * released, and only a machine that never moved the switch gets the new
   * default. The doors are the … menu and the editor's right-click menu
   * (*Formatting toolbar*), the `/` menu, `Ctrl+F1` and the palette.
   */
  readonly toolbar = signal(readPrefs()['toolbar'] === true);

  toggleToolbar(): void {
    this.toolbar.update((v) => !v);
    writePrefs({ toolbar: this.toolbar() });
  }

  /**
   * req-831: how the editor shows a note's comments and changes — *Simple markup* (the default: the text reads as it
   * would be with every open change accepted, a bar per changed line), *All markup* (the drawing of req-654) or
   * *Hidden*. One choice for the machine, kept like the line numbers; the menu of the meta bar's button sets it.
   */
  readonly reviewMarkup = signal<ReviewMarkup>(readMarkup(readPrefs()['reviewMarkup']));

  setReviewMarkup(markup: ReviewMarkup): void {
    this.reviewMarkup.set(markup);
    writePrefs({ reviewMarkup: markup });
  }
}

/** How the text shows a note's comments and changes (`review-marks.ts` of the surface draws them). */
export type ReviewMarkup = 'simple' | 'all' | 'hidden';

function readMarkup(stored: unknown): ReviewMarkup {
  return stored === 'all' || stored === 'hidden' ? stored : 'simple';
}
