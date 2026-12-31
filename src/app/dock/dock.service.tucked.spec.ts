import { TestBed } from '@angular/core/testing';
import { SettingsService } from '../services/settings.service';
import { DockService } from './dock.service';
import { presetDescription } from './preset-description';
import { WidgetRegistryService } from './widget-registry.service';

const WORK = { frame: true, left: ['orders', 'files', 'git'], right: ['assistant'], open: ['orders'] } as const;

/** The dock with panels of plugins beside Calendar and Files, and a view that names its own strips. */
function make(): DockService {
  const registry = TestBed.inject(WidgetRegistryService);
  const dock = TestBed.inject(DockService);
  dock.frameViews.declare('acme.work', presetDescription(WORK));
  for (const [id, defaultDock] of [['git', 'left'], ['orders', 'left'], ['outline', 'right'], ['assistant', 'right'], ['terminal', 'bottom']] as const) {
    registry.registerPluginWidget({ id, title: id, defaultDock, defaultOpen: false, defaultFlex: 100, mount: () => () => undefined });
    TestBed.tick();
  }
  dock.layOut('acme.work', presetDescription(WORK));
  return dock;
}

function icons(dock: DockService, side: 'left' | 'right' | 'bottom'): string[] {
  return dock.idsFor(side).filter((id) => !dock.behindMore(id));
}

describe('the panels behind the ⋯ of a strip', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  it('a view has icons for the panels it names, in its order; the others are behind, the bottom dock keeps its own', () => {
    const dock = make();
    expect([icons(dock, 'left'), icons(dock, 'right'), icons(dock, 'bottom')]).toEqual([['calendar', 'files', 'git'], ['outline', 'assistant'], ['terminal']]);
    dock.switchView('acme.work');
    expect([icons(dock, 'left'), icons(dock, 'right'), icons(dock, 'bottom')]).toEqual([['orders', 'files', 'git'], ['assistant'], ['terminal']]);
  });

  it('a panel opened from there has its icon until it is closed', () => {
    const dock = make();
    dock.toggle('orders');
    expect(dock.behindMore('orders')).toBe(false);
    dock.toggle('orders');
    expect(dock.behindMore('orders')).toBe(true);
  });

  it('what he moves behind or keeps as an icon holds for that view, over a start and in a copy of the view', () => {
    const dock = make();
    dock.keepIcon('orders');
    dock.tuck('files');
    expect(dock.closed('files')).toBe(true);
    expect(icons(dock, 'left')).toEqual(['calendar', 'git', 'orders']);
    dock.switchView('acme.work');
    expect(icons(dock, 'left')).toEqual(['orders', 'files', 'git']);
    dock.copyActiveTo('view-mine');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const again = make();
    again.switchView('notes');
    expect(icons(again, 'left')).toEqual(['calendar', 'git', 'orders']);
    again.switchView('view-mine');
    expect(icons(again, 'left')).toEqual(['orders', 'files', 'git']);

    again.switchView('notes');
    again.reset();
    expect(icons(again, 'left')).toEqual(['calendar', 'files', 'git']);
  });

  it('a closed panel dropped into another dock keeps its icon there', () => {
    const dock = make();
    dock.moveToDock('terminal', 'left');
    dock.toggle('terminal');
    expect(icons(dock, 'left')).toContain('terminal');
  });

  it('a panel once switched off in the settings lies closed behind the ⋯ in every view, until he keeps its icon', () => {
    const work = { dock: { left: ['calendar', 'files'], right: [], bottom: [] }, open: { calendar: true, files: true } };
    localStorage.setItem('drey.dock', JSON.stringify({ active: 'notes', views: { notes: work, 'view-mine': work } }));
    TestBed.configureTestingModule({
      providers: [{ provide: SettingsService, useValue: { widgetsDisabled: () => new Set(['files', 'terminal']) } }],
    });
    const dock = make();
    for (const view of ['notes', 'view-mine', 'acme.work']) {
      dock.switchView(view);
      expect([dock.behindMore('files'), dock.closed('files'), dock.bottomOpen()]).toEqual([true, true, false]);
      dock.reset();
      expect(dock.behindMore('files')).toBe(true);
    }
    dock.keepIcon('files');
    dock.switchView('notes');
    dock.switchView('acme.work');
    expect([dock.behindMore('files'), dock.closed('files')]).toEqual([false, true]);
  });
});
