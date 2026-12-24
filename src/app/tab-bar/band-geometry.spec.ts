import { ARROW_SLOT, WheelNotches, heldLeft, layoutBandBar, tabLeft, tabWidth } from './band-geometry';

describe('band-geometry (req-766)', () => {
  it('makes every tab a fifth of the bar, between 96 and 176 px, on the 4 px grid', () => {
    expect(tabWidth(634)).toBe(124); // 1360 x 860, the board's small window
    expect(tabWidth(880)).toBe(176);
    expect(tabWidth(3000)).toBe(176);
    expect(tabWidth(300)).toBe(96);
  });

  it('near an end keeps the block centred on the first or last documents of the band, the active tab off the middle (req-775)', () => {
    // three columns, the first document active: the block shows 0, 1, 2 and stands in the middle of the bar
    const first = layoutBandBar({ barPx: 1200, controlsPx: 200, tabs: 9, active: 0, count: 3, scroll: 0 });
    const blockMid = first.firstLeft + (3 * first.pitch - 2) / 2;
    expect(blockMid).toBeCloseTo(600, 0);
    expect(heldLeft(first, 0)).toBe(first.firstLeft); // the active entry's tab, drawn where it stands: the block's first slot
    // the last document active: the block shows 6, 7, 8, the active tab its last slot
    const last = layoutBandBar({ barPx: 1200, controlsPx: 200, tabs: 9, active: 8, count: 3, scroll: 0 });
    expect(last.firstLeft + 6 * last.pitch + (3 * last.pitch - 2) / 2).toBeCloseTo(600, 0);
    expect(heldLeft(last, 8)).toBe(last.firstLeft + 8 * last.pitch);
  });

  it('centres the active tab on the bar for an odd count', () => {
    const l = layoutBandBar({ barPx: 634, controlsPx: 68, tabs: 11, active: 5, count: 1, scroll: 0 });
    const activeLeft = l.firstLeft + 5 * l.pitch;
    expect(activeLeft + l.tabPx / 2).toBeCloseTo(317, 0);
    expect(l.cutLeft).toBe(true);
    expect(l.cutRight).toBe(true);
    expect(heldLeft(l, 5)).toBe(activeLeft); // the open card over the strip at its own place
  });

  it('puts the block of an even count around the middle, the active tab left of it', () => {
    const l = layoutBandBar({ barPx: 1200, controlsPx: 200, tabs: 9, active: 4, count: 2, scroll: 0 });
    const activeLeft = l.firstLeft + 4 * l.pitch;
    expect(activeLeft + l.tabPx + 1).toBeCloseTo(600, 0);
  });

  it('stands still while every tab fits the bar: from the left, whichever document is active and however many columns show (D-212)', () => {
    // 1200 less the arrow slot and the controls leaves 972: five tabs of 176 and their gaps are 888
    for (const count of [1, 2, 3]) {
      for (let active = 0; active < 5; active++) {
        const l = layoutBandBar({ barPx: 1200, controlsPx: 200, tabs: 5, active, count, scroll: 0 });
        expect(l.firstLeft).toBe(ARROW_SLOT);
        expect(l.cutLeft || l.cutRight).toBe(false);
        expect([l.scrollMin, l.scrollMax]).toEqual([0, 0]);
      }
    }
    const one = layoutBandBar({ barPx: 634, controlsPx: 68, tabs: 1, active: 0, count: 1, scroll: 0 });
    expect(one.firstLeft).toBe(ARROW_SLOT);
    // one tab more than fits (six are 1066): the block around the active entry in the middle, as before
    const six = layoutBandBar({ barPx: 1200, controlsPx: 200, tabs: 6, active: 3, count: 1, scroll: 0 });
    expect(tabLeft(six, 3) + six.tabPx / 2).toBeCloseTo(600, 0);
  });

  it('holds the wheel to what is cut, and does nothing when every tab is in the bar', () => {
    const few = layoutBandBar({ barPx: 1200, controlsPx: 100, tabs: 2, active: 0, count: 1, scroll: 5 });
    expect(few.scroll).toBe(0);
    const many = layoutBandBar({ barPx: 634, controlsPx: 68, tabs: 11, active: 5, count: 1, scroll: 99 });
    expect(many.scroll).toBe(many.scrollMax);
    // the last tab ends at the track's right edge
    expect(many.firstLeft + 11 * many.pitch - 2).toBe(many.trackLeft + many.trackPx);
    const back = layoutBandBar({ barPx: 634, controlsPx: 68, tabs: 11, active: 5, count: 1, scroll: -99 });
    expect(back.firstLeft).toBe(ARROW_SLOT);
    expect(back.cutLeft).toBe(false);
  });

  it('keeps the open card at the edge the wheel carried its place past', () => {
    const l = layoutBandBar({ barPx: 634, controlsPx: 68, tabs: 11, active: 5, count: 1, scroll: 4 });
    expect(heldLeft(l, 5)).toBe(ARROW_SLOT);
    const r = layoutBandBar({ barPx: 634, controlsPx: 68, tabs: 11, active: 5, count: 1, scroll: -4 });
    expect(heldLeft(r, 5)).toBe(r.trackLeft + r.trackPx - r.tabPx);
  });

  it('holds the open card inside the strip wherever it stands: never cut, off its place only where that ran past an edge', () => {
    for (const scroll of [0, 1, 3, 8, -1, -6]) {
      const l = layoutBandBar({ barPx: 1200, controlsPx: 200, tabs: 12, active: 8, count: 3, scroll });
      expect(tabLeft(l, 8)).toBe(l.firstLeft + 8 * l.pitch);
      for (let index = 0; index < 12; index++) {
        // never cut: whole inside the track, and off its place only where that place ran past an edge
        expect(heldLeft(l, index)).toBeGreaterThanOrEqual(l.trackLeft);
        expect(heldLeft(l, index) + l.tabPx).toBeLessThanOrEqual(l.trackLeft + l.trackPx);
        if (heldLeft(l, index) !== tabLeft(l, index)) {
          const past = tabLeft(l, index) < l.trackLeft || tabLeft(l, index) + l.tabPx > l.trackLeft + l.trackPx;
          expect(past).toBe(true);
        }
      }
    }
    // the strip one notch to the right: the active entry's tab still stands at its place, the right neighbour's ran
    // past the right edge and is held a tab's width from the track's end -- the open card, when he works there
    const l = layoutBandBar({ barPx: 1200, controlsPx: 200, tabs: 12, active: 8, count: 3, scroll: -1 });
    expect(heldLeft(l, 8)).toBe(tabLeft(l, 8));
    expect(heldLeft(l, 7)).toBe(tabLeft(l, 7));
    expect(tabLeft(l, 9) + l.tabPx).toBeGreaterThan(l.trackLeft + l.trackPx);
    expect(heldLeft(l, 9)).toBe(l.trackLeft + l.trackPx - l.tabPx);
  });

  it('turns wheel events into notches of one tab', () => {
    const wheel = new WheelNotches();
    expect(wheel.take({ deltaX: 0, deltaY: 100, deltaMode: 0 })).toBe(1);
    expect(wheel.take({ deltaX: 0, deltaY: -125, deltaMode: 0 })).toBe(-1);
    expect(wheel.take({ deltaX: 0, deltaY: 3, deltaMode: 1 })).toBe(1);
    expect(wheel.take({ deltaX: 20, deltaY: 1, deltaMode: 0 })).toBe(0);
    expect(wheel.take({ deltaX: 20, deltaY: 1, deltaMode: 0 })).toBe(0);
    expect(wheel.take({ deltaX: 20, deltaY: 1, deltaMode: 0 })).toBe(1);
    expect(wheel.take({ deltaX: 0, deltaY: 0, deltaMode: 0 })).toBe(0);
  });
});
