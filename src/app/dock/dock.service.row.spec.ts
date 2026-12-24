import { TestBed } from '@angular/core/testing';
import { DockService } from './dock.service';
import { WidgetRegistryService } from './widget-registry.service';

/**
 * The bottom dock's row through `DockService` (req-744): open panels lie side
 * by side, each at least 260 px; a panel opened into a full row takes the place of the open one farthest to
 * the right; a narrower window shows fewer panels and brings them back when it widens. At 1360 px with the
 * frame's docks the bottom dock is 634 px wide: two panels.
 */

const RAIL = 44;
const PANELS = ['b1', 'b2', 'b3', 'b4'];

function registerBottomPanels(): void {
  const registry = TestBed.inject(WidgetRegistryService);
  // The right dock's strip is not empty at first run: Outline stands in for it, as the width of the bottom dock needs it.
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
  PANELS.forEach((id, i) => {
    if (registry.descriptor(id) === undefined) {
      registry.registerPluginWidget({
        id,
        title: id,
        defaultDock: 'bottom',
        defaultOpen: true,
        defaultFlex: 100,
        order: 60 + i,
        mount: () => () => undefined,
      });
    }
  });
}

describe('DockService and the bottom dock row (req-744)', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  function make(): DockService {
    registerBottomPanels();
    const dock = TestBed.inject(DockService);
    TestBed.tick();
    // The frame opens only the panels it names: open the stand-ins, with no row measured yet.
    PANELS.filter((id) => dock.closed(id)).forEach((id) => dock.toggle(id));
    return dock;
  }

  function inWindow(width: number, dock: DockService): void {
    dock.setLayoutSize({ width: width - RAIL, height: 730 });
  }

  /** The bottom panels drawn, in their order. */
  function shown(dock: DockService): string[] {
    return dock.idsFor('bottom').filter((id) => !dock.closed(id));
  }

  it('draws every open panel while the row is not measured', () => {
    const dock = make();
    expect(shown(dock)).toEqual(PANELS);
  });

  it('holds two panels of 260 px in the 634 px bottom dock at 1360 px, the rightmost two closed to their icons', () => {
    const dock = make();
    inWindow(1360, dock);
    expect(dock.rowCapacity()).toBe(2);
    expect(shown(dock)).toEqual(['b1', 'b2']);
    expect(dock.closed('b3')).toBe(true);
    expect(dock.closed('b4')).toBe(true);
  });

  it('follows the window as it narrows and brings the panels back as it widens', () => {
    const dock = make();
    inWindow(2400, dock);
    expect(shown(dock)).toEqual(PANELS);
    inWindow(1360, dock);
    expect(shown(dock)).toEqual(['b1', 'b2']);
    inWindow(2400, dock);
    expect(shown(dock)).toEqual(PANELS);
  });

  it('always shows one panel, however narrow the window', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.setLayoutSize({ width: 300, height: 730 });
    expect(shown(dock)).toEqual(['b1']);
  });

  it('opens a panel into a full row in the place of the open one farthest to the right', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.toggle('b2'); // closed: b3 now has room
    expect(shown(dock)).toEqual(['b1', 'b3']);
    dock.toggle('b2'); // opened again into the full row: b3 and b4 give way
    expect(shown(dock)).toEqual(['b1', 'b2']);
  });

  it('opens a closed panel at the end of a full row in the place of the one before it', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.toggle('b2');
    dock.toggle('b3');
    dock.toggle('b4');
    expect(shown(dock)).toEqual(['b1']);
    dock.toggle('b2');
    expect(shown(dock)).toEqual(['b1', 'b2']);
    dock.toggle('b4');
    expect(shown(dock)).toEqual(['b1', 'b4']);
    expect(dock.closed('b2')).toBe(true);
  });

  it('opens a panel squeezed out by the window from its icon, in the place of the rightmost', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.toggle('b4');
    expect(shown(dock)).toEqual(['b1', 'b4']);
    expect(dock.closed('b2')).toBe(true);
    expect(dock.closed('b3')).toBe(true);
  });

  it('openAndExpand makes room the same way', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.openAndExpand('b3');
    expect(shown(dock)).toEqual(['b1', 'b3']);
  });

  it('closes the open one farthest to the right for a panel moved into the row', () => {
    const dock = make();
    inWindow(1360, dock);
    dock.move('b4', 'bottom', 0);
    expect(shown(dock)).toEqual(['b4', 'b1']);
  });

  it('connects a splitter only to a panel the row shows', () => {
    const dock = make();
    inWindow(1360, dock);
    expect(dock.nextOpenId('b1')).toBe('b2');
    expect(dock.nextOpenId('b2')).toBeNull();
  });

  it('keeps the squeezed panels open in the stored layout', () => {
    const dock = make();
    inWindow(1360, dock);
    const open = dock.layout().open;
    expect(PANELS.every((id) => open[id])).toBe(true);
  });
});
