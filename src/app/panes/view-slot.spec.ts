import { firstArea } from './pane-areas';
import { slotAddTab, slotRemoveTab } from './slot-edits';
import {
  currentArea,
  emptySlot,
  slotBand,
  slotHolds,
  slotPaneIds,
  slotRemapIds,
  slotRenameTab,
  slotTabs,
} from './view-slot';
import type { ViewSlot } from './view-slot';

function bandSlot(): ViewSlot {
  return {
    areas: [{ ...firstArea(['p1', 'p2', 'p4'], 'p2'), wanted: 2 }],
    used: ['a1'],
    panes: {
      p1: { id: 'p1', tabs: ['a'], active: 'a' },
      p2: { id: 'p2', tabs: ['c'], active: 'c' },
      p3: { id: 'p3', tabs: ['d', 'e'], active: 'e' },
      p4: { id: 'p4', tabs: ['f'], active: 'f' },
    },
    focusedId: 'p4',
    dockPanes: { left: null, right: 'p3', bottom: null },
    bandHeights: { left: 280, right: 280, bottom: 280 },
  };
}

function minter(): () => string {
  let n = 10;
  return () => `p${n++}`;
}

describe('view slots (req-763: a band)', () => {
  it('lists panes and tabs, docked editors included', () => {
    const slot = bandSlot();
    expect(slotPaneIds(slot)).toEqual(['p1', 'p2', 'p4', 'p3']);
    expect(slotTabs(slot)).toEqual(['a', 'c', 'f', 'd', 'e']);
    expect(slotHolds(slot, 'd')).toBe(true);
    expect(slotHolds(slot, 'x')).toBe(false);
  });

  it('adds a tab right after the caret entry, active with the caret, once', () => {
    const slot = slotAddTab(bandSlot(), 'x', minter());
    expect(slotBand(slot)).toEqual(['p1', 'p2', 'p4', 'p10']);
    expect(slot.panes['p10']).toEqual({ id: 'p10', tabs: ['x'], active: 'x' });
    expect([currentArea(slot).active, slot.focusedId]).toEqual(['p10', 'p10']);
    expect(slotAddTab(slot, 'x', minter())).toBe(slot);
  });

  it('the empty pane of an empty band takes the first tab', () => {
    const slot = slotAddTab(emptySlot('p9', 280), 'z', minter());
    expect(slotBand(slot)).toEqual(['p9']);
    expect(slot.panes['p9'].tabs).toEqual(['z']);
  });

  it('closing the active entry hands over to its right neighbour; a caret there goes to the active one', () => {
    const slot = slotRemoveTab(bandSlot(), 'c');
    expect(slotBand(slot)).toEqual(['p1', 'p4']);
    expect(currentArea(slot).active).toBe('p4');
    expect(slot.panes['p2']).toBeUndefined();
    const again = slotRemoveTab(bandSlot(), 'f');
    expect([currentArea(again).active, again.focusedId]).toEqual(['p2', 'p2']);
  });

  it('removes a docked tab and takes the dock away with its last one', () => {
    const one = slotRemoveTab(bandSlot(), 'e');
    expect(one.panes['p3']).toEqual({ id: 'p3', tabs: ['d'], active: 'd' });
    const gone = slotRemoveTab(one, 'd');
    expect(gone.dockPanes.right).toBeNull();
    expect(gone.panes['p3']).toBeUndefined();
  });

  it('keeps the band last pane, empty', () => {
    const slot = slotRemoveTab(slotAddTab(emptySlot('p9', 280), 'z', minter()), 'z');
    expect(slotBand(slot)).toEqual(['p9']);
    expect(slot.panes['p9']).toEqual({ id: 'p9', tabs: [], active: null });
  });

  it('renames a tab everywhere in the slot', () => {
    const slot = slotRenameTab(bandSlot(), 'd', 'd2');
    expect(slot.panes['p3']).toEqual({ id: 'p3', tabs: ['d2', 'e'], active: 'e' });
  });

  it('remaps pane ids without touching the tabs, the active entry, the caret or the wish', () => {
    const copy = slotRemapIds(bandSlot(), minter());
    expect(slotBand(copy)).toEqual(['p10', 'p11', 'p12']);
    expect(slotTabs(copy)).toEqual(['a', 'c', 'f', 'd', 'e']);
    expect([currentArea(copy).active, copy.focusedId, copy.dockPanes.right, currentArea(copy).wanted]).toEqual(['p11', 'p12', 'p13', 2]);
  });
});
