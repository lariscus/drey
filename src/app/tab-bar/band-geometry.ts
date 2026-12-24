/**
 * The geometry of the tab bar drawn as the band (req-766, boards *band-dark* /
 * *band-light* and their details sheets). Pure: every input is a measured or counted number, every output is a
 * position in the bar's own pixels, so the component only measures and draws.
 *
 * While every tab fits the strip, the tabs stand still from its left end, whichever document is active (D-212, the
 * owner's later change of 2026-12-12): only the open card moves. From the first tab that does not fit,
 * the block of `count` tabs stands in the middle of the bar around the active entry; the band lies under it so that
 * the block shows the aperture's documents -- the active entry's tab its middle one (the left of the two middle ones
 * for an even count), or, near the band's ends, the slot it holds there: the band stops at its ends (req-775). The
 * tabs between the arrow slot at the left and the controls at the right are the strip; what runs past either end is
 * cut and fades. The wheel moves the strip only as far as tabs are cut, and the open card never leaves the bar and is
 * never cut: it is drawn over the strip, held inside it (`heldLeft`), at the edge the wheel carried its place past.
 * The open card is the tab of the column he works in, which need not be the active entry's (D-193).
 */

import { apertureStart } from '../panes';

/** The gap between two tabs. */
export const TAB_GAP = 2;
/** The `‹` slot at the bar's left edge: 4 px in, 24 px wide. */
export const ARROW_SLOT = 28;

const TAB_MAX = 176;
const TAB_MIN = 142;

/** Every tab of a row is one width: 176 px while all fit the strip, less while they fit with it, never under 142. */
export function tabWidth(trackPx: number, tabs: number): number {
  const fitting = Math.floor((trackPx + TAB_GAP) / Math.max(1, tabs)) - TAB_GAP;
  return Math.max(TAB_MIN, Math.min(TAB_MAX, fitting));
}

export interface BandBarInput {
  /** The bar's measured width. */
  readonly barPx: number;
  /** The width the controls at the right end take (`›`, `+`, the count and the slider). */
  readonly controlsPx: number;
  /** The documents on the band. */
  readonly tabs: number;
  /** The active entry's index on the band: the middle of the aperture, where the block of the tabs in view is centred. */
  readonly active: number;
  /** The aperture's slot count. */
  readonly count: number;
  /** Tabs the wheel has moved the strip by; positive toward the last tab. Held to what is cut. */
  readonly scroll: number;
}

export interface BandBarLayout {
  /** One tab's width. */
  readonly tabPx: number;
  /** A tab's width and the gap after it: the band moves by this. */
  readonly pitch: number;
  /** The strip's visible part: from `trackLeft`, `trackPx` wide, in the bar's pixels. */
  readonly trackLeft: number;
  readonly trackPx: number;
  /** The first tab's left edge, in the bar's pixels (it may be negative or past the bar). */
  readonly firstLeft: number;
  /** The scroll actually applied, after holding it to what is cut. */
  readonly scroll: number;
  /** The scroll's range: how many notches toward the first (negative) and the last tab (positive) have something to show. */
  readonly scrollMin: number;
  readonly scrollMax: number;
  /** The strip is cut at its left / right end -- a fade there. */
  readonly cutLeft: boolean;
  readonly cutRight: boolean;
}

/** Lays the strip under the fixed block and holds the wheel's scroll to what is cut. */
export function layoutBandBar(input: BandBarInput): BandBarLayout {
  const trackLeft = ARROW_SLOT;
  const trackPx = Math.max(0, input.barPx - ARROW_SLOT - input.controlsPx);
  const tabPx = tabWidth(trackPx, input.tabs);
  const pitch = tabPx + TAB_GAP;
  const trackRight = trackLeft + trackPx;
  const count = Math.max(1, input.count);
  const start = input.tabs > 0 && input.active >= 0 ? apertureStart(input.tabs, input.active, count) : 0;
  const blockLeft = input.barPx / 2 - (count * pitch - TAB_GAP) / 2;
  const stripPx = input.tabs > 0 ? input.tabs * pitch - TAB_GAP : 0;
  // While every tab fits, the strip stands still from the left: nothing moves at a switch (D-212).
  const rest = stripPx <= trackPx ? trackLeft : Math.round(blockLeft - start * pitch);
  const toLast = Math.max(0, rest + stripPx - trackRight);
  const toFirst = Math.max(0, trackLeft - rest);
  const scrollMin = toFirst === 0 ? 0 : -Math.ceil(toFirst / pitch);
  const scrollMax = Math.ceil(toLast / pitch);
  const scroll = Math.max(scrollMin, Math.min(scrollMax, Math.round(input.scroll)));
  const firstLeft = rest - Math.max(-toFirst, Math.min(toLast, scroll * pitch));
  return {
    tabPx,
    pitch,
    trackLeft,
    trackPx,
    firstLeft,
    scroll,
    scrollMin,
    scrollMax,
    cutLeft: input.tabs > 0 && firstLeft < trackLeft,
    cutRight: input.tabs > 0 && firstLeft + stripPx > trackRight,
  };
}

/** Where the tab at band index `index` stands on the strip, in the bar's pixels. */
export function tabLeft(l: BandBarLayout, index: number): number {
  return l.firstLeft + index * l.pitch;
}

/**
 * Where the open card stands: its place, held inside the strip so no fade, edge or control cuts it (req-775) -- the
 * wheel carries every other tab out of the bar, the open card only to the track's edge.
 */
export function heldLeft(l: BandBarLayout, index: number): number {
  return Math.max(l.trackLeft, Math.min(l.trackLeft + l.trackPx - l.tabPx, tabLeft(l, index)));
}

/**
 * A wheel notch in pixels. A mouse's notch is about 100 in Chromium (more or less with the display's scaling), so one
 * event of at least this much is a notch by itself; a touchpad's small deltas add up to it.
 */
const NOTCH_PX = 50;

/**
 * Turns the wheel's deltas into notches, a tab each (§ 10.2): down or right toward the last tab, up or left toward
 * the first. A delta in lines or pages, or a mouse's large one, is one notch; small pixel deltas add up to one.
 */
export class WheelNotches {
  private pending = 0;

  /** The notches this event completes: `-1`, `0` or `1`. */
  take(event: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode'>): number {
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (delta === 0) {
      return 0;
    }
    if (event.deltaMode !== 0 || Math.abs(delta) >= NOTCH_PX) {
      this.pending = 0;
      return Math.sign(delta);
    }
    if (Math.sign(delta) !== Math.sign(this.pending)) {
      this.pending = 0;
    }
    this.pending += delta;
    if (Math.abs(this.pending) < NOTCH_PX) {
      return 0;
    }
    this.pending = 0;
    return Math.sign(delta);
  }

  reset(): void {
    this.pending = 0;
  }
}
