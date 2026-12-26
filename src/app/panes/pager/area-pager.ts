import { computed, signal, type Signal } from '@angular/core';
import type { DrawnArea } from '../drawn-areas';
import type { PaneArea } from '../pane-areas';
import { caretAfterPull, pulledBy, type CaretOnPull } from '../pane-band';
import type { PaneService } from '../pane.service';
import { columnWidths, movedSeam } from './column-shares';
import { BESIDE_COLUMN_PX, besideMax, shownColumns, sliderMax, sliderShown, wishFromSlider } from './pager-fit';
import { apertureSlots, canTurn, inAperture, turnedActive } from './pager-window';
import { seamValueOf, type HeldSeam, type SeamValue } from './seam-line';

/** What an area asks of the window around it. */
export interface PagerWindow {
  readonly drawn: Signal<readonly DrawnArea[]>;
  /** The pane he writes in ({@link PagerService.writing}). */
  readonly writing: Signal<string | null>;
  /** Two areas or more are on the screen. */
  readonly several: Signal<boolean>;
}

/**
 * The fixed aperture over the band of one area (req-763, ADR-0156): how many slots, what each slot shows, and the ways
 * the band is pulled through it. The band itself is `PaneService`'s; the area's width comes from `PagerService`. In a
 * narrow window the band is that of all areas that joined this one, and the slots lie around the active entry of the one
 * he used last.
 *
 * Every pull names the document that is to stand in the middle and says where the caret goes (`caretAfterPull`): a click
 * on a name or a tab, `Ctrl+Alt+←/→` and an opened document put it into the middle column; the arrows `‹ ›` leave it with
 * its document while that stays in view.
 */
export class AreaPager {
  /** The columns while a line is held: their number stands still until it is let go. */
  private readonly held = signal<{ readonly count: number; readonly shares: readonly number[] | undefined } | null>(null);

  constructor(
    readonly id: string,
    private readonly panes: PaneService,
    private readonly window: PagerWindow,
  ) {}

  private readonly drawn = computed<DrawnArea>(() => {
    const areas = this.window.drawn();
    return areas.find(({ id }) => id === this.id) ?? areas[0];
  });
  /** The area whose columns and widths count: the one the others joined. */
  private readonly host = computed<PaneArea>(() => this.drawn().areas[0]);
  private readonly areaWidth = computed(() => this.drawn().widthPx);
  /** The pane ids of the tab row, in order. */
  readonly band = computed(() => this.drawn().band);
  readonly activeId = computed(() => this.drawn().active);
  readonly activeIndex = computed(() => this.band().indexOf(this.activeId()));
  /** The first entry of each area that joined this one: a mark stands there. */
  readonly joinedAt = computed(() => new Set(this.drawn().areas.slice(1).map(({ band }) => band[0])));

  /** The places on the band the entry at `index` can be dragged to: those of its own area. */
  ownPlaces(index: number): { readonly first: number; readonly last: number } {
    const area = this.drawn().areas.find(({ band }) => band.includes(this.band()[index]));
    const first = area === undefined ? 0 : this.band().indexOf(area.band[0]);
    return { first, last: first + (area?.band.length ?? 1) - 1 };
  }

  /** The open documents on the band (the band's lone empty pane counts none). */
  private readonly documents = computed(() => {
    const band = this.band();
    return band.length === 1 && (this.panes.pane(band[0])?.tabs.length ?? 0) === 0 ? 0 : band.length;
  });
  /** How many slots the aperture has. */
  readonly count = computed(() => {
    const held = this.held();
    const fitting = shownColumns(this.host().wanted, this.areaWidth(), this.documents(), Math.max(this.host().beside ?? 1, this.host().narrow ?? 1));
    return Math.max(1, held === null ? fitting : Math.min(held.count, this.documents()));
  });
  /** The columns' widths, left to right: the shares he gave this number of columns, equal without. They never change the number. */
  readonly widths = computed<readonly number[]>(() => {
    const held = this.held();
    const count = this.count();
    return columnWidths(held?.count === count ? held.shares : this.host().shares[count], count, this.areaWidth());
  });
  /** Whether the slider shows: from the width where two readable columns fit, and while two or more are shown. */
  readonly sliderShown = computed(() => sliderShown(this.areaWidth(), this.count()));
  /** The slider's end: as many columns as keep 420 px, never more than the open documents; without a slider what is shown. */
  readonly maxColumns = computed(() => (this.sliderShown() ? Math.max(this.count(), besideMax(this.areaWidth(), this.documents())) : this.count()));
  /** The pane id each slot shows, left to right; `null` for an empty slot past the band's first or last entry. */
  readonly slots = computed<readonly (string | null)[]>(() => {
    const band = this.band();
    return apertureSlots(band.length, this.activeIndex(), this.count()).map((at) => (at === null ? null : band[at]));
  });
  /** `‹` can pull: the band's first entry is not in view (req-775: the band stops at its ends). */
  readonly canPrevious = computed(() => canTurn(this.band().length, this.activeIndex(), this.count(), -1));
  /** `›` can pull: the band's last entry is not in view. */
  readonly canNext = computed(() => canTurn(this.band().length, this.activeIndex(), this.count(), 1));
  /** The column he works in -- the focused pane's, from two columns or areas on; `null` in a single column, in another area or with the focus in a dock. The frame and the open card's outline are on it; never on a panel's tab (req-853). */
  readonly frameKey = computed(() => {
    const caret = this.window.writing();
    return caret !== null && (this.count() >= 2 || this.window.several()) && this.slots().includes(caret) ? caret : null;
  });

