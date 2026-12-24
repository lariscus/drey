import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import { panelIdOfKey } from '../../../../shared/panel-tab-key';
import { caretAfterPull, pulledBy, type CaretOnPull } from '../pane-band';
import { PaneService } from '../pane.service';
import { columnWidths, movedSeam } from './column-shares';
import { BESIDE_COLUMN_PX, besideMax, laneFits, shownColumns, sliderMax, sliderShown, wishFromSlider } from './pager-fit';
import { apertureSlots, canTurn, turnedActive } from './pager-window';

/** A line between two columns while it is moved. The widths are drawn at once and belong to the view when it is let go. */
export interface HeldSeam {
  /** How far the line is from where it was taken, to the right. */
  moveTo(dx: number): void;
  release(): void;
}

/** What a line says of itself to a screen reader: the left one's part of its two columns, in percent. */
export interface SeamValue {
  readonly now: number;
  readonly min: number;
  readonly max: number;
}

/**
 * The fixed aperture over the band (req-763): how many slots, what
 * each slot shows, and the ways the band is pulled through it. The band itself -- its entries, their order,
 * the active one and the caret -- is `PaneService`'s; this service holds the measured width of the document
 * area and lays the slots around the active entry. It is the document area at every width: one slot under
 * two readable columns, more where they fit.
 *
 * Every pull names the document that is to stand in the middle and says where the caret goes
 * (`caretAfterPull`): a click on a name or a tab, `Ctrl+Alt+←/→` and an opened document put it into the
 * middle column; the arrows `‹ ›` leave it with its document while that stays in view.
 */
@Injectable({ providedIn: 'root' })
export class PagerService {
  private readonly panes = inject(PaneService);
  private readonly areaWidth = signal(0);
  /** The columns while a line between them is held: their number stands still until it is let go. */
  private readonly held = signal<{ readonly count: number; readonly shares: readonly number[] | undefined } | null>(null);

  constructor() {
    this.panes.useApertureCount(() => this.count());
  }

  /** The open documents on the band (the band's lone empty pane counts none). */
  private readonly documents = computed(() => {
    const band = this.panes.band();
    return band.length === 1 && (this.panes.pane(band[0])?.tabs.length ?? 0) === 0 ? 0 : band.length;
  });
  /** How many slots the aperture has. */
  readonly count = computed(() => {
    const held = this.held();
    const fitting = shownColumns(this.panes.wanted(), this.areaWidth(), this.documents(), this.panes.beside());
    return Math.max(1, held === null ? fitting : Math.min(held.count, this.documents()));
  });
  /** The columns' widths, left to right: the shares he gave this number of columns, equal without. They never change the number. */
  readonly widths = computed<readonly number[]>(() => {
    const held = this.held();
    const count = this.count();
    return columnWidths(held?.count === count ? held.shares : this.panes.shares()[count], count, this.areaWidth());
  });
  /** Goes up with every *Resize* asked for: the line beside the column he works in is to take the keyboard. */
  readonly seamAsked = signal(0);
  /** The slider's end: what the readable width fits, never more than the open documents (req-762) -- or what is shown, when he asked for more. */
  readonly maxColumns = computed(() => Math.max(this.count(), sliderMax(this.areaWidth(), this.documents())));
  /** Whether the slider shows: from the width where two readable columns fit, and while two or more are shown. */
  readonly sliderShown = computed(() => sliderShown(this.areaWidth(), this.count()));
  /** The pane id each slot shows, left to right; `null` for an empty slot past the band's first or last entry. */
  readonly slots = computed<readonly (string | null)[]>(() => {
    const band = this.panes.band();
    return apertureSlots(band.length, this.panes.activeIndex(), this.count()).map((at) => (at === null ? null : band[at]));
  });
  /** `‹` can pull: the band's first entry is not in view (req-775: the band stops at its ends). */
  readonly canPrevious = computed(() => canTurn(this.panes.band().length, this.panes.activeIndex(), this.count(), -1));
  /** `›` can pull: the band's last entry is not in view. */
  readonly canNext = computed(() => canTurn(this.panes.band().length, this.panes.activeIndex(), this.count(), 1));
  /**
   * The document he writes in: the caret's pane, except a panel standing as a tab (req-853) -- the frame stays on
   * the document he came from while he works in the panel's column ("stays on the document").
   */
  private readonly writing = linkedSignal<{ readonly pane: string; readonly panel: boolean }, string | null>({
    source: () => {
      const pane = this.panes.focusedId();
      return { pane, panel: panelIdOfKey(this.panes.pane(pane)?.active) !== null };
    },
    computation: (now, before) => (now.panel ? (before?.value ?? null) : now.pane),
  });
  /** The column he works in -- the focused pane's, from two columns on; `null` in one column or with the focus in a dock. The frame and the open card's outline are on it; never on a panel's tab (req-853). */
  readonly frameKey = computed(() => {
    const caret = this.writing();
    return caret !== null && this.count() >= 2 && this.slots().includes(caret) ? caret : null;
  });

