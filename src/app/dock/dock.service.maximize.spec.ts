import { TestBed } from '@angular/core/testing';
import { DockService } from './dock.service';
import { WidgetRegistryService } from './widget-registry.service';

/** A bottom-dock panel maximized over the centre column (SDK 1.101, req-601b). */
describe('DockService maximize', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  function setup(): DockService {
    const registry = TestBed.inject(WidgetRegistryService);
    registry.registerPluginWidget({
      id: 'terminal',
      title: 'Terminal',
      defaultDock: 'bottom',
      defaultOpen: true,
      defaultFlex: 100,
      mount: () => () => undefined,
    });
    const dock = TestBed.inject(DockService);
    TestBed.tick();
    // The panel arrived in the empty bottom dock of a view of the frame: it waits there folded (D-185), as the
    // owner finds it -- and opens it before he maximizes it.
    dock.toggleBottom();
    return dock;
  }

  it('maximizes a bottom panel and restores it', () => {
    const dock = setup();
    expect(dock.bottomIds()).toContain('terminal');
    expect(dock.setMaximized('terminal', true)).toBe(true);
    expect(dock.bottomMaximized()).toBe(true);
    expect(dock.isMaximized('terminal')).toBe(true);
    expect(dock.setMaximized('terminal', false)).toBe(false);
    expect(dock.bottomMaximized()).toBe(false);
  });

  it('refuses a panel of a side dock', () => {
    const dock = setup();
    expect(dock.setMaximized('files', true)).toBe(false);
    expect(dock.bottomMaximized()).toBe(false);
    expect(dock.isMaximized('files')).toBe(false);
  });

  it('restores when the panel leaves the bottom dock and tells its listeners', () => {
    const dock = setup();
    let heard = 0;
    dock.onMaximizedChange(() => heard++);
    dock.setMaximized('terminal', true);
    TestBed.tick();
    const before = heard;
    dock.moveToDock('terminal', 'right');
    TestBed.tick();
    expect(dock.bottomMaximized()).toBe(false);
    expect(dock.isMaximized('terminal')).toBe(false);
    expect(heard).toBeGreaterThan(before);
    // Back in the bottom dock it stays restored: maximize is never persisted.
    dock.moveToDock('terminal', 'bottom');
    TestBed.tick();
    expect(dock.bottomMaximized()).toBe(false);
  });
});