  /**
   * The slider: at what the readable width fits it means *as many as fit*, below that a fixed count, above it narrower
   * columns down to 420 px, as many as the width gives; kept per area. It ends an "open beside". Where only one
   * readable column fits, going back to it does not touch the kept wish.
   */
  setColumns(count: number): void {
    const readable = sliderMax(this.areaWidth(), this.documents());
    const asked = this.host().beside !== null || this.host().narrow !== null;
    this.panes.setBeside(null, this.id);
    this.panes.setNarrow(count > readable ? count : null, this.id);
    if (count > readable) {
      return;
    }
    if (!asked || readable >= 2) {
      this.panes.setWanted(wishFromSlider(count, readable), this.id);
    }
  }

  /**
   * An explicit "open beside" while `shown` columns were in view: one more, where every column then keeps
   * 420 px (`BESIDE_COLUMN_PX`); otherwise nothing changes. Kept per area like the slider's wish.
   */
  openBeside(shown: number): void {
    if (shown + 1 <= besideMax(this.areaWidth(), this.documents())) {
      this.panes.setBeside(shown + 1, this.id);
    }
  }

  /** The number of columns stands still from now on until the function handed back is called: a line beside the area is moved. */
  holdCount(): () => void {
    const count = this.count();
    this.held.set({ count, shares: this.host().shares[count] });
    return () => this.held.set(null);
  }

  /** Takes the line `seam` (0: between the first two columns); `null` where neither neighbour has anything to give. */
  holdSeam(seam: number): HeldSeam | null {
    const count = this.count();
    const widths = this.widths();
    if (widths[seam] + widths[seam + 1] <= 2 * BESIDE_COLUMN_PX) {
      return null;
    }
    const view = this.panes.activeViewId();
    const before = this.host().shares[count];
    let shares: readonly number[] | undefined = before;
    this.held.set({ count, shares });
    return {
      moveTo: (dx) => {
        shares = dx === 0 ? before : (movedSeam(before, widths, seam, widths[seam] + dx) ?? undefined);
        this.held.set({ count, shares });
      },
      release: () => {
        this.held.set(null);
        if (shares !== before && this.panes.activeViewId() === view) {
          this.panes.setShares(count, shares ?? null, this.id);
        }
      },
    };
  }

  /** Moves the line `seam` once, by `dx` px. */
  nudgeSeam(seam: number, dx: number): void {
    const held = this.holdSeam(seam);
    held?.moveTo(dx);
    held?.release();
  }

  /** The two columns beside the line `seam` get the same width. */
  evenSeam(seam: number): void {
    this.nudgeSeam(seam, (this.widths()[seam + 1] - this.widths()[seam]) / 2);
  }

  seamValue(seam: number): SeamValue {
    return seamValueOf([this.widths()[seam], this.widths()[seam + 1]], BESIDE_COLUMN_PX);
  }

  /** Whether `paneId` stands in a column. */
  shows(paneId: string): boolean {
    return inAperture(this.band().indexOf(paneId), this.band().length, this.activeIndex(), this.count());
  }

  /**
   * `‹ ›`: the aperture moves one document and its middle one becomes active, the caret kept with its document
   * while it stays in view; `false` -- nothing moves -- once the first or the last document is in view (req-775).
   */
  turn(dir: 1 | -1): boolean {
    return this.pullTo(turnedActive(this.band().length, this.activeIndex(), this.count(), dir), 'keep');
  }

  /** `Ctrl+Alt+←/→`: the neighbour becomes active with the caret in it; near an end the band does not move past it (req-775). */
  focusNeighbour(dir: 1 | -1): void {
    this.pullTo(pulledBy({ band: this.band(), active: this.activeIndex() }, dir), 'middle');
  }

  /** A click on a tab: that document is pulled to the middle, the caret in it. */
  focusIndex(index: number): void {
    this.pullTo(index, 'middle');
  }

  /** Pulls the band until band index `index` is in the middle and puts the caret where `how` says; `false` when nothing moved. */
  private pullTo(index: number, how: CaretOnPull): boolean {
    const band = this.band();
    const target = band[index];
    if (target === undefined) {
      return false;
    }
    const moved = index !== this.activeIndex();
    const caret = caretAfterPull(how, band.indexOf(this.panes.focusedId()), { n: band.length, active: index, count: this.count() });
    this.panes.setActive(target);
    if (caret >= 0) {
      this.panes.focus(band[caret]);
    }
    return moved;
  }
}
