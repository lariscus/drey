import type { IDecoration, Terminal } from '@xterm/xterm';
import type { TerminalSearchColours } from '../../../shared/terminal/theme';
import type { Hit } from './buffer-lines';

/** Each marked row is an element of its own: of very long hits only so many rows, the newest, are marked. */
const MOST_ROWS = 2000;

type MarkedTerminal = Pick<Terminal, 'cols' | 'buffer' | 'registerMarker' | 'registerDecoration'>;

/** The marks of a search in one terminal: every hit, and the current one stronger and framed. */
export class SearchMarks {
  private hits: IDecoration[] = [];
  private current: IDecoration[] = [];

  constructor(
    private readonly term: MarkedTerminal,
    private readonly colours: () => TerminalSearchColours,
  ) {}

  drawAll(hits: readonly Hit[]): void {
    this.clear();
    const { matchBackground, matchOverviewRuler } = this.colours();
    for (let i = hits.length - 1; i >= 0 && this.hits.length < MOST_ROWS; i -= 1) {
      this.hits.push(...this.draw(hits[i]!, matchBackground, matchOverviewRuler, MOST_ROWS - this.hits.length));
    }
  }

  drawCurrent(hit: Hit | null): void {
    this.current.splice(0).forEach((mark) => mark.dispose());
    if (hit !== null) {
      const { activeMatchBackground, activeMatchBorder, activeMatchColorOverviewRuler } = this.colours();
      this.current = this.draw(hit, activeMatchBackground, activeMatchColorOverviewRuler, MOST_ROWS);
      for (const mark of this.current) {
        mark.onRender((element) => (element.style.outline = `1px solid ${activeMatchBorder}`));
      }
    }
  }

  clear(): void {
    this.drawCurrent(null);
    this.hits.splice(0).forEach((mark) => mark.dispose());
  }

  private draw(hit: Hit, backgroundColor: string, ruler: string, most: number): IDecoration[] {
    const { baseY, cursorY } = this.term.buffer.active;
    const marks: IDecoration[] = [];
    let { row, col: x, size: left } = hit;
    for (; left > 0 && marks.length < most; row += 1, x = 0) {
      const width = Math.min(this.term.cols - x, left);
      const marker = this.term.registerMarker(row - baseY - cursorY);
      const mark = this.term.registerDecoration({ marker, x, width, backgroundColor, ...(x === hit.col && row === hit.row ? { overviewRulerOptions: { color: ruler, position: 'center' } } : {}) });
      if (mark === undefined) {
        marker.dispose();
      } else {
        mark.onDispose(() => marker.dispose());
        marks.push(mark);
      }
      left -= width;
    }
    return marks;
  }
}
