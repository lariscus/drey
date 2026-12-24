import {
  BOTTOM_PANEL_MIN_PX,
  EDITOR_MIN,
  bottomRoom,
  closedForRoom,
  fitBottomHeight,
  fitSideWidths,
  rowCapacity,
  shownInRow,
  sideRoom,
} from './dock-fit';

const DOCK_MIN = 180;

describe('dock fit (req-362)', () => {
  it('leaves the editor its minimum and one seam per shown dock', () => {
    expect(sideRoom(1280, 2)).toBe(1280 - EDITOR_MIN.width - 2);
    expect(sideRoom(1280, 1)).toBe(1280 - EDITOR_MIN.width - 1);
    expect(sideRoom(200, 2)).toBe(0);
    expect(bottomRoom(730)).toBe(730 - EDITOR_MIN.height - 1);
    expect(bottomRoom(100)).toBe(0);
  });

  it('keeps stored widths that fit, however wide', () => {
    const stored = { left: 900, right: 700 };
    expect(fitSideWidths(stored, 1600, DOCK_MIN)).toEqual(stored);
    expect(fitSideWidths({ left: 2000, right: null }, 2000, DOCK_MIN)).toEqual({ left: 2000, right: null });
  });

  it('takes the overflow from what each dock has above its minimum, in proportion', () => {
    // 220 and 420 above the minimum, 320 too many: 110 and 210 come off.
    expect(fitSideWidths({ left: 400, right: 600 }, 680, DOCK_MIN)).toEqual({ left: 290, right: 390 });
  });

  it('fits a single dock into the room alone', () => {
    expect(fitSideWidths({ left: 1500, right: null }, 919, DOCK_MIN)).toEqual({ left: 919, right: null });
    expect(fitSideWidths({ left: null, right: 1500 }, 919, DOCK_MIN)).toEqual({ left: null, right: 919 });
  });

  it('goes under the dock minimum only when the editor would otherwise lose its own', () => {
    expect(fitSideWidths({ left: 400, right: 600 }, 360, DOCK_MIN)).toEqual({ left: 180, right: 180 });
    expect(fitSideWidths({ left: 400, right: 600 }, 200, DOCK_MIN)).toEqual({ left: 100, right: 100 });
    expect(fitSideWidths({ left: 400, right: 600 }, 0, DOCK_MIN)).toEqual({ left: 0, right: 0 });
  });

  it('never hands out more than the room', () => {
    for (const room of [0, 1, 179, 361, 555, 999]) {
      const fitted = fitSideWidths({ left: 733, right: 411 }, room, DOCK_MIN);
      expect((fitted.left ?? 0) + (fitted.right ?? 0)).toBeLessThanOrEqual(room);
    }
  });

  it('fits the bottom height into the room', () => {
    expect(fitBottomHeight(3000, 3000)).toBe(3000);
    expect(fitBottomHeight(900, 529)).toBe(529);
    expect(fitBottomHeight(280, 529)).toBe(280);
    expect(fitBottomHeight(280, 0)).toBe(0);
  });
});

describe('the bottom dock row (req-744)', () => {
  it('keeps a panel at 260 px with a seam between two', () => {
    expect(BOTTOM_PANEL_MIN_PX).toBe(260);
    expect(rowCapacity(260)).toBe(1);
    expect(rowCapacity(520)).toBe(1);
    expect(rowCapacity(521)).toBe(2);
    expect(rowCapacity(634)).toBe(2); // 1360 px with the default docks
    expect(rowCapacity(1574)).toBe(6);
    expect(rowCapacity(782)).toBe(3);
  });

  it('shows one panel however narrow the dock, and any number while unmeasured', () => {
    expect(rowCapacity(100)).toBe(1);
    expect(rowCapacity(0)).toBe(1);
    expect(rowCapacity(null)).toBe(Number.POSITIVE_INFINITY);
  });

  it('closes the panels past the capacity, the rightmost first', () => {
    expect(shownInRow(['a', 'b', 'c'], 2)).toEqual(['a', 'b']);
    expect(shownInRow(['a', 'b'], 3)).toEqual(['a', 'b']);
  });

  it('closes the open panel farthest to the right for one opened into a full row', () => {
    expect(closedForRoom(['a', 'b', 'c'], 'c', 2)).toEqual(['b']);
    expect(closedForRoom(['a', 'b', 'c'], 'a', 2)).toEqual(['c']);
    expect(closedForRoom(['a', 'b', 'c', 'd'], 'd', 2)).toEqual(['b', 'c']);
    expect(closedForRoom(['a', 'b'], 'b', 2)).toEqual([]);
    expect(closedForRoom(['a', 'b'], 'b', 1)).toEqual(['a']);
  });
});
