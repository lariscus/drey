import { TestBed } from '@angular/core/testing';
import { DockService } from './dock.service';
import { WidgetRegistryService } from './widget-registry.service';

/**
 * The fold rule through `DockService` (req-742), on the frame's
 * docks of 320 and 360. A window `width` px wide leaves the docks a row of `width` less the
 * rail (`src/app/rail/rail.css`, 44 px); the lines of the drawn docks and the document area
 * share it.
 */

const RAIL = 44;

/** A right-dock panel closed by default, the stand-in for the core right-dock panel the specs lean on; the frame and the Notes layout name Outline there. */
function registerOutline(): void {
  const registry = TestBed.inject(WidgetRegistryService);
  if (registry.descriptor('outline') === undefined) {
    registry.registerPluginWidget({
      id: 'outline',
      title: 'Outline',
      defaultDock: 'right',
      defaultOpen: false,
      defaultFlex: 300,
      order: 15,
      mount: () => () => undefined,
    });
  }
}

/** A closed-by-default left panel, the stand-in for the removed Open windows panel (req-479). */
function registerStub(): void {
  registerOutline();
  const registry = TestBed.inject(WidgetRegistryService);
  if (registry.descriptor('stub') === undefined) {
    registry.registerPluginWidget({
      id: 'stub',
      title: 'Stub',
      defaultDock: 'left',
      defaultOpen: false,
      defaultFlex: 150,
      order: 50,
      status: () => '0',
      mount: () => () => undefined,
    });
  }
}

