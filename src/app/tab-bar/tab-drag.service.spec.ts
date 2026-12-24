import { TestBed } from '@angular/core/testing';
import { PagerService, PaneService } from '../panes';
import { LayoutGestureService } from '../services/layout-gesture.service';
import { TabDragService } from './tab-drag.service';

/** A detached tab strip with `n` stub `.tab` children at 100px each. */
function fakeBar(paneId: string, n: number): HTMLElement {
  const bar = document.createElement('div');
  bar.setAttribute('data-tabstrip-pane', paneId);
  for (let i = 0; i < n; i++) {
    const tab = document.createElement('div');
    tab.className = 'tab';
    tab.getBoundingClientRect = () =>
      ({ left: i * 100, width: 100, right: 0, top: 0, bottom: 0, height: 0 }) as DOMRect;
    bar.appendChild(tab);
  }
  document.body.appendChild(bar);
  return bar;
}

/** A detached band bar with one stub `.tab` per band entry at 100px each, in band order (req-766). */
function fakeBand(n: number): HTMLElement {
  const bar = document.createElement('div');
  bar.setAttribute('data-tabstrip-band', '');
  for (let i = 0; i < n; i++) {
    const tab = document.createElement('div');
    tab.className = 'tab';
    tab.dataset['bandIndex'] = String(i);
    tab.getBoundingClientRect = () =>
      ({ left: i * 100, width: 100, right: 0, top: 0, bottom: 0, height: 0 }) as DOMRect;
    bar.appendChild(tab);
  }
  document.body.appendChild(bar);
  return bar;
}

function fakeLeaf(paneId: string): HTMLElement {
  const leaf = document.createElement('div');
  leaf.setAttribute('data-pane-id', paneId);
  document.body.appendChild(leaf);
  return leaf;
}

function stubPointTarget(el: Element): void {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => el });
}

function down(svc: TabDragService, paneId: string, path: string): void {
  svc.beginPress(paneId, path, path, false, new MouseEvent('mousedown', { button: 0, clientX: 0, clientY: 0 }));
}
function move(x: number, y = 0): void {
  window.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y }));
}
function up(): void {
  window.dispatchEvent(new MouseEvent('mouseup'));
}

