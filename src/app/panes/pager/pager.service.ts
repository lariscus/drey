import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import { panelIdOfKey } from '../../../../shared/panel-tab-key';
import { canStandAt, divideBlock, drawnColumns, withSizes, type AreaSizes, type DivideBlock, type DrawnArea } from '../drawn-areas';
import type { AreaSide } from '../pane-areas';
import { PaneService } from '../pane.service';
import { AreaLines } from './area-lines';
import { AreaPager } from './area-pager';
import { laneFits } from './pager-fit';

/** Why an area is not divided, or a tab not moved out of it, now. */
export type DivideReason = DivideBlock | 'docked';

/**
 * The document area on the screen (ADR-0156): which of the areas of `PaneService` are drawn at the measured size and how
 * large each is, with an `AreaPager` for the columns of every drawn one and `AreaLines` for the lines between them. While
 * all have 420 px by 240, each stands for itself; in a smaller window some join others here, and the stored areas stay as
 * they are.
 */
@Injectable({ providedIn: 'root' })
export class PagerService {
  private readonly panes = inject(PaneService);
  private readonly areaWidth = signal(0);
  private readonly areaHeight = signal(0);
  private readonly space = computed(() => ({ width: this.areaWidth(), height: this.areaHeight() }));
  private readonly pagers = new Map<string, AreaPager>();

  constructor() {
    this.panes.useAperture((paneId) => this.pagerOf(paneId)?.shows(paneId) ?? false);
  }

  /** The sizes while a line between two areas is held. */
  private readonly heldSizes = signal<AreaSizes>({});
  /** The columns of areas on the screen, left to right. */
  readonly columns = computed(() => drawnColumns(withSizes(this.panes.areas(), this.heldSizes()), this.panes.usedAreas(), this.space()));
  readonly drawn = computed(() => this.columns().flatMap(({ areas }) => areas));
  readonly several = computed(() => this.drawn().length > 1);
  /** The pagers of the drawn areas, column by column. */
  readonly areas = computed<readonly AreaPager[]>(() => this.drawn().map(({ id }) => this.pager(id)));
  /** The drawn area with the caret, else with the area used last: what a command means. */
  readonly current = computed<AreaPager>(() => this.pagerOf(this.panes.activeId()) ?? this.areas()[0]);

  /**
   * The document he writes in: the caret's pane, except a panel standing as a tab (req-853) -- the frame stays on
   * the document he came from while he works in the panel's column ("stays on the document"), within its area.
   */
  readonly writing = linkedSignal<{ readonly pane: string; readonly panel: boolean; readonly area: string | undefined }, string | null>({
    source: () => {
      const pane = this.panes.focusedId();
      return { pane, panel: panelIdOfKey(this.panes.pane(pane)?.active) !== null, area: this.panes.areaOf(pane)?.id };
    },
    computation: (now, before) => {
      const from = before?.value ?? null;
      const alone = this.panes.areas().length === 1;
      return now.panel && (alone || (from !== null && this.panes.areaOf(from)?.id === now.area)) ? from : now.pane;
    },
  });

  /**
   * The column he works in, for the cards of the comments and changes (req-832): the only column, or the focused one
   * from two on; `null` with the focus in a dock from two columns on.
   */
  readonly workedKey = computed<string | null>(() => {
    const area = this.current();
    return area.frameKey() ?? (area.count() === 1 && !this.several() ? (area.slots()[0] ?? null) : null);
  });

  /**
   * The column that shows the lane of the comments and changes (req-831): the worked one ({@link workedKey}) where
   * it is wide enough for the lane and 560 px of text; `null` where it would not, and the cards stand
   * in the text (req-832).
   */
  readonly laneKey = computed<string | null>(() => {
    const worked = this.workedKey();
    const area = this.current();
    return worked !== null && laneFits(area.widths()[area.slots().indexOf(worked)]) ? worked : null;
  });

  /** The lines between the areas, and what *Resize* means. */
  readonly lines = new AreaLines(this.panes, this.heldSizes, this);

  /** The document area reports its measured width, on mount and on every change. */
  setAreaWidth(px: number): void {
    this.areaWidth.set(px);
  }

  setAreaHeight(px: number): void {
    this.areaHeight.set(px);
  }

  /** The pager of the area `id`, drawn now or not. */
  pager(id: string): AreaPager {
    const known = this.pagers.get(id) ?? new AreaPager(id, this.panes, this);
    this.pagers.set(id, known);
    return known;
  }

  /** The drawn area whose tab row holds `paneId`. */
  pagerOf(paneId: string): AreaPager | null {
    return this.areas().find((area) => area.band().includes(paneId)) ?? null;
  }

