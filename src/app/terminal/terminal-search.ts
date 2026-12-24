import type { ITheme, Terminal } from '@xterm/xterm';
import { SearchAddon, type ISearchOptions } from '@xterm/addon-search';
import type { TerminalSearchOptions, TerminalSearchResults, Unsubscribe } from '../../../shared/plugin-api/renderer';
import type { TerminalSearchColours } from '../../../shared/terminal/theme';

/** So many hits are counted and marked; more would make every key and every new line of output slow. */
const MOST_HITS = 1000;
/** A find bar lies over the first rows of the view: a hit is scrolled out from under it. */
const ROWS_UNDER_A_BAR = 3;
const NONE: TerminalSearchResults = { count: 0, index: null, more: false };

interface LastSearch {
  readonly term: string;
  readonly options: Required<TerminalSearchOptions>;
}

function isPattern(term: string): boolean {
  try {
    new RegExp(term);
    return true;
  } catch {
    return false;
  }
}

/** Search in one terminal's text: every hit marked, the current one selected, their number told as output comes. */
export class TerminalSearch {
  private readonly addon = new SearchAddon({ highlightLimit: MOST_HITS });
  private readonly listeners = new Set<(results: TerminalSearchResults) => void>();
  private last: LastSearch | null = null;
  private painted = false;

  constructor(
    private readonly term: Terminal,
    private readonly colours: () => TerminalSearchColours,
    private readonly theme: () => ITheme,
  ) {
    term.loadAddon(this.addon);
    this.addon.onDidChangeResults(({ resultIndex, resultCount }) =>
      this.tell({ count: resultCount, index: resultIndex < 0 ? null : resultIndex, more: resultCount >= MOST_HITS }),
    );
  }

  find(direction: 'next' | 'previous', term: string, wanted: TerminalSearchOptions = {}): boolean {
    const options = { caseSensitive: wanted.caseSensitive ?? false, regex: wanted.regex ?? false, wholeWord: wanted.wholeWord ?? false };
    if (options.regex && !isPattern(term)) {
      this.clear();
      this.term.clearSelection();
      this.tell(NONE);
      return false;
    }
    if (JSON.stringify(options) !== JSON.stringify(this.last?.options)) {
      // The addon compares changed options with themselves and would keep the old marks and count.
      this.addon.clearDecorations();
    }
    this.last = { term, options };
    const colours = this.colours();
    this.paintCurrent(colours.activeMatchBackground);
    const search: ISearchOptions = { ...options, decorations: colours };
    const found = direction === 'next' ? this.addon.findNext(term, search) : this.addon.findPrevious(term, search);
    if (found) {
      this.uncover();
    }
    return found;
  }

  clear(): void {
    this.last = null;
    this.addon.clearDecorations();
    if (this.painted) {
      this.painted = false;
      this.term.options.theme = this.theme();
    }
  }

  /** The mode or a palette changed: the marks take its colours. */
  recolour(): void {
    const last = this.last;
    this.painted = false;
    if (last !== null && last.term !== '') {
      this.addon.clearDecorations();
      this.find('previous', last.term, last.options);
    }
  }

  onResults(listener: (results: TerminalSearchResults) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private tell(results: TerminalSearchResults): void {
    for (const listener of [...this.listeners]) {
      listener(results);
    }
  }

  /** The current hit is also the selection, and xterm.js draws that over the mark: it takes the mark's colour. */
  private paintCurrent(colour: string): void {
    if (!this.painted) {
      this.painted = true;
      this.term.options.theme = { ...this.theme(), selectionInactiveBackground: colour };
    }
  }

  private uncover(): void {
    const row = (this.term.getSelectionPosition()?.start.y ?? 0) - this.term.buffer.active.viewportY;
    if (row >= 0 && row < ROWS_UNDER_A_BAR) {
      this.term.scrollLines(row - ROWS_UNDER_A_BAR);
    }
  }
}
