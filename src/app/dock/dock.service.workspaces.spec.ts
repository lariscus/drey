import { TestBed } from '@angular/core/testing';
import type { DreyApi, WorkspaceState } from '../../../shared/ipc-api';
import { WorkspaceService } from '../workspace';
import { DockService } from './dock.service';
import { FRAME_REVISION } from './frame-migration';
import { WidgetRegistryService } from './widget-registry.service';

/** The docks as a window on workspace `id` reads them. */
async function docksOf(id: string): Promise<DockService> {
  TestBed.resetTestingModule();
  const state = { enabled: true, workspaces: [], activeId: id, newWorkspacesIn: '' } as WorkspaceState;
  window.dreyApi = { getWorkspaces: () => Promise.resolve(state) } as unknown as DreyApi;
  await TestBed.inject(WorkspaceService).ready;
  return TestBed.inject(DockService);
}

function register(id: string): void {
  TestBed.inject(WidgetRegistryService).registerPluginWidget({
    id,
    title: id,
    defaultDock: 'left',
    defaultOpen: false,
    defaultFlex: 150,
    order: 50,
    mount: () => () => undefined,
  });
}

const stored = (key: string): { frame: number; views: Record<string, { dock: Record<string, string[]>; leftW: number }> } => JSON.parse(localStorage.getItem(key)!);

describe('DockService per workspace', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.clear();
  });

  const NOTES = { dock: { left: ['files', 'calendar'], right: [], bottom: [] }, open: { files: true }, leftW: 300, rightW: 340 };

  it('puts a layout from before the frame onto it under each key: one taken over and one of the workspace itself', async () => {
    const old = JSON.stringify({ active: 'notes', views: { notes: NOTES } });
    localStorage.setItem('drey.dock', old);
    localStorage.setItem('drey.dock:b', JSON.stringify({ active: 'notes', views: { notes: { ...NOTES, leftW: 280 } } }));

    for (const id of ['a', 'b']) {
      expect((await docksOf(id)).dockWidth('left')).toBe(320);
      expect(stored(`drey.dock:${id}`).frame).toBe(FRAME_REVISION);
      expect(stored(`drey.dock:${id}`).views['notes']!.dock['left']!.slice(0, 2)).toEqual(['calendar', 'files']);
    }
    expect(localStorage.getItem('drey.dock')).toBe(old); // the next workspace takes it over as it was
  });

  it('a panel that registers later takes the place the layout taken over keeps for it', async () => {
    const mine = { ...NOTES, dock: { left: ['files'], right: ['acme.panel'], bottom: [] }, open: { 'acme.panel': true } };
    localStorage.setItem('drey.dock', JSON.stringify({ active: 'view-1', frame: FRAME_REVISION, views: { 'view-1': mine, notes: mine } }));
    const dock = await docksOf('a');
    expect(dock.rightIds()).toEqual([]);
    register('acme.panel');
    TestBed.tick();
    expect(dock.rightIds()).toEqual(['acme.panel']);
    expect(dock.closed('acme.panel')).toBe(false);
  });

  it('a panel missing in one workspace keeps its place in the other, and in the views not shown', async () => {
    const mine = { ...NOTES, dock: { left: ['files'], right: ['acme.panel'], bottom: [] }, open: { 'acme.panel': true } };
    localStorage.setItem('drey.dock', JSON.stringify({ active: 'notes', frame: FRAME_REVISION, views: { notes: mine, 'view-1': mine } }));
    (await docksOf('b')).setDockWidth('left', 400);

    expect(stored('drey.dock:b').views['view-1']!.dock['right']).toEqual(['acme.panel']);
    const inA = await docksOf('a');
    register('acme.panel');
    TestBed.tick();
    expect(inA.rightIds()).toEqual(['acme.panel']);
  });
});

describe('the place of a panel whose plugin is not there', () => {
  const VIEW = { dock: { left: ['files', 'acme.first', 'calendar'], right: ['acme.panel'], bottom: [] }, open: { files: true, 'acme.panel': true }, flexes: { 'acme.panel': 7 }, leftW: 320, rightW: 340 };

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('drey.dock:a', JSON.stringify({ active: 'view-1', frame: FRAME_REVISION, views: { 'view-1': VIEW, 'view-2': VIEW } }));
  });
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.clear();
  });

  /** The docks with both panels back: their places, and that the one panel is open at its own weight. */
  function expectPlaces(dock: DockService): void {
    register('acme.panel');
    register('acme.first');
    TestBed.tick();
    expect(dock.leftIds().filter((id) => VIEW.dock.left.includes(id))).toEqual(VIEW.dock.left);
    expect(dock.rightIds()).toEqual(['acme.panel']);
    expect([dock.closed('acme.panel'), dock.flexOf('acme.panel')]).toEqual([false, 7]);
  }

  it('outlasts a start without the plugin in the view that is showing', async () => {
    const without = await docksOf('a');
    TestBed.tick();
    without.setDockWidth('left', 400);
    expect([...without.leftIds(), ...without.rightIds()]).not.toContain('acme.panel');
    const back = await docksOf('a');
    expectPlaces(back);
    expect(back.dockWidth('left')).toBe(400);
  });

  it('outlasts a switch to another view and back, and goes along into a copy of the view', async () => {
    const without = await docksOf('a');
    without.switchView('view-2');
    without.copyActiveTo('view-3');
    without.switchView('view-1');
    for (const view of ['view-1', 'view-2', 'view-3']) {
      const back = await docksOf('a');
      back.switchView(view);
      expectPlaces(back);
    }
  });

  it('is part of the layout Save view keeps and Revert view brings back', async () => {
    const without = await docksOf('a');
    const saved = without.layout();
    without.setDockWidth('left', 400);
    without.applyLayout(saved);
    expect(without.layout()).toEqual(saved);
    expectPlaces(await docksOf('a'));
  });

  it('is kept when the plugin goes while Drey runs, and taken again when it is back', async () => {
    const dock = await docksOf('a');
    const registry = TestBed.inject(WidgetRegistryService);
    const panel = { id: 'acme.panel', title: 'x', defaultDock: 'left', defaultOpen: false, defaultFlex: 150, order: 50, mount: () => () => undefined } as const;
    dock.switchView('view-2');
    const gone = registry.registerPluginWidget(panel);
    TestBed.tick();
    gone();
    TestBed.tick();
    expect(dock.rightIds()).toEqual([]);
    expect(stored('drey.dock:a').views['view-2']!.dock['right']).toEqual(['acme.panel']);
    registry.registerPluginWidget(panel);
    TestBed.tick();
    expect(dock.rightIds()).toEqual(['acme.panel']);
  });

  it('is given up by Reset layout', async () => {
    const without = await docksOf('a');
    without.reset();
    expect(JSON.stringify(stored('drey.dock:a').views['view-1'])).not.toContain('acme.panel');
  });
});