describe('TabDragService', () => {
  let svc: TabDragService;
  let panes: PaneService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    svc = TestBed.inject(TabDragService);
    panes = TestBed.inject(PaneService);
    // req-763: a band entry holds one document, so the strip is a docked editor's.
    panes.open('a.md');
    panes.detachToDock('p1', 'bottom');
    panes.open('b.md'); // p1 (docked): [a.md, b.md]
  });

  afterEach(() => {
    window.dispatchEvent(new Event('blur')); // force teardown of any in-flight drag
    document
      .querySelectorAll('[data-tabstrip-pane], [data-tabstrip-band], [data-pane-id], .drag-overlay, .tab-drag-ghost')
      .forEach((el) => el.remove());
    delete (document as unknown as Record<string, unknown>)['elementFromPoint'];
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  });

  it('a press that never clears the threshold activates the tab, no drag chrome', () => {
    down(svc, 'p1', 'a.md');
    move(2); // < 4px
    up();
    expect(svc.dragging()).toBeNull();
    expect(panes.pane('p1')!.active).toBe('a.md');
    expect(document.querySelector('.drag-overlay')).toBeNull();
  });

  it('promotes past the threshold: dragging set, chrome mounted', () => {
    stubPointTarget(document.body);
    down(svc, 'p1', 'a.md');
    move(20);
    expect(svc.dragging()?.path).toBe('a.md');
    expect(document.querySelector('.tab-drag-ghost')?.textContent).toContain('a.md');
    expect(document.querySelector('.drag-overlay')).not.toBeNull();
  });

  it('over a tab strip: dropTarget is the slot from the pointer x; commits once on drop', () => {
    const bar = fakeBar('p1', 2);
    stubPointTarget(bar);
    down(svc, 'p1', 'a.md');
    move(250); // past both midpoints (50, 150) -> index 2
    expect(svc.dropTarget()).toEqual({ paneId: 'p1', index: 2, kind: 'strip' });
    expect(panes.pane('p1')!.tabs).toEqual(['a.md', 'b.md']); // deferred
    up();
    expect(panes.pane('p1')!.tabs).toEqual(['b.md', 'a.md']); // committed
  });

  it('over a pane body: dropTarget is "body"; dropped on the band, the tab takes its empty entry', () => {
    const entry = panes.band()[0]; // the band's empty pane while p1 is docked
    const leaf = fakeLeaf(entry);
    stubPointTarget(leaf);
    down(svc, 'p1', 'b.md');
    move(20);
    expect(svc.dropTarget()).toEqual({ paneId: entry, index: 0, kind: 'body' });
    up();
    expect(panes.pane(entry)!.tabs).toEqual(['b.md']);
    expect(panes.pane('p1')!.tabs).toEqual(['a.md']);
  });

  it('over a non-pane area: no drop target, no-drop cursor, drop moves nothing', () => {
    stubPointTarget(document.body);
    down(svc, 'p1', 'a.md');
    move(20);
    expect(svc.dropTarget()).toBeNull();
    expect(document.body.style.cursor).toBe('no-drop');
    up();
    expect(panes.pane('p1')!.tabs).toEqual(['a.md', 'b.md']);
  });

  it('Escape during a drag cancels it -- no move', () => {
    const bar = fakeBar('p1', 2);
    stubPointTarget(bar);
    down(svc, 'p1', 'a.md');
    move(250);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(svc.dragging()).toBeNull();
    expect(document.querySelector('.drag-overlay')).toBeNull();
    up();
    expect(panes.pane('p1')!.tabs).toEqual(['a.md', 'b.md']);
  });

  it('the window losing focus mid-drag cancels it -- no move', () => {
    const bar = fakeBar('p1', 2);
    stubPointTarget(bar);
    down(svc, 'p1', 'a.md');
    move(250);
    window.dispatchEvent(new Event('blur'));
    expect(svc.dragging()).toBeNull();
    expect(panes.pane('p1')!.tabs).toEqual(['a.md', 'b.md']);
  });
  describe('the band bar (req-766)', () => {
    let band: string[];
    const docs = (): (string | null)[] => panes.band().map((id) => panes.pane(id)?.active ?? null);

    beforeEach(() => {
      panes.reattachToCenter('p1'); // p1 back: its tabs enter the band as entries
      panes.closeEverywhere('a.md');
      panes.closeEverywhere('b.md');
      for (const p of ['x.md', 'y.md', 'z.md']) {
        panes.open(p);
      }
      band = [...panes.band()];
    });

    it('a band tab dropped at another place moves it along the band; the active entry stays active', () => {
      expect(docs()).toEqual(['x.md', 'y.md', 'z.md']);
      const active = panes.activeId();
      stubPointTarget(fakeBand(3));
      down(svc, band[0], 'x.md');
      move(220); // past the midpoints 50 and 150, before 250 -> place 2
      expect(svc.dropTarget()).toEqual({ paneId: 'a1', index: 2, kind: 'band' });
      expect(docs()).toEqual(['x.md', 'y.md', 'z.md']); // the band holds still while dragged
      up();
      expect(docs()).toEqual(['y.md', 'x.md', 'z.md']);
      expect(panes.activeId()).toBe(active);
    });

    it('a band tab dropped on a column means nothing', () => {
      stubPointTarget(fakeLeaf(band[2]));
      down(svc, band[0], 'x.md');
      move(20);
      expect(svc.dropTarget()).toBeNull();
      up();
      expect(docs()).toEqual(['x.md', 'y.md', 'z.md']);
    });

    it("a docked editor's tab dropped on the bar enters the band at that place", () => {
      panes.focus(band[1]);
      panes.detachToDock(band[1], 'left'); // y.md into the left dock
      const dock = panes.dockPane('left')!;
      expect(docs()).toEqual(['x.md', 'z.md']);
      stubPointTarget(fakeBand(2));
      down(svc, dock, 'y.md');
      move(20); // before the first midpoint -> place 0
      up();
      expect(docs()).toEqual(['y.md', 'x.md', 'z.md']);
    });

    it('refresh reads the drop target again under a still pointer', () => {
      const bar = fakeBand(3);
      stubPointTarget(bar);
      down(svc, band[0], 'x.md');
      move(120);
      expect(svc.dropTarget()?.index).toBe(1);
      bar.querySelectorAll<HTMLElement>('.tab').forEach((tab, i) => {
        tab.getBoundingClientRect = () => ({ left: i * 100 - 100, width: 100 }) as DOMRect;
      });
      svc.refresh();
      expect(svc.dropTarget()?.index).toBe(2);
      expect(svc.pointer()).toEqual({ x: 120, y: 0 });
    });
  });
  describe('areas (ADR-0156)', () => {
    let pager: PagerService;
    const rows = (): string[] => panes.areas().map(({ band }) => band.map((id) => panes.pane(id)?.active).join());
    /** The documents of an area, 1000 px by 1000, with one column. */
    const over = (area: string, paneId: string): void => {
      const columns = document.createElement('div');
      columns.setAttribute('data-drop-area', area);
      columns.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 1000 }) as DOMRect;
      const leaf = fakeLeaf(paneId);
      columns.appendChild(leaf);
      document.body.appendChild(columns);
      stubPointTarget(leaf);
    };

    beforeEach(() => {
      pager = TestBed.inject(PagerService);
      pager.setAreaWidth(1300);
      pager.setAreaHeight(900);
      panes.reattachToCenter('p1');
      panes.open('c.md');
      pager.divideRight(); // b, a | c
    });
    afterEach(() => document.querySelectorAll('[data-drop-area]').forEach((el) => el.remove()));

    it('an edge divides there on release; until then, and after Escape, nothing has moved', () => {
      const before = panes.areas();
      over('a2', panes.paneIdFor('c.md')!);
      down(svc, panes.paneIdFor('a.md')!, 'a.md');
      move(500, 800);
      expect(svc.dropTarget()).toEqual({ paneId: 'a2', index: 0, kind: 'edge', side: 'down' });
      TestBed.tick();
      expect(TestBed.inject(LayoutGestureService).active()).toBe(true);
      expect(panes.areas()).toBe(before);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      up();
      expect(panes.areas()).toBe(before);
      down(svc, panes.paneIdFor('a.md')!, 'a.md');
      move(500, 800);
      up();
      expect(rows()).toEqual(['b.md', 'c.md', 'a.md']);
      expect(panes.focusedPane()?.active).toBe('a.md');
    });

    it('an edge without room is no target, nor the edge of an area by its only tab', () => {
      pager.setAreaWidth(1200);
      over('a2', panes.paneIdFor('c.md')!);
      down(svc, panes.paneIdFor('a.md')!, 'a.md');
      move(900, 500);
      expect(svc.dropTarget()).toBeNull();
      window.dispatchEvent(new Event('blur'));
      down(svc, panes.paneIdFor('c.md')!, 'c.md');
      move(500, 900);
      expect(svc.dropTarget()).toBeNull();
    });

    it('the middle of another area takes the tab into its row, the middle of its own means nothing', () => {
      over('a2', panes.paneIdFor('c.md')!);
      down(svc, panes.paneIdFor('c.md')!, 'c.md');
      move(500, 500);
      expect(svc.dropTarget()).toBeNull();
      window.dispatchEvent(new Event('blur'));
      down(svc, panes.paneIdFor('a.md')!, 'a.md');
      move(500, 500);
      expect(svc.dropTarget()?.kind).toBe('area');
      up();
      expect(rows()).toEqual(['b.md', 'c.md,a.md']);
    });

    it('the row of another area takes the tab at the place shown, and the area goes with its last tab', () => {
      const bar = fakeBand(2);
      bar.setAttribute('data-tabstrip-band', 'a1');
      stubPointTarget(bar);
      down(svc, panes.paneIdFor('c.md')!, 'c.md');
      move(120);
      expect(svc.dropTarget()).toEqual({ paneId: 'a1', index: 1, kind: 'band' });
      up();
      expect(rows()).toEqual(['b.md,c.md,a.md']);
    });
  });
});
