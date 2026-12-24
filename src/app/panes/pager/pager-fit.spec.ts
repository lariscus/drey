import { describe, expect, it } from 'vitest';
import { BESIDE_COLUMN_PX, columnsThatFit, LANE_PX, laneFits, LANE_TEXT_MIN_PX, READABLE_COLUMN_PX, shownColumns, sliderMax, sliderShown, wishFromSlider } from './pager-fit';

/** The document area's width: the window less the rail (44), each open dock and its 1 px seam. */
function area(window: number, left: boolean, right: boolean): number {
  return window - 44 - (left ? 321 : 0) - (right ? 361 : 0);
}

describe('pager-fit (req-763)', () => {
  it('a slot is 768 px', () => {
    expect(READABLE_COLUMN_PX).toBe(768);
  });

  it('fits the concept table at 1360 / 1920 / 2300 / 2560 / 3840 with the docks open and folded', () => {
    const rows: [number, number, number, number][] = [
      // window, both docks, right folded, both folded
      [1360, 1, 1, 1],
      [1920, 1, 2, 2],
      [2300, 2, 2, 2],
      [2560, 2, 2, 3],
      [3840, 4, 4, 4],
    ];
    for (const [window, both, rightFolded, none] of rows) {
      expect([
        Math.max(1, columnsThatFit(area(window, true, true))),
        Math.max(1, columnsThatFit(area(window, true, false))),
        Math.max(1, columnsThatFit(area(window, false, false))),
      ]).toEqual([both, rightFolded, none]);
    }
  });

  it('the areas of the table are the measured ones', () => {
    expect([area(1360, true, true), area(1920, true, false), area(2560, false, false), area(3840, true, true)]).toEqual([
      634, 1555, 2516, 3114,
    ]);
  });

  it('two columns need 2 x 768 + 1 px', () => {
    expect(columnsThatFit(1536)).toBe(1);
    expect(columnsThatFit(1537)).toBe(2);
    expect(columnsThatFit(0)).toBe(0);
    expect(columnsThatFit(Number.NaN)).toBe(0);
  });

  it('the slider shows from the width where two readable columns fit, and whenever two are shown', () => {
    expect(sliderShown(1536, 1)).toBe(false);
    expect(sliderShown(1537, 1)).toBe(true);
    expect(sliderShown(874, 2)).toBe(true);
  });

  it('a column he asked for is at least 420 px, and only the request lifts the count', () => {
    expect(BESIDE_COLUMN_PX).toBe(420);
    expect(shownColumns(null, 841, 2, 2)).toBe(2);
    expect(shownColumns(null, 840, 2, 2)).toBe(1);
    expect(shownColumns(1, 874, 3, 2)).toBe(2);
    expect(shownColumns(null, 874, 3, null)).toBe(1);
    expect(shownColumns(null, 874, 1, 2)).toBe(1);
    expect(shownColumns(null, 874, 0, 2)).toBe(0);
    expect(shownColumns(null, 3114, 9, 2)).toBe(4);
  });

  it('the slider ends at what fits, never more than what is open, one at least', () => {
    expect(sliderMax(3114, 9)).toBe(4);
    expect(sliderMax(3114, 2)).toBe(2);
    expect(sliderMax(634, 5)).toBe(1);
    expect(sliderMax(3114, 0)).toBe(1);
  });

  it('shows the wish held to the end, as many as fit without one, one under two readable columns', () => {
    expect(shownColumns(null, 3114, 9)).toBe(4);
    expect(shownColumns(2, 3114, 9)).toBe(2);
    expect(shownColumns(3, 1555, 9)).toBe(2);
    expect(shownColumns(null, 634, 9)).toBe(1);
    expect(shownColumns(null, 3114, 0)).toBe(0);
  });

  it('the thumb at its end means as many as fit; anywhere else a fixed count', () => {
    expect(wishFromSlider(4, 4)).toBeNull();
    expect(wishFromSlider(2, 4)).toBe(2);
    expect(wishFromSlider(0, 4)).toBe(1);
  });

  it('the lane stands where its 288 px leave the text 560 in a column of the equal share (req-831, D-212)', () => {
    expect(LANE_PX).toBe(288);
    expect(LANE_TEXT_MIN_PX).toBe(560);
    // One column: the document area less the lane is the text's.
    expect(laneFits(634, 1)).toBe(false);
    expect(laneFits(847, 1)).toBe(false);
    expect(laneFits(848, 1)).toBe(true);
    // The owner's 1360 window with one dock (955, 995) and with none (1316).
    expect([laneFits(955, 1), laneFits(995, 1), laneFits(1316, 1)]).toEqual([true, true, true]);
    // Two columns: equal, the seam between them; the lane comes out of the worked column's own half (D-212).
    expect(laneFits(1696, 2)).toBe(false);
    expect(laneFits(1697, 2)).toBe(true);
    expect([laneFits(1834, 2), laneFits(2155, 2), laneFits(2195, 2)]).toEqual([true, true, true]);
    // 3840 with both docks (3114): not at four columns, from three on.
    expect(laneFits(3114, 4)).toBe(false);
    expect(laneFits(3114, 3)).toBe(true);
    expect(laneFits(0, 1)).toBe(false);
    expect(laneFits(Number.NaN, 1)).toBe(false);
    expect(laneFits(955, 0)).toBe(false);
  });
});