  /** The area at the side `to` of the one `paneId` is drawn in; beside, with several above each other, the one at its middle height. */
  besideOf(paneId: string, to: AreaSide): AreaPager | null {
    const columns = this.columns();
    const at = columns.findIndex(({ areas }) => areas.some(({ band }) => band.includes(paneId)));
    if (at < 0) {
      return null;
    }
    const own = columns[at].areas;
    const row = own.findIndex(({ band }) => band.includes(paneId));
    if (to === 'up' || to === 'down') {
      const next = own[to === 'up' ? row - 1 : row + 1];
      return next === undefined ? null : this.pager(next.id);
    }
    const beside = columns[to === 'left' ? at - 1 : at + 1];
    if (beside === undefined) {
      return null;
    }
    const bottom = (areas: readonly DrawnArea[], below: number): number => areas.slice(0, below + 1).reduce((sum, { heightPx }) => sum + heightPx, 0);
    const middle = bottom(own, row) - own[row].heightPx / 2;
    return this.pager((beside.areas.find((_, below) => bottom(beside.areas, below) > middle) ?? beside.areas[0]).id);
  }

  /** The number of columns of the current area. */
  readonly count = computed(() => this.current().count());

  /** An explicit "open beside" in the current area ({@link AreaPager.openBeside}). */
  openBeside(shown: number): void {
    this.current().openBeside(shown);
  }

  /** `Ctrl+Alt+←/→` in the current area. */
  focusNeighbour(dir: 1 | -1): void {
    this.current().focusNeighbour(dir);
  }

  /** A view's declared documents (req-743) lead the band, the middle of them active. */
  lead(keys: readonly string[]): void {
    if (keys.length > 0) {
      this.panes.leadBand(keys);
    }
  }

  /** The area in which the tab `key` stands in one of two or more columns in view. */
  areaOfColumn(key: string): string | null {
    const pane = this.panes.paneIdFor(key);
    const area = pane === null ? null : this.pagerOf(pane);
    return pane !== null && area !== null && area.count() >= 2 && area.shows(pane) ? area.id : null;
  }

  // --- dividing -------------------------------------------------------

  /** The document a division means without a tab named: the caret's. */
  private readonly meant = computed(() => (this.panes.areaOf(this.panes.focusedId()) === null ? null : this.panes.focusedId()));

  /** Why the area of `paneId` (the caret's document) cannot be divided now; `null` when it can. */
  divideReason(to: AreaSide, paneId: string | null = this.meant()): DivideReason | null {
    const area = paneId === null ? null : this.panes.areaOf(paneId);
    return area === null ? 'docked' : divideBlock(this.panes.areas(), area, this.space(), to);
  }

  /** *Divide right*: `paneId` goes to an area of its own. In the last column it stays where it is, else the new area takes half. */
  divideRight(paneId: string | null = this.meant()): void {
    const pager = paneId === null ? null : this.pagerOf(paneId);
    if (paneId === null || pager === null || this.divideReason('right', paneId) !== null) {
      return;
    }
    const widths = pager.widths();
    const isLastColumn = widths.length > 1 && pager.slots().at(-1) === paneId;
    this.panes.divideRight(paneId, isLastColumn ? widths[widths.length - 1] / widths.reduce((sum, px) => sum + px, 0) : 1 / 2);
  }

  /** *Divide down*: `paneId` goes to an area below its own; each has half of the height. */
  divideDown(paneId: string | null = this.meant()): void {
    if (paneId !== null && this.divideReason('down', paneId) === null) {
      this.panes.divideDown(paneId);
    }
  }
  // --- moving a tab ---------------------------------------------------

  /** Why the tab of `paneId` (the caret's document) cannot go to the side `to` now; `null` when it can. */
  moveReason(to: AreaSide, paneId: string | null = this.meant()): DivideReason | null {
    return paneId !== null && this.besideOf(paneId, to) !== null ? null : this.divideReason(to, paneId);
  }

  /** The tab of `paneId` goes to the area at the side `to`, right after the document active there; where none stands, to a new one. */
  moveTab(to: AreaSide, paneId: string | null = this.meant()): void {
    const key = paneId === null ? null : (this.panes.pane(paneId)?.active ?? null);
    const own = paneId === null ? null : this.panes.areaOf(paneId);
    if (key === null || paneId === null || own === null || this.moveReason(to, paneId) !== null) {
      return;
    }
    const beside = this.besideOf(paneId, to);
    if (beside === null) {
      this.panes.moveTabTo(key, { area: own.id, side: to });
    } else {
      this.moveIntoArea(key, beside.id);
    }
  }

  /** The tab `key` goes into the row of the drawn area `areaId`, right after the document active there. */
  moveIntoArea(key: string, areaId: string): void {
    const active = this.pager(areaId).activeId();
    const area = this.panes.areaOf(active);
    if (area !== null) {
      this.panes.moveTabTo(key, { area: area.id, index: area.band.indexOf(active) + 1 });
    }
  }

  /** Whether a tab of `fromPaneId` can get an area of its own at the side `to` of the drawn area `areaId`. */
  canStandAt(fromPaneId: string, areaId: string, to: AreaSide): boolean {
    const area = this.panes.areas().find(({ id }) => id === areaId);
    const isEmpty = area?.band.length === 1 && this.panes.pane(area.band[0])?.active === null;
    return area !== undefined && !isEmpty && canStandAt(this.panes.areas(), this.panes.areaOf(fromPaneId), area, this.space(), to);
  }
}
