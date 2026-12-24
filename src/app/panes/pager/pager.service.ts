import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import { panelIdOfKey } from '../../../../shared/panel-tab-key';
import { divideBlock, drawnAreas, movedAreaSeam, withWidths, type AreaWidths, type DivideBlock } from '../pane-areas';
import { PaneService } from '../pane.service';
import { AreaPager } from './area-pager';
import { BESIDE_COLUMN_PX, laneFits } from './pager-fit';
import { seamValueOf, type HeldSeam, type SeamValue } from './seam-line';

/** Why *Divide right* does nothing now. */
export type DivideReason = DivideBlock | 'docked';

/**
 * The document area on the screen (ADR-0156): which of the areas of `PaneService` are drawn at the measured width and how
 * wide each is, with an `AreaPager` for the columns of every drawn one. While all have 420 px, each stands for itself; in
 * a narrower window some join others here, and the stored areas stay as they are.
 */
@Injectable({ providedIn: 'root' })
export class PagerService {
  private readonly panes = inject(PaneService);
  private readonly areaWidth = signal(0);
  private readonly pagers = new Map<string, AreaPager>();

  constructor() {
    this.panes.useAperture((paneId) => this.pagerOf(paneId)?.shows(paneId) ?? false);
  }

  /** The widths while a line between two areas is held. */
  private readonly heldWidths = signal<AreaWidths>({});
  readonly drawn = computed(() => drawnAreas(withWidths(this.panes.areas(), this.heldWidths()), this.panes.usedAreas(), this.areaWidth()));
  readonly several = computed(() => this.drawn().length > 1);
  /** The pagers of the drawn areas, left to right. */
  readonly areas = computed<readonly AreaPager[]>(() => this.drawn().map(({ id }) => this.pager(id)));
  /** The drawn area with the caret, else with the area used last: what a command means. */
  readonly current = computed<AreaPager>(() => this.pagerOf(this.panes.activeId()) ?? this.areas()[0]);

  /** Goes up with every *Resize* asked for: the line beside the column he works in is to take the keyboard. */
  readonly seamAsked = signal(0);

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

  /** The document area reports its measured width, on mount and on every change. */
  setAreaWidth(px: number): void {
    this.areaWidth.set(px);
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

  /** The area right of the one `paneId` is drawn in. */
  rightOf(paneId: string): AreaPager | null {
    const areas = this.areas();
    const at = areas.findIndex((area) => area.band().includes(paneId));
    return at < 0 ? null : (areas[at + 1] ?? null);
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

  /** The document *Divide right* means without a tab named: the caret's. */
  private readonly meant = computed(() => (this.panes.areaOf(this.panes.focusedId()) === null ? null : this.panes.focusedId()));

  /** Why the area of `paneId` (the caret's document) cannot be divided now; `null` when it can. */
  divideReason(paneId: string | null = this.meant()): DivideReason | null {
    const area = paneId === null ? null : this.panes.areaOf(paneId);
    return area === null ? 'docked' : divideBlock(this.panes.areas(), area, this.areaWidth());
  }

  /** *Divide right*: `paneId` goes to an area of its own. In the last column it stays where it is, else the new area takes half. */
  divideRight(paneId: string | null = this.meant()): void {
    const pager = paneId === null ? null : this.pagerOf(paneId);
    if (paneId === null || pager === null || this.divideReason(paneId) !== null) {
      return;
    }
    const widths = pager.widths();
    const isLastColumn = widths.length > 1 && pager.slots().at(-1) === paneId;
    this.panes.divideRight(paneId, isLastColumn ? widths[widths.length - 1] / widths.reduce((sum, px) => sum + px, 0) : 1 / 2);
  }

  // --- the lines ------------------------------------------------------

  /** The command *Resize*: the keyboard goes to a line ({@link seamAsked}). */
  askForSeam(): void {
    this.seamAsked.update((n) => n + 1);
  }

  /** The line *Resize* means, counted from the left over all areas: right of the column he works in, left of it for the last one. */
  seamOfWorked(): number {
    const areas = this.areas();
    const before = areas.slice(0, areas.indexOf(this.current())).reduce((sum, area) => sum + area.count(), 0);
    const column = before + Math.max(0, this.current().slots().indexOf(this.workedKey()));
    return Math.min(column, areas.reduce((sum, area) => sum + area.count(), 0) - 2);
  }

  /** Takes the line right of the drawn area `seam`; the number of columns in every area stands still until it is let go. */
  holdSeam(seam: number): HeldSeam | null {
    const drawn = this.drawn();
    if (drawn[seam].widthPx + drawn[seam + 1].widthPx <= 2 * BESIDE_COLUMN_PX) {
      return null;
    }
    const view = this.panes.activeViewId();
    const free = this.areas().map((area) => area.holdCount());
    return {
      moveTo: (dx) => this.heldWidths.set(dx === 0 ? {} : movedAreaSeam(drawn, seam, drawn[seam].widthPx + dx)),
      release: () => {
        if (this.panes.activeViewId() === view) {
          this.panes.setAreaWidths(this.heldWidths());
        }
        this.heldWidths.set({});
        free.forEach((letGo) => letGo());
      },
    };
  }

  /** The two areas beside the line `seam` get the same width. */
  evenSeam(seam: number): void {
    const held = this.holdSeam(seam);
    held?.moveTo((this.drawn()[seam + 1].widthPx - this.drawn()[seam].widthPx) / 2);
    held?.release();
  }

  seamValue(seam: number): SeamValue {
    return seamValueOf(this.drawn()[seam].widthPx, this.drawn()[seam + 1].widthPx);
  }
}
