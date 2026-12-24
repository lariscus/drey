import { TestBed } from '@angular/core/testing';
import { DockService } from './dock.service';
import { WidgetRegistryService } from './widget-registry.service';
import { presetDescription } from './preset-description';

describe('DockService views (ADR-0089)', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  it('keeps one dock layout per view and restores it on switching back', () => {
    const dock = TestBed.inject(DockService);
    dock.toggleSide('left');
    dock.setDockWidth('left', 300);

    dock.switchView('work');
    expect(dock.activeViewId()).toBe('work');
    expect(dock.sideFolded('left')).toBe(false); // a view without a layout starts at the defaults
    expect(dock.dockWidth('left')).toBe(320);
    dock.setDockWidth('left', 400);

    dock.switchView('notes');
    expect(dock.sideFolded('left')).toBe(true);
    expect(dock.dockWidth('left')).toBe(300);
    dock.switchView('work');
    expect(dock.dockWidth('left')).toBe(400);
  });

  it('seeds a preset\'s bottom height, held to the minimum like a resize, once (SDK 1.51)', () => {
    const dock = TestBed.inject(DockService);
    dock.layOut('plain', presetDescription({ bottom: [] }));
    dock.layOut('band', presetDescription({ bottom: [], bottomH: 103.4 }));
    dock.layOut('low', presetDescription({ bottom: [], bottomH: 20 }));
    dock.layOut('high', presetDescription({ bottom: [], bottomH: 5000 }));
    const plainDefault = dock.dockHeight();

    dock.switchView('plain');
    expect(dock.dockHeight()).toBe(plainDefault);
    dock.switchView('band');
    expect(dock.dockHeight()).toBe(103);
    dock.switchView('low');
    expect(dock.dockHeight()).toBe(100);
    dock.switchView('high');
    expect(dock.dockHeight()).toBe(5000);

    // Afterwards the user's height is the truth: a second seed changes nothing.
    dock.switchView('band');
    dock.setBottomHeight(200);
    dock.switchView('notes');
    dock.layOut('band', presetDescription({ bottom: [], bottomH: 103 }));
    dock.switchView('band');
    expect(dock.dockHeight()).toBe(200);
  });

  it('copies the active layout to a new view and drops a deleted one', () => {
    const dock = TestBed.inject(DockService);
    dock.setDockWidth('right', 420);
    dock.copyActiveTo('mine');
    dock.setDockWidth('right', 200);

    dock.switchView('mine');
    expect(dock.dockWidth('right')).toBe(420);
    dock.switchView('notes');
    dock.dropView('mine');
    dock.switchView('mine'); // gone: back to the defaults
    expect(dock.dockWidth('right')).toBe(360);
  });

  it('persists every view and the active one, and reads them back', () => {
    const dock = TestBed.inject(DockService);
    dock.setDockWidth('left', 300);
    dock.switchView('work');
    dock.setDockWidth('left', 410);

    const stored = JSON.parse(localStorage.getItem('drey.dock')!);
    expect(stored.active).toBe('work');
    expect(stored.views.notes.leftW).toBe(300);
    expect(stored.views.work.leftW).toBe(410);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const again = TestBed.inject(DockService);
    expect(again.activeViewId()).toBe('work');
    expect(again.dockWidth('left')).toBe(410);
    again.switchView('notes');
    expect(again.dockWidth('left')).toBe(300);
  });

  it('reads a layout stored before views as the Notes view', () => {
    localStorage.setItem('drey.dock', JSON.stringify({ leftW: 333 }));
    const dock = TestBed.inject(DockService);
    expect(dock.activeViewId()).toBe('notes');
    expect(dock.dockWidth('left')).toBe(320); // on the frame, like every layout stored before req-740
  });

  it("puts the frame's views stored before req-740 onto the frame when the store is read, once; a user view stays", () => {
    const notes = { dock: { left: ['calendar', 'files'], right: ['outline'] }, open: { calendar: true, files: true, outline: true }, leftW: 300, rightW: 340 };
    const work = { dock: { left: ['calendar', 'files', 'outline', 'backlinks'], right: ['assistant'] }, open: { assistant: true }, leftW: 340, rightW: 400 };
    const mine = { dock: { left: ['files', 'calendar'], right: ['outline'] }, open: { files: true }, leftW: 280, rightW: 410 };
    TestBed.inject(WidgetRegistryService).registerPluginWidget({
      id: 'outline',
      title: 'Outline',
      defaultDock: 'right',
      defaultOpen: false,
      defaultFlex: 300,
      order: 15,
      mount: () => () => undefined,
    });
    localStorage.setItem('drey.dock', JSON.stringify({ active: 'notes', views: { notes, 'tickets.work': work, 'view-abc-1': mine } }));
    const dock = TestBed.inject(DockService);
    expect([dock.dockWidth('left'), dock.dockWidth('right')]).toEqual([320, 360]);

    dock.switchView('tickets.work');
    expect(dock.leftIds()).toEqual(['calendar', 'files']);
    expect(dock.rightIds()).toEqual(['outline']);
    expect([dock.dockWidth('left'), dock.dockWidth('right')]).toEqual([320, 360]);

    dock.switchView('view-abc-1');
    expect(dock.leftIds()).toEqual(['files', 'calendar']);
    expect([dock.dockWidth('left'), dock.dockWidth('right')]).toEqual([280, 410]);

    // Once: a width set after the migration is his at the next start.
    dock.switchView('tickets.work');
    dock.setDockWidth('left', 480);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const again = TestBed.inject(DockService);
    expect(again.activeViewId()).toBe('tickets.work');
    expect([again.dockWidth('left'), again.dockWidth('right')]).toEqual([480, 360]);
  });

  it('"Reset layout" resets the active view only', () => {
    const dock = TestBed.inject(DockService);
    dock.setDockWidth('left', 300);
    dock.switchView('work');
    dock.setDockWidth('left', 410);
    dock.reset();
    expect(dock.dockWidth('left')).toBe(320);
    dock.switchView('notes');
    expect(dock.dockWidth('left')).toBe(300);
  });

  it('maps a replaced panel\'s old ids to the panel that took over, once (SDK 1.54)', () => {
    const stored = {
      active: 'notes',
      views: {
        notes: {
          dock: { left: ['files', 'search', 'tasks'], right: ['assistant'], bottom: [] },
          flexes: { search: 333 },
          open: { files: true, search: true, tasks: false },
          collapsed: {},
        },
      },
    };
    localStorage.setItem('drey.dock', JSON.stringify(stored));
    const registry = TestBed.inject(WidgetRegistryService);
    registry.registerPluginWidget({
      id: 'find',
      title: 'Find',
      aliases: ['search'],
      defaultDock: 'left',
      defaultOpen: false,
      defaultFlex: 260,
      mount: () => () => undefined,
    });
    registry.registerPluginWidget({ id: 'tasks', title: 'Tasks', defaultDock: 'right', defaultOpen: false, defaultFlex: 200, mount: () => () => undefined });
    const dock = TestBed.inject(DockService);
    TestBed.tick();
    expect(dock.idsFor('left').filter((id) => ['files', 'find', 'search', 'tasks'].includes(id))).toEqual(['files', 'find', 'tasks']);
    expect(dock.closed('find')).toBe(false);
    expect(dock.closed('tasks')).toBe(true);

    const persisted = JSON.parse(localStorage.getItem('drey.dock')!);
    expect(persisted.views.notes.dock.left).toContain('find');
    expect(JSON.stringify(persisted)).not.toContain('"search"');
  });

  it('brings Tasks as a closed panel into a layout stored before it had a panel of its own, and moves nothing', () => {
    const notes = {
      dock: { left: ['files'], right: ['find', 'outline', 'assistant'], bottom: [] },
      flexes: { find: 333 },
      open: { files: true, find: true, outline: true, assistant: false },
      collapsed: { outline: true },
    };
    localStorage.setItem('drey.dock', JSON.stringify({ active: 'notes', frame: 4, views: { notes } }));
    const registry = TestBed.inject(WidgetRegistryService);
    for (const id of ['find', 'outline', 'assistant', 'tasks']) {
      registry.registerPluginWidget({ id, title: id, defaultDock: 'right', defaultOpen: false, defaultFlex: 200, mount: () => () => undefined });
    }
    const dock = TestBed.inject(DockService);
    TestBed.tick();
    expect(dock.idsFor('right').filter((id) => id !== 'tasks')).toEqual(['find', 'outline', 'assistant']);
    expect(dock.idsFor('right')).toContain('tasks');
    expect(['find', 'outline', 'assistant', 'tasks'].map((id) => dock.closed(id))).toEqual([false, false, true, true]);
    expect(dock.collapsed('outline')).toBe(true);
  });
});
