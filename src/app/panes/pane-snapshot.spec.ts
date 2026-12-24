import { describe, expect, it } from 'vitest';
import { bandRoot, readBand } from './pane-ring';
import { slotOfSnapshot, snapshotOfSlot, type PaneLayoutSnapshot } from './pane-snapshot';
import { withArea } from './slot-edits';
import { currentArea, emptySlot, slotBand } from './view-slot';

const all = (): boolean => true;
function minter(from: number): () => string {
  let n = from;
  return () => `p${n++}`;
}

/** A session file of before req-763: a row, its right half one pane above another; p1 holds three tabs. */
const OLD: PaneLayoutSnapshot = {
  root: {
    kind: 'split',
    id: 's1',
    direction: 'row',
    children: [
      { kind: 'leaf', paneId: 'p1' },
      {
        kind: 'split',
        id: 's2',
        direction: 'column',
        children: [
          { kind: 'leaf', paneId: 'p2' },
          { kind: 'leaf', paneId: 'p3' },
        ],
        sizes: [2, 1],
      },
    ],
    sizes: [1, 3],
  },
  panes: {
    p1: { id: 'p1', tabs: ['a', 'b', 'c'], active: 'b' },
    p2: { id: 'p2', tabs: ['d'], active: 'd' },
    p3: { id: 'p3', tabs: ['e'], active: 'e' },
  },
  focusedId: 'p2',
};

describe('readBand (req-763)', () => {
  it('reads a split tree left to right and top to bottom, each pane active tab first', () => {
    const read = readBand(OLD.root, OLD.panes, minter(10));
    expect(read.band).toEqual(['p1', 'p10', 'p11', 'p2', 'p3']);
    expect(read.band.map((id) => read.panes[id].tabs)).toEqual([['b'], ['a'], ['c'], ['d'], ['e']]);
  });

  it('leaves out an empty or unknown pane', () => {
    const read = readBand(bandRoot(['p1', 'p2', 'p9']), { p1: { id: 'p1', tabs: ['a'], active: 'a' }, p2: { id: 'p2', tabs: [], active: null } }, minter(10));
    expect(read.band).toEqual(['p1']);
  });
});

describe('pane-snapshot (req-763)', () => {
  it('restores an older session file as the band, the focused pane active, without an error', () => {
    const slot = slotOfSnapshot(OLD, all, minter(10));
    expect(slotBand(slot!)).toEqual(['p1', 'p10', 'p11', 'p2', 'p3']);
    expect(currentArea(slot!).active).toBe('p2');
    expect(slot?.focusedId).toBe('p2');
    expect(currentArea(slot!).wanted).toBeNull();
  });

  it('stores the band as a row of leaves with its active entry and the wish, and reads it back', () => {
    const slot = slotOfSnapshot(OLD, all, minter(10))!;
    const snap = snapshotOfSlot({ ...withArea(slot, { ...slot.areas[0], active: 'p11', wanted: 2 }), focusedId: 'p3' });
    expect(snap.root).toEqual(bandRoot(['p1', 'p10', 'p11', 'p2', 'p3']));
    expect(snap.active).toBe('p11');
    expect(snap.columns).toBe(2);
    const back = slotOfSnapshot(snap, all, minter(20))!;
    expect(slotBand(back)).toEqual(slotBand(slot));
    expect([currentArea(back).active, back.focusedId, currentArea(back).wanted]).toEqual(['p11', 'p3', 2]);
  });

  it('writes no wish while the slider asks for as many as fit', () => {
    expect('columns' in snapshotOfSlot(emptySlot('p1', 280))).toBe(false);
  });

  it('drops tabs that no longer resolve; an active entry that went falls back to the focused pane', () => {
    const slot = slotOfSnapshot({ ...OLD, active: 'p3' }, (path) => path !== 'e', minter(10))!;
    expect(slotBand(slot)).toEqual(['p1', 'p10', 'p11', 'p2']);
    expect(currentArea(slot).active).toBe('p2');
  });

  it('keeps a valid docked editor, drops one that is on the band or empty; a band left empty gets an empty pane', () => {
    const snap: PaneLayoutSnapshot = {
      root: { kind: 'leaf', paneId: 'p1' },
      panes: {
        p1: { id: 'p1', tabs: ['gone'], active: 'gone' },
        p4: { id: 'p4', tabs: ['x'], active: 'x' },
        p5: { id: 'p5', tabs: [], active: null },
      },
      focusedId: 'p4',
      dock: { left: { paneId: 'p4', height: 9999 }, right: { paneId: 'p1', height: 200 }, bottom: { paneId: 'p5', height: 200 } },
    };
    const slot = slotOfSnapshot(snap, (path) => path !== 'gone', minter(10))!;
    expect(slot.dockPanes).toEqual({ left: 'p4', right: null, bottom: null });
    expect(slot.bandHeights.left).toBe(680);
    expect(slotBand(slot)).toEqual(['p10']);
    expect(slot.panes['p10'].tabs).toEqual([]);
    expect(slot.focusedId).toBe('p4');
  });

  it('keeps the widths of the columns; an older file and damaged widths are equal columns, with every tab', () => {
    const old = slotOfSnapshot(OLD, all, minter(10))!;
    const slot = withArea(old, { ...old.areas[0], shares: { 2: [0.7, 0.3] } });
    const stored = JSON.parse(JSON.stringify(snapshotOfSlot(slot))) as PaneLayoutSnapshot;
    expect(slotOfSnapshot(stored, all, minter(20))?.areas[0].shares).toEqual({ 2: [0.7, 0.3] });
    for (const shares of [undefined, 'wide', { 2: [0.7] }]) {
      const back = slotOfSnapshot({ ...stored, shares } as unknown as PaneLayoutSnapshot, all, minter(20))!;
      expect([back.areas[0].shares, slotBand(back)]).toEqual([{}, slotBand(slot)]);
    }
  });

  it('nothing left is null; a wish that is not a count is read as none', () => {
    expect(slotOfSnapshot(OLD, () => false, minter(10))).toBeNull();
    expect(slotOfSnapshot({ ...OLD, columns: 0 }, all, minter(10))?.areas[0].wanted).toBeNull();
  });
});
