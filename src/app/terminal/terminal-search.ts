import type { IDisposable, ITheme, Terminal } from '@xterm/xterm';
import type { TerminalSearchOptions, TerminalSearchResults, Unsubscribe } from '../../../shared/plugin-api/renderer';
import { patternOf, spansIn, type FindQuery, type Span } from '../../../shared/terminal/find-text';
import type { TerminalSearchColours } from '../../../shared/terminal/theme';
import { hitOf, linesUp, type Hit, type LogicalLine } from './buffer-lines';
import { PatternMatcher } from './pattern-matcher';
import { SearchMarks } from './search-marks';

/** So many hits are counted and marked, the newest ones; more would make every key slow. */
const MOST_HITS = 1000;
/** A find bar lies over the first rows of the view: a hit is scrolled out from under it. */
const ROWS_UNDER_A_BAR = 3;
/** The window gets its turn after this long. */
const SLICE_MS = 8;
/** So much text goes to the worker at once. */
const PATTERN_CHARS = 64 * 1024;
/** After output the marks are renewed, but searching never takes more than about a sixth of the time. */
const RENEW_MS = 200;
const NONE: TerminalSearchResults = { count: 0, index: null, more: false };

type SearchedTerminal = Pick<
  Terminal,
  'cols' | 'rows' | 'buffer' | 'options' | 'registerMarker' | 'registerDecoration' | 'select' | 'clearSelection' | 'getSelectionPosition' | 'scrollLines' | 'onWriteParsed' | 'onResize'
>;

interface Step {
  readonly direction: 'next' | 'previous';
  /** The hit under the selection counts too: a longer word stays where the shorter one was found. */
  readonly here: boolean;
}

/** One pass over the buffer. A newer one ends it. */
interface Scan {
  /** What the owner asked for; null when output only made the marks old. */
  step: Step | null;
  ended: boolean;
}

/**
 * Search in one terminal's text: every hit marked, the current one selected, their number told. It goes over the
 * buffer in slices, so the window stays usable. Only a step of the owner (`find`) moves the selection; output renews
 * the marks and the number.
 */
export class TerminalSearch {
  private readonly marks: SearchMarks;
  private readonly listeners = new Set<(results: TerminalSearchResults) => void>();
  private readonly watched: IDisposable[];
  private query: FindQuery | null = null;
  private hits: readonly Hit[] = [];
  private more = false;
  /** The buffer changed since `hits` were found. */
  private old = false;
  private scan: Scan | null = null;
  private renewal: ReturnType<typeof setTimeout> | null = null;
  private pause = RENEW_MS;
  /** The pattern took too long: it is tried again only when the owner asks. */
  private gaveUp = false;
  private painted = false;

  constructor(
    private readonly term: SearchedTerminal,
    private readonly colours: () => TerminalSearchColours,
    private readonly theme: () => ITheme,
    private readonly matcher: Pick<PatternMatcher, 'match' | 'stop'> = new PatternMatcher(),
  ) {
    this.marks = new SearchMarks(term, colours);
    this.watched = [term.onWriteParsed(() => this.changed()), term.onResize(() => this.changed()), term.buffer.onBufferChange(() => this.changed())];
  }

  find(direction: 'next' | 'previous', term: string, wanted: TerminalSearchOptions = {}): void {
    const query = { term, caseSensitive: wanted.caseSensitive ?? false, regex: wanted.regex ?? false, wholeWord: wanted.wholeWord ?? false };
    if (term === '' || patternOf(query) === null) {
      this.clear();
      this.term.clearSelection();
      this.tell(term === '' ? NONE : { ...NONE, problem: 'invalid' });
      return;
    }
    const same = JSON.stringify(query) === JSON.stringify(this.query);
    this.query = query;
    this.paintCurrent();
    if (same && this.scan !== null) {
      this.scan.step = { direction, here: this.scan.step?.here ?? false };
    } else if (same && !this.old) {
      this.take({ direction, here: false });
    } else {
      this.start({ direction, here: !same });
    }
  }

  clear(): void {
    this.stop();
    this.matcher.stop();
    this.query = null;
    this.hits = [];
    this.marks.clear();
    if (this.painted) {
      this.painted = false;
      this.term.options.theme = this.theme();
    }
  }

  /** The mode or a palette changed: the marks take its colours. */
  recolour(): void {
    if (this.query !== null) {
      this.painted = false;
      this.paintCurrent();
      this.draw();
    }
  }

  onResults(listener: (results: TerminalSearchResults) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.stop();
    this.matcher.stop();
    this.watched.forEach((watch) => watch.dispose());
  }

  private stop(): void {
    if (this.scan !== null) {
      this.scan.ended = true;
      this.scan = null;
    }
    if (this.renewal !== null) {
      clearTimeout(this.renewal);
      this.renewal = null;
    }
  }

  private changed(): void {
    this.old = true;
    if (this.query !== null && this.scan === null && !this.gaveUp) {
      this.renewal ??= setTimeout(() => this.start(null), this.pause);
    }
  }

  private start(step: Step | null): void {
    const query = this.query;
    if (query === null) {
      return;
    }
    this.stop();
    const scan: Scan = { step, ended: false };
    this.scan = scan;
    this.old = false;
    void this.run(query, scan).catch((error: unknown) => console.error('[terminal] the search failed', error));
  }

