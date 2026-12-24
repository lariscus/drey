import { TestBed } from '@angular/core/testing';
import { EDITOR_MIN } from './dock-fit';
import { DockService } from './dock.service';
import { FRAME_REVISION } from './frame-migration';
import { WidgetRegistryService } from './widget-registry.service';
import { presetDescription } from './preset-description';

/** A 1280x730 row: the default window less the titlebar and the status bar. */
const ROW = { width: 1280, height: 730 };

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

describe('DockService resize limits (req-362)', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  function make(size: { width: number; height: number } | null = ROW): DockService {
    const dock = (registerStub(), TestBed.inject(DockService));
    dock.setLayoutSize(size);
    return dock;
  }

  /** Puts a panel into the right dock: the core registry fills only the left one. */
  function withRight(dock: DockService): void {
    dock.move('stub', 'right', 0);
  }

  it('has no upper cap of its own', () => {
    const dock = make({ width: 5000, height: 3000 });
    dock.setDockWidth('left', 3000);
    expect(dock.dockWidth('left')).toBe(3000);
    expect(dock.shownWidth('left')).toBe(3000);
    dock.move('calendar', 'bottom', 0);
    dock.setBottomHeight(2000);
    expect(dock.dockHeight()).toBe(2000);
    expect(dock.shownHeight()).toBe(2000);
  });

  it('stops the left dock where the editor would fall under its minimum', () => {
    const dock = make();
    dock.setDockWidth('left', 9000);
    // The right dock holds the Outline stand-in and stands its ground.
    expect(dock.dockWidth('left')).toBe(ROW.width - EDITOR_MIN.width - dock.shownWidth('right') - 2);
  });

  it('stops the right dock where the editor would fall under its minimum', () => {
    const dock = make();
    dock.toggleSide('left');
    withRight(dock);
    dock.setDockWidth('right', 9000);
    expect(dock.dockWidth('right')).toBe(ROW.width - EDITOR_MIN.width - 1);
  });

  it('stops one side dock against the other without shrinking it', () => {
    const dock = make();
    withRight(dock);
    dock.setDockWidth('right', 400);
    // The row is narrower than the owner's window, so the right dock gives way already (req-742) and keeps that width.
    const right = dock.shownWidth('right');
    expect(right).toBeLessThan(400);
    dock.setDockWidth('left', 9000);
    expect(dock.dockWidth('right')).toBe(400);
    expect(dock.dockWidth('left')).toBe(ROW.width - EDITOR_MIN.width - 2 - right);
    expect(dock.shownWidth('right')).toBe(right);

    dock.setDockWidth('right', 9000);
    expect(dock.dockWidth('right')).toBe(400); // the limit is under its stored width here: a pull outwards does not drag it back
    expect(dock.shownWidth('right')).toBe(right);
    expect(dock.shownWidth('left') + dock.shownWidth('right') + 2 + EDITOR_MIN.width).toBe(ROW.width);
  });

  it('gives a folded side dock\'s room to the other', () => {
    const dock = make();
    withRight(dock);
    dock.toggleSide('right');
    dock.setDockWidth('left', 9000);
    expect(dock.dockWidth('left')).toBe(ROW.width - EDITOR_MIN.width - 1);
  });

  it('stops the bottom dock where the editor would fall under its minimum', () => {
    const dock = make();
    dock.move('calendar', 'bottom', 0);
    dock.setBottomHeight(9000);
    expect(dock.dockHeight()).toBe(ROW.height - EDITOR_MIN.height - 1);
    dock.setBottomHeight(10);
    expect(dock.dockHeight()).toBe(100);
  });

  it('keeps the dock minimum on a drag', () => {
    const dock = make();
    dock.setDockWidth('left', 40);
    expect(dock.dockWidth('left')).toBe(180);
  });

  it('keeps a stored oversize: the window folds both docks for the editor, and a larger window draws them', () => {
    localStorage.setItem(
      'drey.dock',
      JSON.stringify({
        dock: { left: ['calendar', 'files'], right: ['stub'], bottom: [] },
        leftW: 4000,
        rightW: 2000,
        bottomH: 5000,
        // A width the owner dragged after the frame came (req-740): the store says so, and it stays his.
        frame: FRAME_REVISION,
      }),
    );
    const dock = make();
    // Neither dock leaves the editor its room in this row: the window folded both (req-742). The stored sizes stay.
    expect(dock.dockWidth('left')).toBe(4000);
    expect(dock.dockWidth('right')).toBe(2000);
    expect(dock.dockHeight()).toBe(5000);
    expect(dock.sideFolded('left')).toBe(true);
    expect(dock.sideFolded('right')).toBe(true);
    expect(dock.shownHeight()).toBe(ROW.height - EDITOR_MIN.height - 1);

    dock.setLayoutSize({ width: 7000, height: 3000 });
    expect(dock.sideFolded('left')).toBe(false);
    expect(dock.sideFolded('right')).toBe(false);
    expect(dock.shownWidth('left')).toBe(4000);
    expect(dock.shownWidth('right')).toBe(2000);
  });

  it('lets the docks give way in a small window and restores them in a large one', () => {
    const dock = make({ width: 2400, height: 1400 });
    withRight(dock);
    dock.setDockWidth('left', 900);
    dock.setDockWidth('right', 700);
    dock.move('calendar', 'bottom', 0);
    dock.setBottomHeight(800);
    expect(dock.shownWidth('left')).toBe(900);
    expect(dock.shownWidth('right')).toBe(700);
    const before = localStorage.getItem('drey.dock');

    // Narrower than the room his docks leave the editor at his window (360 here): the right dock gives way before the editor does.
    dock.setLayoutSize({ width: 1800, height: 500 });
    expect(dock.shownWidth('left')).toBe(900);
    expect(dock.shownWidth('right')).toBe(1800 - 2 - 900 - EDITOR_MIN.width);
    expect(dock.shownHeight()).toBe(500 - EDITOR_MIN.height - 1);
    // Under 260 px the right dock folds by itself; the left keeps its width and the editor takes what the right one had.
    dock.setLayoutSize({ width: 1500, height: 500 });
    expect(dock.sideFolded('right')).toBe(true);
    expect(dock.sideFolded('left')).toBe(false);
    expect(dock.shownWidth('left')).toBe(900);
    // When the editor would lose its room too, the left dock folds as well.
    dock.setLayoutSize({ width: 1260, height: 500 });
    expect(dock.sideFolded('left')).toBe(true);
    // Nothing of it is stored: the sizes are his, and a larger window restores them.
    expect(dock.dockWidth('left')).toBe(900);
    expect(dock.dockWidth('right')).toBe(700);
    expect(dock.dockHeight()).toBe(800);
    expect(localStorage.getItem('drey.dock')).toBe(before);

    dock.setLayoutSize({ width: 2400, height: 1400 });
    expect(dock.sideFolded('left')).toBe(false);
    expect(dock.sideFolded('right')).toBe(false);
    expect(dock.shownWidth('left')).toBe(900);
    expect(dock.shownWidth('right')).toBe(700);
    expect(dock.shownHeight()).toBe(800);
  });

  it('keeps the editor its minimum even when a dock is opened over the rule and must go under its own', () => {
    const dock = make({ width: 600, height: 250 });
    dock.move('calendar', 'bottom', 0);
    // In a row this narrow the window folded both side docks (req-742).
    expect(dock.sideFolded('left')).toBe(true);
    expect(dock.sideFolded('right')).toBe(true);
    // One click unfolds the right dock over the rule, fitted as before the rule: down to 180 and under.
    dock.toggleSide('right');
    expect(dock.sideFolded('right')).toBe(false);
    expect(dock.shownWidth('right')).toBe(600 - EDITOR_MIN.width - 1);
    expect(dock.shownHeight()).toBe(250 - EDITOR_MIN.height - 1);
  });

  it('fits nothing before the row is measured', () => {
    const dock = make(null);
    dock.setDockWidth('left', 9000);
    expect(dock.shownWidth('left')).toBe(9000);
  });

  it('seeds a view preset\'s bottom height without an upper cap', () => {
    const dock = make({ width: 5000, height: 9000 });
    dock.layOut('high', presetDescription({ bottom: [], bottomH: 5000 }));
    dock.switchView('high');
    expect(dock.dockHeight()).toBe(5000);
  });
});
