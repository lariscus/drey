import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import type { LogEntry } from '../../../shared/ipc-api';
import { DockService, WidgetRegistryService } from '../dock';
import { leafIds } from '../panes';
import { PaneService } from '../panes';
import { LogService } from '../services/log.service';
import { LayoutResolver } from './layout-resolver';
import type { LayoutSource } from './view-layout';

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

/** A closed-by-default left panel, as `view.service.spec.ts` registers it: the stand-in for a plugin's. */
function registerStub(): void {
  registerOutline();
  TestBed.inject(WidgetRegistryService).registerPluginWidget({
    id: 'stub',
    title: 'Stub',
    defaultDock: 'left',
    defaultOpen: false,
    defaultFlex: 150,
    order: 50,
    mount: () => () => undefined,
  });
}

const savedStore = (): { views: Record<string, unknown> } =>
  JSON.parse(localStorage.getItem('drey.views.saved') ?? '{"views":{}}') as { views: Record<string, unknown> };

describe('the resolver (req-743): one description of a view, compiled into the docks and the document area', () => {
  let resolver: LayoutResolver;
  let dock: DockService;
  let panes: PaneService;
  const warned: string[] = [];

  beforeEach(() => {
    localStorage.clear();
    warned.length = 0;
    TestBed.configureTestingModule({});
    registerStub();
    resolver = TestBed.inject(LayoutResolver);
    dock = TestBed.inject(DockService);
    panes = TestBed.inject(PaneService);
    vi.spyOn(TestBed.inject(LogService), 'record').mockImplementation((level: LogEntry['level'], message: string) => {
      warned.push(`${level} ${message}`);
    });
  });

  /** What each centre leaf of the active view shows. */
  const columns = (): (readonly string[] | undefined)[] => leafIds(panes.root()).map((id) => panes.pane(id)?.tabs);

  it('lays a view without a description out as the frame does, in both services, and opens nothing in it', () => {
    resolver.show('mine', null);
    void resolver.openDocuments('mine', null);

    expect([dock.activeViewId(), panes.activeViewId()]).toEqual(['mine', 'mine']);
    expect(dock.leftIds()).toEqual(['calendar', 'files', 'stub']);
    expect([dock.dockWidth('left'), dock.dockWidth('right')]).toEqual([320, 360]);
    expect(dock.closed('calendar')).toBe(false);
    expect(dock.closed('stub')).toBe(true);
    expect(panes.tabsOfView('mine')).toEqual([]);
  });

  it("reads a plugin's preset into the one description by the SDK's contract: an unknown panel is skipped, a size it leaves out is the base's", () => {
    resolver.show('acme.work', {
      kind: 'preset',
      layout: { left: ['nope', 'files'], right: ['stub', 'calendar'], open: ['files'], folded: ['right'] },
    });

    expect(dock.leftIds()).toContain('files');
    expect(dock.leftIds()).not.toContain('nope');
    expect(dock.rightIds().slice(0, 2)).toEqual(['stub', 'calendar']);
    expect(dock.closed('files')).toBe(false);
    expect(dock.closed('stub')).toBe(true);
    expect(dock.sideFolded('right')).toBe(true);
    expect([dock.dockWidth('left'), dock.dockWidth('right')]).toEqual([256, 380]);
    expect(warned).toEqual([]);
  });

  it('compiles a description into the docks: each region its size and its strip, what is open, folded to its header and folded away', () => {
    resolver.show('acme.review', {
      kind: 'description',
      layout: {
        left: { size: 300, panels: ['files'] },
        right: { size: 400, panels: ['stub'] },
        bottom: { size: 150, panels: ['outline'] },
        open: ['files', 'stub'],
        collapsed: ['stub'],
      },
    });

    expect([dock.dockWidth('left'), dock.dockWidth('right'), dock.dockHeight()]).toEqual([300, 400, 150]);
    expect([dock.sideOf('files'), dock.sideOf('stub'), dock.sideOf('outline')]).toEqual(['left', 'right', 'bottom']);
    expect([dock.leftIds(), dock.rightIds(), dock.bottomIds()]).toEqual([['calendar', 'files'], ['stub'], ['outline']]);
    expect(dock.closed('files')).toBe(false);
    expect(dock.collapsed('stub')).toBe(true);
    // A panel the description does not name stays in its default dock, closed, as a preset's does.
    expect(dock.closed('calendar')).toBe(true);
    expect(warned).toEqual([]);
  });

  it('lays a view with a refused description out as the frame does: nothing of the description, no tab, one log line', () => {
    const opened: string[] = [];
    const source: LayoutSource = {
      kind: 'description',
      opener: (kind, path) => opened.push(path),
      layout: { left: { size: 120, panels: ['files'] }, documents: [{ tabs: [{ kind: 'k', path: 'k://1' }] }], top: true },
    };

    resolver.show('acme.review', source);
    void resolver.openDocuments('acme.review', source);

    expect([dock.dockWidth('left'), dock.dockWidth('right')]).toEqual([320, 360]);
    expect(dock.leftIds()).toEqual(['calendar', 'files', 'stub']);
    expect(dock.closed('calendar')).toBe(false); // Notes' panels: the frame's own
    expect(opened).toEqual([]);
    expect(warned).toEqual([
      'warn view "acme.review": its layout was refused -- left.size is 120, under the 180 px the clamp table draws a side dock at; the view is laid out as the frame is',
    ]);
  });

  it('"Reset layout" of a view whose description is refused returns it to the frame too, and says why, naming what else it refused', () => {
    const source: LayoutSource = { kind: 'description', layout: { left: { panels: ['nope'] }, top: 'yes' } };
    resolver.show('acme.review', source);
    dock.setDockWidth('left', 400);
    warned.length = 0;

    resolver.reset('acme.review', source);

    expect(dock.dockWidth('left')).toBe(320);
    expect(warned).toEqual(['warn view "acme.review": its layout was refused -- left declares no size (and 2 more); the view is laid out as the frame is']);
  });

  it("keeps the owner's resizes per view: a working layout stands over its description, changed or not, until he resets the view", () => {
    const source: LayoutSource = { kind: 'description', layout: { left: { size: 300, panels: ['files'] }, right: { size: 300, panels: ['outline'] } } };
    resolver.show('acme.review', source);
    dock.setDockWidth('left', 420);
    dock.toggle('files');

    resolver.show('notes', null);
    resolver.show('acme.review', { kind: 'description', layout: { left: { size: 200, panels: ['calendar'] }, top: true } });

    expect([dock.dockWidth('left'), dock.dockWidth('right')]).toEqual([420, 300]);
    expect(dock.closed('files')).toBe(true);

    resolver.reset('acme.review', source);

    expect([dock.dockWidth('left'), dock.dockWidth('right')]).toEqual([300, 300]);
    expect(dock.closed('files')).toBe(false);
  });

  // req-763, req-768: the document area is the band; a view's columns are neighbours on it, the
  // declared documents lead the band in their order and the middle one of them is active. Shares are not read.
  it("lays the document area's declared documents at the head of the band, the middle one active", () => {
    const source: LayoutSource = {
      kind: 'description',
      opener: (kind, path) => panes.open(path),
      layout: { documents: [{ tabs: [{ kind: 'k', path: 'a://1' }, { kind: 'k', path: 'a://2' }] }, { tabs: [{ kind: 'k', path: 'b://1' }], width: 5 }] },
    };
    resolver.show('acme.review', source);

    void resolver.openDocuments('acme.review', source);

    expect(columns()).toEqual([['a://1'], ['a://2'], ['b://1']]);
    expect(panes.tabsOfView('acme.review')).toEqual(['a://1', 'a://2', 'b://1']);
    expect(panes.middlePath()).toBe('a://2');
    expect(panes.focusedPane()?.active).toBe('a://2');
  });

  it('a tab that cannot be opened costs its column, which is not made, and a log line: the view shows what it can', () => {
    const source: LayoutSource = {
      kind: 'description',
      opener: (kind, path) => {
        if (path === 'x://1') {
          throw new Error('kind not registered');
        }
        panes.open(path);
      },
      layout: { documents: [{ tabs: [{ kind: 'k', path: 'a://1' }] }, { tabs: [{ kind: 'gone', path: 'x://1' }] }, { tabs: [{ kind: 'k', path: 'c://1' }] }] },
    };
    resolver.show('acme.review', source);

    void resolver.openDocuments('acme.review', source);

    expect(columns()).toEqual([['a://1'], ['c://1']]);
    expect(warned).toEqual(['warn view "acme.review": opening gone x://1 failed: kind not registered']);
  });

  it("one column is a preset's openTabs: into the focused pane, the tree untouched, and on every visit only a tab the view does not hold", () => {
    const opened: string[] = [];
    const source: LayoutSource = {
      kind: 'preset',
      opener: (kind, path) => {
        opened.push(path);
        panes.open(path);
      },
      layout: { left: ['files'], openTabs: [{ kind: 'k', path: 'a://1' }] },
    };
    resolver.show('acme.work', source);
    const tree = panes.root();
    void resolver.openDocuments('acme.work', source);
    expect(opened).toEqual(['a://1']);
    expect(panes.root()).toEqual(tree);

    resolver.show('notes', null);
    resolver.show('acme.work', source);
    void resolver.openDocuments('acme.work', source);

    expect(opened).toEqual(['a://1']); // held already: not opened twice
  });

  it('a reset with columns keeps the documents the view has: none is lost, the declared ones lead the band', () => {
    panes.open('mine.md');
    const source: LayoutSource = {
      kind: 'description',
      opener: (kind, path) => panes.open(path),
      layout: { documents: [{ tabs: [{ kind: 'k', path: 'a://1' }] }, { tabs: [{ kind: 'k', path: 'b://1' }] }, { tabs: [{ kind: 'k', path: 'c://1' }] }] },
    };

    resolver.reset('notes', source);

    expect(columns()).toEqual([['a://1'], ['b://1'], ['c://1'], ['mine.md']]);
  });

  it('keeps the layouts the owner saved: adopts, measures, saves, goes back to one, and forgets it with the view', () => {
    expect(resolver.modified('notes')).toBe(false); // nothing saved yet
    resolver.adopt('notes');
    expect(savedStore().views['notes']).toBeDefined();

    dock.setDockWidth('left', 321);
    expect(resolver.modified('notes')).toBe(true);
    expect(resolver.saved('notes')?.dock.leftW).toBe(320);

    resolver.revert('notes', () => true);
    expect(dock.dockWidth('left')).toBe(320);
    expect(resolver.modified('notes')).toBe(false);

    resolver.forget('notes');
    expect(resolver.saved('notes')).toBeUndefined();
    expect(savedStore().views).toEqual({});
  });

  it('copies the active layout to a new view in both services, and names the view the dock store had showing', () => {
    expect(resolver.storedActiveView()).toBe('notes');
    dock.setDockWidth('right', 420);
    panes.open('a.md');

    resolver.copyActiveTo('mine');
    resolver.show('mine', null);

    expect(dock.dockWidth('right')).toBe(420);
    expect(panes.tabsOfView('mine')).toEqual(['a.md']);
    expect(resolver.storedActiveView()).toBe('mine');
  });
});