  /**
   * The column he works in, for the cards of the comments and changes (req-832): the only column, or the focused one
   * from two on; `null` with the focus in a dock from two columns on.
   */
  readonly workedKey = computed<string | null>(() => this.frameKey() ?? (this.count() === 1 ? (this.slots()[0] ?? null) : null));

  /**
   * The column that shows the lane of the comments and changes (req-831): the worked one ({@link workedKey}) where
   * it is wide enough for the lane and 560 px of text; `null` where it would not, and the cards stand
   * in the text (req-832).
   */
  readonly laneKey = computed<string | null>(() => {
    const worked = this.workedKey();
    return worked !== null && laneFits(this.widths()[this.slots().indexOf(worked)]) ? worked : null;
  });

  /** The document area reports its measured width, on mount and on every change; the slots are laid anew around the active entry. */
  setAreaWidth(px: number): void {
    this.areaWidth.set(px);
  }

  /**
   * The slider: the thumb at its end means *as many as fit*; anywhere else a fixed count, kept per view. Above
   * what the readable width fits it can only take columns he asked for away, one by one; at or below, that
   * request is over. Where only one readable column fits, leaving the pair does not touch the kept wish.
   */
  setColumns(count: number): void {
    const readable = sliderMax(this.areaWidth(), this.documents());
    if (count > readable) {
      this.panes.setBeside(count);
      return;
    }
    const asked = this.panes.beside() !== null;
    this.panes.setBeside(null);
    if (!asked || readable >= 2) {
      this.panes.setWanted(wishFromSlider(count, readable));
    }
  }

  /**
   * An explicit "open beside" while `shown` columns were in view: one more, where every column then keeps
   * 420 px (`BESIDE_COLUMN_PX`); otherwise nothing changes. Kept per view like the slider's wish.
   */
  openBeside(shown: number): void {
    if (shown + 1 <= besideMax(this.areaWidth(), this.documents())) {
      this.panes.setBeside(shown + 1);
    }
  }

  /** The command *Resize*: the keyboard goes to a line ({@link seamAsked}). */
  askForSeam(): void {
    this.seamAsked.update((n) => n + 1);
  }

  /** The line *Resize* means: right of the column he works in, left of it for the last one. */
  seamOfWorked(): number {
    return Math.min(Math.max(0, this.slots().indexOf(this.workedKey())), this.count() - 2);
  }

  /** Takes the line `seam` (0: between the first two columns); `null` where neither neighbour has anything to give. */
  holdSeam(seam: number): HeldSeam | null {
    const count = this.count();
    const widths = this.widths();
    if (widths[seam] + widths[seam + 1] <= 2 * BESIDE_COLUMN_PX) {
      return null;
    }
    const view = this.panes.activeViewId();
    const before = this.panes.shares()[count];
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
          this.panes.setShares(count, shares ?? null);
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
    const left = this.widths()[seam];
    const pair = left + this.widths()[seam + 1];
    const percent = (px: number): number => (pair === 0 ? 50 : Math.round((px / pair) * 100));
    return { now: percent(left), min: percent(BESIDE_COLUMN_PX), max: percent(pair - BESIDE_COLUMN_PX) };
  }

  /** Whether the tab `key` stands in one of two or more columns in view. */
  inColumn(key: string): boolean {
    const pane = this.panes.paneIdFor(key);
    return pane !== null && this.count() >= 2 && this.panes.inView(pane);
  }

  /**
   * `‹ ›`: the aperture moves one document and its middle one becomes active, the caret kept with its document
   * while it stays in view; `false` -- nothing moves -- once the first or the last document is in view (req-775).
   */
  turn(dir: 1 | -1): boolean {
    return this.pullTo(turnedActive(this.panes.band().length, this.panes.activeIndex(), this.count(), dir), 'keep');
  }

  /** `Ctrl+Alt+←/→`: the neighbour becomes active with the caret in it; near an end the band does not move past it (req-775). */
  focusNeighbour(dir: 1 | -1): void {
    this.pullTo(pulledBy(this.state(), dir), 'middle');
  }

  /** A click on a tab: that document is pulled to the middle, the caret in it. */
  focusIndex(index: number): void {
    this.pullTo(index, 'middle');
  }

  /** A view's declared documents (req-743) lead the band, the middle of them active. */
  lead(keys: readonly string[]): void {
    if (keys.length > 0) {
      this.panes.leadBand(keys);
    }
  }

  private state(): { band: readonly string[]; active: number } {
    return { band: this.panes.band(), active: this.panes.activeIndex() };
  }

  /** Pulls the band until band index `index` is in the middle and puts the caret where `how` says; `false` when nothing moved. */
  private pullTo(index: number, how: CaretOnPull): boolean {
    const band = this.panes.band();
    const target = band[index];
    if (target === undefined) {
      return false;
    }
    const moved = index !== this.panes.activeIndex();
    const caret = caretAfterPull(how, this.panes.ringFocus(), { n: band.length, active: index, count: this.count() });
    this.panes.setActive(target);
    if (caret >= 0) {
      this.panes.focus(band[caret]);
    }
    return moved;
  }
}