  private async run(query: FindQuery, scan: Scan): Promise<void> {
    const began = performance.now();
    // The rows move up while output drops old ones: a marker says by how many.
    const marker = this.term.registerMarker(0);
    const line = marker.line;
    const found = await this.collect(query, scan, () => (marker.isDisposed ? -Infinity : marker.line - line));
    const moved = marker.line - line;
    const lost = marker.isDisposed;
    marker.dispose();
    if (scan.ended) {
      return;
    }
    this.scan = null;
    this.gaveUp = found === 'slow';
    if (found === 'slow') {
      this.old = true;
      this.hits = [];
      this.marks.clear();
      this.tell({ ...NONE, problem: 'slow' });
      return;
    }
    if (lost) {
      this.renewal = setTimeout(() => this.start(scan.step), RENEW_MS);
      return;
    }
    this.pause = Math.max(RENEW_MS, 5 * (performance.now() - began));
    this.more = found.length >= MOST_HITS;
    this.hits = found.map((hit) => ({ ...hit, row: hit.row + moved })).filter((hit) => hit.row >= 0).sort((a, b) => a.row - b.row || a.col - b.col);
    this.marks.drawAll(this.hits);
    this.take(scan.step);
    if (this.old) {
      this.changed();
    }
  }

  /** The newest hits; nothing of use once the scan ended. */
  private async collect(query: FindQuery, scan: Scan, moved: () => number): Promise<Hit[] | 'slow'> {
    const buffer = this.term.buffer.active;
    const hits: Hit[] = [];
    let until = performance.now() + SLICE_MS;
    const goOn = async (): Promise<boolean> => {
      if (performance.now() > until) {
        await new Promise((resolve) => setTimeout(resolve));
        until = performance.now() + SLICE_MS;
      }
      return !scan.ended;
    };
    const keep = (line: LogicalLine, spans: readonly Span[]): void => {
      hits.push(...spans.slice(-(MOST_HITS - hits.length)).flatMap((span) => hitOf(buffer, this.term.cols, line, span, moved()) ?? []));
    };
    let batch: LogicalLine[] = [];
    const ask = async (): Promise<boolean> => {
      const spans = batch.length === 0 ? [] : await this.matcher.match({ texts: batch.map(({ text }) => text), query, most: MOST_HITS });
      if (spans === 'slow') {
        return false;
      }
      batch.forEach((line, i) => hits.length < MOST_HITS && keep(line, spans[i]!));
      batch = [];
      until = performance.now() + SLICE_MS;
      return true;
    };
    let chars = 0;
    for (const line of linesUp(buffer, moved)) {
      if (hits.length >= MOST_HITS || !(await goOn())) {
        return hits;
      }
      if (line !== null && query.regex) {
        batch.push(line);
        chars += line.text.length;
        if (chars > PATTERN_CHARS) {
          chars = 0;
          if (!(await ask())) {
            return 'slow';
          }
        }
      } else if (line !== null) {
        const steps = spansIn(line.text, query, MOST_HITS);
        let step = steps.next();
        while (step.done !== true && (await goOn())) {
          step = steps.next();
        }
        if (step.done === true) {
          keep(line, step.value);
        }
      }
    }
    return (await ask()) ? hits : 'slow';
  }

  /** Selects the hit a step leads to, or, without one, only finds the selection among the hits. */
  private take(step: Step | null): void {
    if (step !== null) {
      const hit = this.reached(step);
      if (hit === null) {
        this.term.clearSelection();
      } else {
        this.term.select(hit.col, hit.row, hit.size);
        this.show(hit.row);
      }
    }
    const index = this.selected();
    this.marks.drawCurrent(this.hits[index] ?? null);
    this.tell({ count: this.hits.length, index: index < 0 || this.more ? null : index, more: this.more });
  }

  private reached({ direction, here }: Step): Hit | null {
    const at = this.term.getSelectionPosition()?.start;
    const side = (hit: Hit): number => (at === undefined ? 0 : hit.row - at.y || hit.col - at.x);
    if (direction === 'next') {
      return this.hits.find((hit) => side(hit) > 0 || (here && side(hit) === 0)) ?? this.hits[0] ?? null;
    }
    return (at === undefined ? undefined : this.hits.filter((hit) => side(hit) < 0 || (here && side(hit) === 0)).at(-1)) ?? this.hits.at(-1) ?? null;
  }

  private selected(): number {
    const at = this.term.getSelectionPosition()?.start;
    return at === undefined ? -1 : this.hits.findIndex((hit) => hit.row === at.y && hit.col === at.x);
  }

  private draw(): void {
    this.marks.drawAll(this.hits);
    this.marks.drawCurrent(this.hits[this.selected()] ?? null);
  }

  private tell(results: TerminalSearchResults): void {
    for (const listener of [...this.listeners]) {
      listener(results);
    }
  }

  /** The current hit is also the selection, and xterm.js draws that over the mark: it takes the mark's colour. */
  private paintCurrent(): void {
    if (!this.painted) {
      this.painted = true;
      this.term.options.theme = { ...this.theme(), selectionInactiveBackground: this.colours().activeMatchBackground };
    }
  }

  private show(row: number): void {
    const { viewportY } = this.term.buffer.active;
    if (row < viewportY || row >= viewportY + this.term.rows) {
      this.term.scrollLines(row - viewportY - Math.floor(this.term.rows / 2));
    }
    const below = row - this.term.buffer.active.viewportY;
    if (below >= 0 && below < ROWS_UNDER_A_BAR) {
      this.term.scrollLines(below - ROWS_UNDER_A_BAR);
    }
  }
}
