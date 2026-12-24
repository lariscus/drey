import { inAperture } from './pager/pager-window';
import { TestBed } from '@angular/core/testing';
import { PaneService } from './pane.service';

/** The band's documents, in order. */
const docs = (panes: PaneService): (string | null)[] => panes.band().map((id) => panes.pane(id)?.active ?? null);
const activeDoc = (panes: PaneService): string | null => panes.middlePath();
const caretDoc = (panes: PaneService): string | null => panes.focusedPane()?.active ?? null;

/** An aperture of `count` columns over the one area. */
const aperture = (panes: PaneService, count: number): void =>
  panes.useAperture((id) => inAperture(panes.band().indexOf(id), panes.band().length, panes.activeIndex(), count));

describe('PaneService: the band (req-763)', () => {
  let panes: PaneService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    panes = TestBed.inject(PaneService);
  });

  const openAll = (...paths: string[]): void => paths.forEach((p) => panes.open(p));

  it('starts as one empty pane, active and with the caret', () => {
    expect(panes.band()).toEqual(['p1']);
    expect(panes.activeId()).toBe('p1');
    expect(panes.focusedPane()).toEqual({ id: 'p1', tabs: [], active: null });
  });

  describe('open', () => {
    it('the first document fills the empty pane; every next one enters right after the active one', () => {
      openAll('a', 'b', 'c');
      expect(docs(panes)).toEqual(['a', 'b', 'c']);
      panes.activate(panes.band()[0], 'a');
      panes.open('x');
      expect(docs(panes)).toEqual(['a', 'x', 'b', 'c']);
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['x', 'x']);
    });

    it('with the caret in a side column a new document enters right after the one he came from', () => {
      openAll('a', 'b', 'c');
      aperture(panes, 3);
      panes.setActive(panes.band()[1]);
      panes.focus(panes.band()[2]);
      panes.open('x');
      expect(docs(panes)).toEqual(['a', 'b', 'c', 'x']);
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['x', 'x']);
    });

    it('a document open already and out of view is pulled to the middle with the caret, not opened twice', () => {
      openAll('a', 'b', 'c');
      aperture(panes, 1);
      panes.open('a');
      expect(docs(panes)).toEqual(['a', 'b', 'c']);
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['a', 'a']);
    });

    it('a document open already and in view takes the caret; nothing moves (D-217)', () => {
      openAll('a', 'b', 'c');
      aperture(panes, 3);
      panes.open('a');
      expect(docs(panes)).toEqual(['a', 'b', 'c']);
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['c', 'a']);
    });

    it('one pane per document', () => {
      openAll('a', 'b');
      expect(panes.band().map((id) => panes.pane(id)!.tabs)).toEqual([['a'], ['b']]);
    });
  });

  describe('the caret apart from the active document', () => {
    it('a focus into a column in view moves the caret only', () => {
      openAll('a', 'b', 'c');
      aperture(panes, 3);
      panes.setActive(panes.band()[1]);
      panes.focus(panes.band()[2]);
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['b', 'c']);
      expect(panes.ringFocus()).toBe(2);
    });

    it('a focus sent to an entry out of view pulls it to the middle', () => {
      openAll('a', 'b', 'c', 'd');
      aperture(panes, 1);
      panes.focus(panes.band()[0]);
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['a', 'a']);
    });

    it('setActive pulls the band and leaves the caret', () => {
      openAll('a', 'b', 'c');
      panes.setActive(panes.band()[0]);
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['a', 'c']);
    });

    it('activate pulls a band entry to the middle and gives it the caret; a path not there is ignored', () => {
      openAll('a', 'b');
      panes.activate(panes.band()[0], 'a');
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['a', 'a']);
      panes.activate(panes.band()[0], 'zz');
      expect(activeDoc(panes)).toBe('a');
    });

    it('focus ignores an unknown pane id', () => {
      panes.focus('nope');
      expect(panes.focusedId()).toBe('p1');
    });
  });

  describe('closing', () => {
    it('closing the active document makes its right neighbour active, at the band end the left one', () => {
      openAll('a', 'b', 'c');
      panes.activate(panes.band()[1], 'b');
      panes.closeEverywhere('b');
      expect(docs(panes)).toEqual(['a', 'c']);
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['c', 'c']);
      panes.closeEverywhere('c');
      expect(activeDoc(panes)).toBe('a');
    });

    it('closing another document leaves the active one; a caret there goes to the active one', () => {
      openAll('a', 'b', 'c');
      aperture(panes, 3);
      panes.setActive(panes.band()[1]);
      panes.focus(panes.band()[2]);
      panes.closeEverywhere('c');
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['b', 'b']);
      panes.closeEverywhere('a');
      expect(docs(panes)).toEqual(['b']);
    });

    it('closing the last document leaves the band one empty pane', () => {
      openAll('a');
      panes.closeEverywhere('a');
      expect(panes.band()).toEqual(['p1']);
      expect(panes.pane('p1')).toEqual({ id: 'p1', tabs: [], active: null });
      panes.open('b');
      expect(panes.band()).toEqual(['p1']);
    });

  });

  describe('the band order', () => {
    it('a drag moves an entry; the active document stays active', () => {
      openAll('a', 'b', 'c');
      panes.setActive(panes.band()[1]);
      panes.moveTabTo('a', { area: panes.currentArea().id, index: 3 });
      expect(docs(panes)).toEqual(['b', 'c', 'a']);
      expect(activeDoc(panes)).toBe('b');
    });

    it('a view leads the band with its documents, the middle of them active with the caret', () => {
      openAll('a', 'b', 'c', 'd');
      panes.leadBand(['c', 'a']);
      expect(docs(panes)).toEqual(['c', 'a', 'b', 'd']);
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['c', 'c']);
    });

    it('keeps the slider wish', () => {
      panes.setWanted(2.4);
      expect(panes.wanted()).toBe(2);
      panes.setWanted(null);
      expect(panes.wanted()).toBeNull();
    });
  });

  describe('moveToPane and reorder', () => {
    it('a tab dropped on a band entry enters the band right after it, active with the caret', () => {
      openAll('a', 'b');
      panes.detachToDock(panes.band()[1], 'bottom');
      panes.open('c');
      const docked = panes.dockPane('bottom')!;
      panes.moveToPane('c', panes.band()[0], 0);
      expect(docs(panes)).toEqual(['a', 'c']);
      expect(panes.pane(docked)!.tabs).toEqual(['b']);
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['c', 'c']);
    });

    it('a band tab dropped on a docked strip lands there; its entry leaves the band', () => {
      openAll('a', 'b', 'c');
      panes.detachToDock(panes.band()[2], 'right');
      const docked = panes.dockPane('right')!;
      panes.moveToPane('a', docked, 0);
      expect(panes.pane(docked)!.tabs).toEqual(['a', 'c']);
      expect(docs(panes)).toEqual(['b']);
      expect(panes.focusedId()).toBe(docked);
    });

    it('reorders within a docked strip; a no-op for an unopened path', () => {
      openAll('a');
      panes.detachToDock(panes.band()[0], 'left');
      panes.open('b');
      const docked = panes.dockPane('left')!;
      panes.reorder(docked, 'b', 0);
      expect(panes.pane(docked)!.tabs).toEqual(['b', 'a']);
      panes.moveToPane('zz', docked, 0);
      expect(panes.pane(docked)!.tabs).toEqual(['b', 'a']);
    });
  });

  it('renamePath re-points a tab wherever it is', () => {
    openAll('a', 'b');
    panes.renamePath('a', 'a2');
    expect(docs(panes)).toEqual(['a2', 'b']);
    panes.renamePath('zz', 'yy');
    expect(docs(panes)).toEqual(['a2', 'b']);
  });

  describe('dock regions', () => {
    it('detachToDock takes the entry off the band, keeps it whole in the dock, with the caret', () => {
      openAll('a', 'b', 'c');
      const pb = panes.band()[1];
      panes.activate(pb, 'b');
      panes.detachToDock(pb, 'right');
      expect(panes.regionOf(pb)).toBe('dock-right');
      expect(docs(panes)).toEqual(['a', 'c']);
      expect(activeDoc(panes)).toBe('c');
      expect(panes.focusedId()).toBe(pb);
    });

    it('the band last entry leaving for a dock leaves an empty pane on the band', () => {
      openAll('a');
      panes.detachToDock('p1', 'left');
      expect(panes.band().length).toBe(1);
      expect(panes.pane(panes.band()[0])!.tabs).toEqual([]);
      expect(panes.paneIds()).toEqual([panes.band()[0], 'p1']);
    });

    it('a taken dock hands its occupant back to the band first', () => {
      openAll('a', 'b');
      const [pa, pb] = panes.band();
      panes.detachToDock(pa, 'right');
      panes.detachToDock(pb, 'right');
      expect(panes.dockPane('right')).toBe(pb);
      expect(panes.regionOf(pa)).toBe('center');
    });

    it('moves dock to dock and ignores an unknown pane or its own dock', () => {
      openAll('a');
      panes.detachToDock('p1', 'left');
      panes.detachToDock('p1', 'bottom');
      panes.detachToDock('p1', 'bottom');
      panes.detachToDock('nope', 'left');
      expect(panes.dockPane('left')).toBeNull();
      expect(panes.dockPane('bottom')).toBe('p1');
    });

    it('reattachToCenter enters the band after the active entry, each tab its own entry, or takes the empty pane', () => {
      openAll('a');
      panes.detachToDock('p1', 'bottom');
      panes.focus(panes.band()[0]);
      panes.open('x');
      panes.reattachToCenter('p1');
      expect(panes.band()).toEqual([panes.band()[0], 'p1']);
      expect(docs(panes)).toEqual(['x', 'a']);
      expect([activeDoc(panes), panes.focusedId()]).toEqual(['a', 'p1']);
      expect(panes.dockPane('bottom')).toBeNull();
    });

    it('a document opened with the caret in a docked editor opens there', () => {
      openAll('a', 'b');
      panes.detachToDock(panes.band()[1], 'right');
      panes.open('c');
      expect(panes.pane(panes.dockPane('right')!)!.tabs).toEqual(['b', 'c']);
      expect(docs(panes)).toEqual(['a']);
    });

    it('the last tab of a docked editor takes the dock with it; the caret goes to the active entry', () => {
      openAll('a', 'b');
      const pb = panes.band()[1];
      panes.detachToDock(pb, 'right');
      panes.closeInPane(pb, 'b');
      expect(panes.dockPane('right')).toBeNull();
      expect(panes.pane(pb)).toBeNull();
      expect(panes.focusedId()).toBe(panes.activeId());
    });

    it('setBandHeight clamps', () => {
      panes.setBandHeight('left', 10);
      expect(panes.bandHeight('left')).toBe(140);
      panes.setBandHeight('left', 99_999);
      expect(panes.bandHeight('left')).toBe(680);
    });

    it('resetRegions brings every docked editor back and the caret to the active entry', () => {
      openAll('a', 'b', 'c');
      panes.detachToDock(panes.band()[0], 'left');
      panes.detachToDock(panes.band()[0], 'bottom');
      panes.setBandHeight('left', 400);
      panes.resetRegions();
      expect(panes.dockPane('left')).toBeNull();
      expect(panes.dockPane('bottom')).toBeNull();
      expect(panes.bandHeight('left')).toBe(280);
      expect([...docs(panes)].sort()).toEqual(['a', 'b', 'c']);
      expect(panes.focusedId()).toBe(panes.activeId());
    });
  });

  describe('snapshot / restore (ADR-0043)', () => {
    it('stores the band as one and round-trips it with the active entry, the caret, a dock and the wish', () => {
      openAll('a', 'b', 'c', 'd');
      aperture(panes, 3);
      panes.detachToDock(panes.band()[3], 'bottom');
      panes.setActive(panes.band()[1]);
      panes.focus(panes.band()[0]);
      panes.setWanted(2);
      const snap = panes.snapshot();
      expect(snap.root.kind).toBe('split');
      expect(snap.active).toBe(panes.activeId());
      expect(snap.columns).toBe(2);

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({});
      const fresh = TestBed.inject(PaneService);
      expect(fresh.restore(snap, () => true)).toBe(true);
      expect(docs(fresh)).toEqual(['a', 'b', 'c']);
      expect([fresh.middlePath(), fresh.focusedPane()!.active, fresh.wanted()]).toEqual(['b', 'a', 2]);
      expect(fresh.pane(fresh.dockPane('bottom')!)!.tabs).toEqual(['d']);
    });

    it('reads an older split tree as the band, the focused pane document active', () => {
      const ok = panes.restore(
        {
          root: {
            kind: 'split',
            id: 's1',
            direction: 'column',
            children: [
              { kind: 'leaf', paneId: 'p1' },
              { kind: 'leaf', paneId: 'p2' },
            ],
            sizes: [1, 2],
          },
          panes: { p1: { id: 'p1', tabs: ['a', 'b'], active: 'a' }, p2: { id: 'p2', tabs: ['c'], active: 'c' } },
          focusedId: 'p2',
        },
        () => true,
      );
      expect(ok).toBe(true);
      expect(docs(panes)).toEqual(['a', 'b', 'c']);
      expect([activeDoc(panes), caretDoc(panes)]).toEqual(['c', 'c']);
      panes.open('d');
      expect(new Set(panes.paneIds()).size).toBe(4);
    });

    it('returns false when nothing survives', () => {
      openAll('a');
      const snap = panes.snapshot();
      expect(panes.restore(snap, () => false)).toBe(false);
      expect(panes.band()).toEqual(['p1']);
    });
  });
});