describe('DockService and the fold rule (req-742)', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  function make(): DockService {
    registerStub();
    return TestBed.inject(DockService);
  }

  /** Reports a window `width` px wide, as `App` measures the row: the window less the rail. */
  function inWindow(width: number, dock: DockService): void {
    dock.setLayoutSize({ width: width - RAIL, height: 730 });
  }

  /** The width the document area has: the row less a line and a width for each dock drawn. */
  function documentArea(width: number, dock: DockService): number {
    const drawn = (['left', 'right'] as const).filter((side) => !dock.sideFolded(side));
    return width - RAIL - drawn.length - drawn.reduce((sum, side) => sum + dock.shownWidth(side), 0);
  }

  /** `left` and `right` as drawn. */
  function widths(dock: DockService): [number, number] {
    return [dock.shownWidth('left'), dock.shownWidth('right')];
  }

  it("draws both docks at their width at the owner's window, the document area 634", () => {
    const dock = make();
    inWindow(1360, dock);
    expect(widths(dock)).toEqual([320, 360]);
    expect(documentArea(1360, dock)).toBe(634);
    expect(dock.sideFolded('left')).toBe(false);
    expect(dock.sideFolded('right')).toBe(false);
  });

  it('narrowed from the left: the right dock gives way and folds under 1260; the left keeps its width and folds under 999', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.setResizeSide('left');

    // The document area keeps its 634 px and the left dock its 320: the right dock gives way.
    inWindow(1300, dock);
    expect(widths(dock)).toEqual([320, 300]);
    expect(documentArea(1300, dock)).toBe(634);
    inWindow(1260, dock);
    expect(dock.shownWidth('right')).toBe(260);

    // Under 260 it folds by itself; the document area takes what it had.
    inWindow(1259, dock);
    expect(dock.windowFolded('right')).toBe(true);
    expect(dock.sideFolded('right')).toBe(true);
    expect(dock.sideFolded('left')).toBe(false);
    expect(dock.shownWidth('left')).toBe(320);
    expect(documentArea(1259, dock)).toBe(1259 - RAIL - 1 - 320);

    // The left dock keeps its width while the document area shrinks to its room ...
    inWindow(999, dock);
    expect(dock.sideFolded('left')).toBe(false);
    expect(documentArea(999, dock)).toBe(634);
    // ... and folds when that is not enough either.
    inWindow(998, dock);
    expect(dock.windowFolded('left')).toBe(true);
    expect(documentArea(998, dock)).toBe(998 - RAIL);
  });

  it('narrowed from the right: the left dock folds under 1300 and the right under 1039', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.setResizeSide('right');

    inWindow(1300, dock);
    expect(widths(dock)).toEqual([260, 360]);
    expect(documentArea(1300, dock)).toBe(634);
    inWindow(1299, dock);
    expect(dock.windowFolded('left')).toBe(true);
    expect(dock.sideFolded('right')).toBe(false);
    expect(dock.shownWidth('right')).toBe(360);
    inWindow(1039, dock);
    expect(dock.sideFolded('right')).toBe(false);
    expect(documentArea(1039, dock)).toBe(634);
    inWindow(1038, dock);
    expect(dock.windowFolded('right')).toBe(true);
  });

  it('resized from both sides at once, or by the system, takes the fallback: the right dock folds first', () => {
    const dock = make();
    inWindow(1360, dock);
    // No edge dragged yet: the side is none, and the order is that of a drag from the left.
    inWindow(1299, dock);
    expect(widths(dock)).toEqual([320, 299]);
    inWindow(1259, dock);
    expect(dock.windowFolded('right')).toBe(true);
    expect(dock.sideFolded('left')).toBe(false);

    // A drag from the right folds the left dock first. A resize with no dragged side -- both
    // edges, a snap -- takes the fallback: the left dock is back and the right one gives way.
    inWindow(1360, dock);
    dock.setResizeSide('right');
    inWindow(1299, dock);
    expect(dock.windowFolded('left')).toBe(true);
    dock.setResizeSide('none');
    expect(dock.sideFolded('left')).toBe(false);
    expect(widths(dock)).toEqual([320, 299]);
    expect(documentArea(1299, dock)).toBe(634);
  });

  it('grows again: a dock the window folded comes back by itself, and nothing of it was stored', () => {
    const dock = make();
    inWindow(1360, dock);
    const layout = JSON.stringify(dock.layout());
    dock.setResizeSide('left');
    inWindow(998, dock);
    expect([dock.sideFolded('left'), dock.sideFolded('right')]).toEqual([true, true]);
    expect(JSON.stringify(dock.layout())).toBe(layout);

    // Back where it folded: the left dock at its width, the right one still folded.
    inWindow(999, dock);
    expect(dock.sideFolded('left')).toBe(false);
    expect(dock.shownWidth('left')).toBe(320);
    expect(dock.sideFolded('right')).toBe(true);
    inWindow(1259, dock);
    expect(dock.sideFolded('right')).toBe(true);
    // The right dock comes back where it folded -- at 260 -- and is at its width again at 1360.
    inWindow(1260, dock);
    expect(dock.sideFolded('right')).toBe(false);
    expect(dock.shownWidth('right')).toBe(260);
    inWindow(1360, dock);
    expect(widths(dock)).toEqual([320, 360]);
    expect(JSON.stringify(dock.layout())).toBe(layout);
    expect(dock.layout().foldedSides).toEqual([]);
  });

  it('a dock folded by hand stays folded while the window narrows and grows; the other one follows the rule', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.toggleSide('left');
    expect(dock.sideFolded('left')).toBe(true);
    dock.setResizeSide('left');

    // The right dock is the one opposite the dragged edge: it gives way, and folds under 939.
    inWindow(1039, dock);
    expect(dock.shownWidth('right')).toBe(360);
    inWindow(1000, dock);
    expect(dock.shownWidth('right')).toBe(1000 - RAIL - 1 - 634);
    inWindow(939, dock);
    expect(dock.shownWidth('right')).toBe(260);
    inWindow(938, dock);
    expect(dock.windowFolded('right')).toBe(true);

    // Grown again: the right dock is the rule's, the left one is still his.
    inWindow(1360, dock);
    expect(dock.sideFolded('left')).toBe(true);
    expect(dock.sideFolded('right')).toBe(false);
    expect(JSON.parse(localStorage.getItem('drey.dock')!).views.notes.foldedSides).toEqual(['left']);
  });

  it('a dock the window folded stays reachable over its toggle: one click opens it over the rule, one click folds it by hand', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.setResizeSide('left');
    inWindow(1259, dock);
    expect(dock.windowFolded('right')).toBe(true);
    expect(dock.layout().foldedSides).toEqual([]);

    dock.toggleSide('right');
    expect(dock.sideFolded('right')).toBe(false);
    expect(dock.windowFolded('right')).toBe(false);
    expect(widths(dock)).toEqual([320, 360]);
    expect(documentArea(1259, dock)).toBe(1259 - RAIL - 2 - 320 - 360);
    expect(dock.layout().foldedSides).toEqual([]); // not a fold of his

    dock.toggleSide('right');
    expect(dock.sideFolded('right')).toBe(true);
    expect(dock.windowFolded('right')).toBe(false);
    expect(dock.layout().foldedSides).toEqual(['right']);
    inWindow(1360, dock);
    expect(dock.sideFolded('right')).toBe(true); // folded by hand: it stays folded
    dock.toggleSide('right');
    expect(dock.shownWidth('right')).toBe(360);
  });

  it('the rule holds again for a dock opened over the rule once the window is wide enough for it at its size', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.setResizeSide('left');
    inWindow(1259, dock);
    dock.toggleSide('right');

    // The rule would leave it 300 px here; opened by hand it keeps its 360 until it fits at that width.
    inWindow(1300, dock);
    expect(dock.shownWidth('right')).toBe(360);
    expect(documentArea(1300, dock)).toBe(1300 - RAIL - 2 - 320 - 360);
    inWindow(1359, dock);
    expect(dock.shownWidth('right')).toBe(360);

    // At 1360 it is the rule's again: the next narrowing folds it.
    inWindow(1360, dock);
    expect(widths(dock)).toEqual([320, 360]);
    inWindow(1259, dock);
    expect(dock.windowFolded('right')).toBe(true);
  });

  it('folds nothing while the window does not get narrower: another edge dragged holds a dock open until the window narrows', () => {
    const dock = make();
    // The window the app opens with: the right dock gives way to 280, the document area keeps its 634.
    inWindow(1280, dock);
    expect(widths(dock)).toEqual([320, 280]);
    expect(documentArea(1280, dock)).toBe(634);

    // He takes the right edge. From the right the rule folds the left dock under 1300 -- but
    // the window did not get narrower: the dock stays, at its width, and the right one is at its own.
    dock.setResizeSide('right');
    expect(dock.sideFolded('left')).toBe(false);
    expect(widths(dock)).toEqual([320, 360]);
    expect(documentArea(1280, dock)).toBe(1280 - RAIL - 2 - 320 - 360);

    // A wider window changes the document area only. A report of another height is no narrowing.
    inWindow(1300, dock);
    expect(widths(dock)).toEqual([320, 360]);
    dock.setLayoutSize({ width: 1300 - RAIL, height: 500 });
    expect(dock.sideFolded('left')).toBe(false);

    // The first step that narrows folds it.
    inWindow(1299, dock);
    expect(dock.windowFolded('left')).toBe(true);
    expect(dock.shownWidth('right')).toBe(360);
  });

  it('brings a dock the window folded back for the edge he drags, and holds the one opposite until the window narrows', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.setResizeSide('left');
    inWindow(1259, dock);
    expect(dock.sideFolded('right')).toBe(true);

    // Now he drags the right edge, at the same width: the right dock is the rule's there and
    // comes back; the left one, which the rule would fold, stays until the window narrows.
    dock.setResizeSide('right');
    expect(widths(dock)).toEqual([320, 360]);
    expect(dock.sideFolded('left')).toBe(false);
    expect(documentArea(1259, dock)).toBe(1259 - RAIL - 2 - 320 - 360);

    inWindow(1258, dock);
    expect(dock.windowFolded('left')).toBe(true);
    expect(dock.shownWidth('right')).toBe(360);
  });

  it('a panel revealed in a dock the window folded, or dropped into it, opens the dock over the rule', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.setResizeSide('left');
    inWindow(1259, dock);
    expect(dock.windowFolded('right')).toBe(true);

    dock.openAndExpand('outline');
    expect(dock.sideFolded('right')).toBe(false);
    expect(dock.shownWidth('right')).toBe(360);

    // Folded by the window again, a panel dropped into it opens it too.
    inWindow(1360, dock);
    inWindow(1259, dock);
    expect(dock.windowFolded('right')).toBe(true);
    dock.move('calendar', 'right', 0);
    expect(dock.sideFolded('right')).toBe(false);
    expect(dock.rightIds()).toContain('calendar');
  });

  it('a dock he drags wider by hand keeps its width until the window narrows', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.toggleSide('right');
    dock.setResizeSide('left');
    inWindow(1100, dock);
    expect(dock.shownWidth('left')).toBe(320);
    expect(documentArea(1100, dock)).toBe(1100 - RAIL - 1 - 320);

    // Wider than the rule could keep with the document area's room: it is his width while the window stands.
    dock.setDockWidth('left', 500);
    expect(dock.shownWidth('left')).toBe(500);
    expect(dock.sideFolded('left')).toBe(false);
    dock.setDockWidth('left', 650);
    expect(dock.shownWidth('left')).toBe(650);
    expect(documentArea(1100, dock)).toBe(1100 - RAIL - 1 - 650);

    // The window narrows: the rule folds it, for the document area could not keep its room with it.
    inWindow(1099, dock);
    expect(dock.windowFolded('left')).toBe(true);
  });

  it("in a view of his own the document area keeps what his docks leave it at the owner's window", () => {
    const dock = make();
    inWindow(1360, dock);
    dock.setResizeSide('left');
    // The left dock dragged to where the editor keeps its minimum: nothing folds at rest for the frame's sake.
    dock.setDockWidth('left', 594);
    expect(widths(dock)).toEqual([594, 360]);
    expect(documentArea(1360, dock)).toBe(360);
    expect(dock.sideFolded('right')).toBe(false);

    inWindow(1300, dock);
    expect(widths(dock)).toEqual([594, 300]);
    inWindow(1259, dock);
    expect(dock.windowFolded('right')).toBe(true);
    inWindow(1000, dock);
    expect(dock.sideFolded('left')).toBe(false);
    inWindow(999, dock);
    expect(dock.sideFolded('left')).toBe(false);
    inWindow(998, dock);
    expect(dock.windowFolded('left')).toBe(true);
  });

  it('a view switched to, reverted or reset starts with the rule alone', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.setResizeSide('left');
    inWindow(1259, dock);
    dock.toggleSide('right');
    expect(dock.sideFolded('right')).toBe(false);

    dock.switchView('other');
    expect(dock.activeViewId()).toBe('other');
    expect(dock.sideFolded('right')).toBe(true);
    dock.switchView('notes');
    expect(dock.sideFolded('right')).toBe(true); // what he opened over the rule was not kept

    dock.toggleSide('right');
    expect(dock.sideFolded('right')).toBe(false);
    dock.reset();
    expect(dock.sideFolded('right')).toBe(true);
  });

  it('never folds the bottom dock', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.move('calendar', 'bottom', 0);
    inWindow(800, dock);
    expect(dock.sideFolded('left')).toBe(true);
    expect(dock.sideFolded('right')).toBe(true);
    expect(dock.sideFolded('bottom')).toBe(false);
  });

  it('folds nothing before the row is measured, and takes the rule as it stands at the first measure', () => {
    const dock = make();
    dock.setResizeSide('left');
    expect(dock.sideFolded('right')).toBe(false);
    inWindow(1100, dock);
    expect(dock.windowFolded('right')).toBe(true);
    expect(dock.sideFolded('left')).toBe(false);
  });

  it('a dock that gets its first panel while the window is too narrow for it takes the rule as it stands', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.move('outline', 'left', 0); // the right dock is empty now
    expect(dock.hasRight()).toBe(false);
    dock.setResizeSide('left');
    inWindow(1100, dock);

    // A panel that registers after the row was measured lands in the right dock: nothing was open there to hold.
    TestBed.inject(WidgetRegistryService).registerPluginWidget({
      id: 'late',
      title: 'Late',
      defaultDock: 'right',
      defaultOpen: true,
      defaultFlex: 100,
      order: 60,
      mount: () => () => undefined,
    });
    TestBed.tick();
    expect(dock.rightIds()).toEqual(['late']);
    expect(dock.windowFolded('right')).toBe(true);
  });
});
