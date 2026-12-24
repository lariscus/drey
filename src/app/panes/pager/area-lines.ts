import { signal, type Signal, type WritableSignal } from '@angular/core';
import { besideLine, movedLine, type AreaLine, type AreaSizes, type DrawnColumn } from '../drawn-areas';
import type { PaneService } from '../pane.service';
import type { AreaPager } from './area-pager';
import { seamValueOf, type HeldSeam, type SeamValue } from './seam-line';

/** Which way a line can be moved: `x` one between columns, `y` one between areas above each other. */
export type SeamAxis = 'x' | 'y';

/** What the lines ask of the document area around them. */
export interface LinesWindow {
  readonly columns: Signal<readonly DrawnColumn[]>;
  readonly areas: Signal<readonly AreaPager[]>;
  readonly current: Signal<AreaPager>;
  readonly workedKey: Signal<string | null>;
}

/** The lines between the areas (ADR-0156), and which line the command *Resize* means. */
export class AreaLines {
  /** Goes up with every *Resize* asked for: a line is to take the keyboard, with `axis` one that moves that way. */
  readonly asked = signal<{ readonly times: number; readonly axis: SeamAxis | null }>({ times: 0, axis: null });

  constructor(
    private readonly panes: PaneService,
    /** The sizes while a line is held. */
    private readonly held: WritableSignal<AreaSizes>,
    private readonly window: LinesWindow,
  ) {}

  ask(axis: SeamAxis | null = null): void {
    this.asked.update(({ times }) => ({ times: times + 1, axis }));
  }

  /** Takes a line; the number of columns in every area stands still until it is let go. `null` where neither side has anything to give. */
  hold(line: AreaLine): HeldSeam | null {
    const columns = this.window.columns();
    const { px, least } = besideLine(columns, line);
    if (px[0] + px[1] <= 2 * least) {
      return null;
    }
    const view = this.panes.activeViewId();
    const free = this.window.areas().map((area) => area.holdCount());
    return {
      moveTo: (by) => this.held.set(by === 0 ? {} : movedLine(columns, line, px[0] + by)),
      release: () => {
        if (this.panes.activeViewId() === view) {
          this.panes.setAreaSizes(this.held());
        }
        this.held.set({});
        free.forEach((letGo) => letGo());
      },
    };
  }

  /** What stands on both sides of the line gets the same size. */
  even(line: AreaLine): void {
    const [before, after] = besideLine(this.window.columns(), line).px;
    const held = this.hold(line);
    held?.moveTo((after - before) / 2);
    held?.release();
  }

  value(line: AreaLine): SeamValue {
    const { px, least } = besideLine(this.window.columns(), line);
    return seamValueOf(px, least);
  }

  /**
   * The line *Resize* means, counted in the order the lines are drawn: right of the column he works in, left of it for the
   * last one; else, and for `y`, the one under his area, or over it for the lowest. -1: there is none.
   */
  meant(axis: SeamAxis | null = null): number {
    const area = this.window.current();
    const column = this.window.columns().findIndex(({ areas }) => areas.some(({ id }) => id === area.id));
    const row = this.window.columns()[column].areas.findIndex(({ id }) => id === area.id);
    const slot = Math.max(0, area.slots().indexOf(this.window.workedKey()));
    const x = [slot + 1 < area.count() ? inner(area.id, slot) : right(column), slot > 0 ? inner(area.id, slot - 1) : right(column - 1)];
    const y = [under(column, row), under(column, row - 1)];
    const drawn = this.names();
    const wanted = [...(axis === 'y' ? [] : x), ...(axis === 'x' ? [] : y)].find((name) => drawn.includes(name));
    return wanted === undefined ? -1 : drawn.indexOf(wanted);
  }

  /** A name for each line, in the order `AreaRow` draws them. */
  private names(): string[] {
    const pagers = this.window.areas();
    return this.window.columns().flatMap(({ areas }, column) => [
      ...(column > 0 ? [right(column - 1)] : []),
      ...areas.flatMap(({ id }, row) => [
        ...(row > 0 ? [under(column, row - 1)] : []),
        ...Array.from({ length: (pagers.find((pager) => pager.id === id)?.count() ?? 1) - 1 }, (_, slot) => inner(id, slot)),
      ]),
    ]);
  }
}

const inner = (area: string, slot: number): string => `${area} ${slot}`;
const right = (column: number): string => `right ${column}`;
const under = (column: number, row: number): string => `under ${column} ${row}`;
