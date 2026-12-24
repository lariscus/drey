import { describe, expect, it } from 'vitest';
import { canStandAt, divideBlock, drawnColumns, landingBox, movedLine, withSizes, type DrawnArea } from './drawn-areas';
import { columnsOf, type AreaSide, type PaneArea } from './pane-areas';
import { slotOfSnapshot, snapshotOfSlot, type PaneLayoutSnapshot } from './pane-snapshot';
import { detachPane } from './slot-docks';
import { closeTabIn, divideAt, divideDownAt, moveTabTo, openTab, slotAddTab, type TabPlace } from './slot-edits';
import { currentArea, emptySlot, slotBand, slotTabs, type ViewSlot } from './view-slot';

const drawnAreas = (areas: readonly PaneArea[], used: readonly string[], width: number, height = 0): DrawnArea[] =>
  drawnColumns(areas, used, { width, height }).flatMap((column) => column.areas);
const all = (): boolean => true;
const minter = (from = 100): (() => string) => {
  let n = from;
  return () => `p${n++}`;
};

/** One area with a pane for each of `tabs`; the pane of `a` is found by {@link paneOf}. */
function row(...tabs: string[]): ViewSlot {
  const mint = minter(1);
  return tabs.reduce((slot, tab) => slotAddTab(slot, tab, mint), emptySlot('p0', 280));
}
const paneOf = (slot: ViewSlot, tab: string): string => Object.values(slot.panes).find((pane) => pane.tabs.includes(tab))!.id;
const divide = (slot: ViewSlot, tab: string): ViewSlot => divideAt(slot, paneOf(slot, tab), 1 / 2);
const close = (slot: ViewSlot, tab: string): ViewSlot => closeTabIn(slot, paneOf(slot, tab), tab);
const shown = (slot: ViewSlot): string[] => slot.areas.map(({ band }) => band.flatMap((id) => slot.panes[id].tabs).join(''));
const caret = (slot: ViewSlot): string | null => slot.panes[slot.focusedId].active;
const total = (slot: ViewSlot): number => columnsOf(slot.areas).reduce((sum, [{ width }]) => sum + width, 0);
const down = (slot: ViewSlot, tab: string): ViewSlot => divideDownAt(slot, paneOf(slot, tab));
/** The columns, `/` between two areas above each other. */
const grid = (slot: ViewSlot): string => columnsOf(slot.areas).map((column) => column.map(({ band }) => band.flatMap((id) => slot.panes[id].tabs).join('')).join('/')).join(' ');
const heights = (slot: ViewSlot): number[] => slot.areas.map(({ height }) => height);

/** ac/b beside d/x: b was divided down, d right from the upper one, x down from d. */
const four = (): ViewSlot => down(openTab(divide(down(row('a', 'b', 'c', 'd'), 'b'), 'd'), 'x', all, minter()), 'x');

/** ab | d | c: c was divided from the first area, then d from it too. */
const three = (): ViewSlot => divide(divide(row('a', 'b', 'c', 'd'), 'c'), 'd');

describe('dividing and closing (ADR-0156)', () => {
  it('the document goes to a new area right of its own, with the caret; one tab alone is not divided', () => {
    const slot = divide(row('a', 'b', 'c'), 'b');
    expect(shown(slot)).toEqual(['ac', 'b']);
    expect(caret(slot)).toBe('b');
    expect(divide(slot, 'b')).toBe(slot);
    expect(divideBlock(slot.areas, slot.areas[1], { width: 2000, height: 900 }, 'right')).toBe('one-tab');
    expect(divideBlock(slot.areas, slot.areas[0], { width: 1261, height: 900 }, 'right')).toBe('no-room');
    expect(divideBlock(slot.areas, slot.areas[0], { width: 1262, height: 900 }, 'right')).toBeNull();
  });

  it('a new file opens in the area used last, one that is open is shown where it stands', () => {
    const mint = minter();
    const slot = openTab(divide(row('a', 'b'), 'b'), 'x', all, mint);
    expect(shown(slot)).toEqual(['a', 'bx']);
    const back = openTab(slot, 'a', all, mint);
    expect(caret(back)).toBe('a');
    expect(shown(openTab(back, 'y', all, mint))).toEqual(['ay', 'bx']);
  });

  it('an area goes with its last document, its room and the caret to the one it came from; the last area stays, empty', () => {
    let slot = three();
    expect(shown(slot)).toEqual(['ab', 'd', 'c']);
    slot = close(slot, 'd');
    expect(shown(slot)).toEqual(['ab', 'c']);
    expect(currentArea(slot)).toBe(slot.areas[0]);
    slot = close(close(slot, 'a'), 'b');
    expect(shown(slot)).toEqual(['c']);
    expect(slot.areas[0].from).toBeNull();
    expect(total(slot)).toBeCloseTo(1);
    slot = close(slot, 'c');
    expect(shown(slot)).toEqual(['']);
    expect(shown(openTab(slot, 'z', all, minter()))).toEqual(['z']);
  });
});

describe('moving a tab (ADR-0156)', () => {
  const move = (slot: ViewSlot, tab: string, place: TabPlace): ViewSlot => moveTabTo(slot, tab, place, minter(200));

  it('goes to the place shown in another row, keeps its pane and has the caret; its area goes with its last tab', () => {
    const slot = three(); // ab | d | c
    const moved = move(slot, 'd', { area: 'a1', index: 1 });
    expect(shown(moved)).toEqual(['adb', 'c']);
    expect(paneOf(moved, 'd')).toBe(paneOf(slot, 'd'));
    expect([caret(moved), moved.areas[0].active]).toEqual(['d', paneOf(slot, 'd')]);
    expect(total(moved)).toBeCloseTo(1);
    expect(shown(move(slot, 'a', { area: 'a2', index: 1 }))).toEqual(['b', 'd', 'ca']);
  });

  it.each<[AreaSide, string, string]>([
    ['left', 'b ac/x d', 'x a d'],
    ['right', 'ac/x b d', 'a x d'],
    ['up', 'b/ac/x d', 'x/a d'],
    ['down', 'ac/b/x d', 'a/x d'],
  ])('gets an area of its own %s of the one named', (side, own, lone) => {
    const first = down(openTab(divide(row('a', 'b', 'c', 'd'), 'd'), 'a', all, minter()), 'c');
    const slot = move(openTab(first, 'x', all, minter()), 'c', { area: 'a1', index: 2 });
    expect(grid(slot)).toBe('abc/x d');
    const divided = move(slot, 'b', { area: 'a1', side });
    expect(grid(divided)).toBe(own);
    expect(caret(divided)).toBe('b');
    expect(total(divided)).toBeCloseTo(1);
    // The only tab of an area: that area is gone, and the new one has an id none had.
    const moved = move(close(close(slot, 'b'), 'c'), 'x', { area: 'a1', side });
    expect(grid(moved)).toBe(lone);
    expect(moved.areas.map(({ id }) => id)).not.toContain('a3');
  });

  it('a tab of a docked editor enters a row or gets an area; one with nothing beside it stays', () => {
    const slot = detachPane(three(), paneOf(three(), 'd'), 'left', minter(300));
    const moved = move(slot, 'd', { area: 'a2', side: 'down' });
    expect(grid(moved)).toBe('ab c/d');
    expect(moved.dockPanes.left).toBeNull();
    expect(shown(move(slot, 'd', { area: 'a2', index: 0 }))).toEqual(['ab', 'dc']);
    expect(move(three(), 'c', { area: 'a2', side: 'up' })).toEqual(three());
    const alone = detachPane(row('a'), paneOf(row('a'), 'a'), 'left', minter(300));
    expect(shown(move(alone, 'a', { area: 'a1', index: 0 }))).toEqual(['a']);
  });

  it('an edge has room where all stand for themselves then; an area that goes makes room', () => {
    const { areas } = divide(row('a', 'b', 'c'), 'c');
    const can = (from: number, width: number, height: number, side: AreaSide): boolean => canStandAt(areas, areas[from], areas[0], { width, height }, side);
    expect([can(1, 841, 0, 'left'), can(0, 841, 0, 'left'), can(0, 1262, 0, 'left')]).toEqual([true, false, true]);
    expect([can(1, 841, 481, 'up'), can(1, 841, 480, 'up')]).toEqual([true, false]);
    expect(canStandAt(areas, null, areas[1], { width: 1261, height: 900 }, 'right')).toBe(false);
  });

  it('the room it takes is drawn beside the whole column, or in its area', () => {
    const slot = down(divide(row('a', 'b', 'c'), 'c'), 'b');
    const columns = drawnColumns(slot.areas, slot.used, { width: 1001, height: 601 });
    expect(landingBox(columns, 'a3', 'right')).toEqual({ left: 250, top: 0, width: 250, height: 601 });
    expect(landingBox(columns, 'a3', 'down')).toEqual({ left: 0, top: 451, width: 500, height: 150 });
    expect(landingBox(columns, 'a2', null)).toEqual({ left: 501, top: 0, width: 500, height: 601 });
  });
});

describe('a window too narrow for all', () => {
  const drawn = (slot: ViewSlot, width: number): string[] =>
    drawnAreas(slot.areas, slot.used, width).map(({ band }) => band.flatMap((id) => slot.panes[id].tabs).join(''));

  it('the area divided off last joins the one it came from, and the used document stays in view', () => {
    const slot = three();
    expect(drawn(slot, 1262)).toEqual(['ab', 'd', 'c']);
    expect(drawn(slot, 1261)).toEqual(['abd', 'c']);
    expect(drawn(slot, 800)).toEqual(['abdc']);
    expect(drawn(slot, 0)).toEqual(['ab', 'd', 'c']);
    expect(drawnAreas(slot.areas, slot.used, 800)[0].active).toBe(paneOf(slot, 'd'));
  });

  it('a line moves only its two neighbours, holds 420 px, and the widths go to the same areas only', () => {
    const { areas, used } = three();
    const moved = withSizes(areas, movedLine(drawnColumns(areas, used, { width: 2002, height: 0 }), { column: 0, below: null }, 5000));
    const px = drawnAreas(moved, used, 2002).map(({ widthPx }) => Math.round(widthPx));
    expect(px[1]).toBe(420);
    expect(px[2]).toBe(Math.round(drawnAreas(areas, used, 2002)[2].widthPx));
    expect(withSizes(areas, { a1: { width: 1, height: 1 } })).toBe(areas);
  });
});

describe('dividing down (ADR-0156)', () => {
  const drawn = (slot: ViewSlot, width: number, height: number): string =>
    drawnColumns(slot.areas, slot.used, { width, height })
      .map(({ areas }) => areas.map(({ band }) => band.flatMap((id) => slot.panes[id].tabs).join('')).join('/'))
      .join(' ');

  it('the document goes below its own area; to the right of a lower one goes a column of full height', () => {
    const slot = four();
    expect(grid(slot)).toBe('ac/b d/x');
    expect(caret(slot)).toBe('x');
    expect(heights(slot)).toEqual([1 / 2, 1 / 2, 1 / 2, 1 / 2]);
    const lower = divide(openTab(down(row('a', 'b', 'c'), 'b'), 'y', all, minter()), 'y');
    expect(grid(lower)).toBe('ac/b y');
    expect(heights(lower)).toEqual([1 / 2, 1 / 2, 1]);
    expect(total(lower)).toBeCloseTo(1);
  });

  it('it needs a second document and 240 px for each area of the column', () => {
    const { areas } = down(row('a', 'b', 'c'), 'b');
    const reason = (at: number, width: number, height: number): string | null => divideBlock(areas, areas[at], { width, height }, 'down');
    expect(reason(1, 900, 900)).toBe('one-tab');
    expect(reason(0, 900, 721)).toBe('no-room');
    expect(reason(0, 900, 722)).toBeNull();
    expect(reason(0, 900, 0)).toBe('no-room');
    // An area whose column joined another one on the screen.
    const { areas: two } = openTab(divide(row('a', 'b', 'c'), 'c'), 'z', all, minter());
    expect(two.map((area) => divideBlock(two, area, { width: 700, height: 900 }, 'down'))).toEqual([null, 'no-room']);
  });

  it('the room of a closed area stays in its column; the last one of a column gives it to the column it came from', () => {
    const upper = close(close(four(), 'a'), 'c');
    expect(grid(upper)).toBe('b d/x');
    expect(heights(upper)).toEqual([1, 1 / 2, 1 / 2]);
    expect(upper.areas.map(({ id, from }) => [id, from])).toEqual([['a2', null], ['a3', 'a2'], ['a4', 'a3']]);
    const began = close(four(), 'd');
    expect(grid(began)).toBe('ac/b x');
    expect(began.areas[2].from).toBe('a1');
    expect(caret(close(began, 'x'))).not.toBe('b');
    const one = close(began, 'x');
    expect(grid(one)).toBe('ac/b');
    expect(total(one)).toBeCloseTo(1);
    expect(one.areas.map(({ width }) => width)).toEqual([1, 1]);
    // The id of a column that still stands is not given again.
    expect(new Set(divide(openTab(began, 'n', all, minter(200)), 'n').areas.map(({ column }) => column)).size).toBe(3);
  });

  it('too low, the lower area joins; too narrow, the whole younger column does; both come back', () => {
    const slot = four();
    expect(drawn(slot, 900, 481)).toBe('ac/b d/x');
    expect(drawn(slot, 900, 480)).toBe('acb dx');
    expect(drawn(slot, 800, 500)).toBe('acdx/b');
    expect(drawn(slot, 800, 300)).toBe('acbdx');
    const deep = down(openTab(down(row('a', 'b', 'c'), 'b'), 'z', all, minter()), 'z');
    expect(drawn(deep, 900, 500)).toBe('ac/bz');
  });

  it('a line under an area moves its two neighbours only and keeps 240 px', () => {
    const { areas, used } = four();
    const space = { width: 1001, height: 1001 };
    const moved = withSizes(areas, movedLine(drawnColumns(areas, used, space), { column: 1, below: 0 }, 5000));
    const px = drawnColumns(moved, used, space).map((column) => [Math.round(column.widthPx), ...column.areas.map(({ heightPx }) => Math.round(heightPx))]);
    expect(px).toEqual([[500, 500, 500], [500, 760, 240]]);
  });
});

describe('the stored areas', () => {
  const stored = (slot: ViewSlot): PaneLayoutSnapshot => JSON.parse(JSON.stringify(snapshotOfSlot(slot))) as PaneLayoutSnapshot;
  const read = (snap: unknown): ViewSlot => slotOfSnapshot(snap as PaneLayoutSnapshot, all, minter())!;

  it('come back as they were; the one row beside them holds every document', () => {
    const slot = three();
    const back = read(stored(slot));
    expect(back.areas).toEqual(slot.areas);
    expect(caret(back)).toBe('d');
    const { areas: _unknown, ...older } = stored(slot);
    expect(shown(read(older))).toEqual(['abdc']);
    expect(stored(row('a', 'b')).areas).toBeUndefined();
  });

  it('areas above each other come back; a build that knows only widths shows them side by side', () => {
    const slot = four();
    expect(read(stored(slot)).areas).toEqual(slot.areas);
    const older = stored(slot);
    const flat = read({ ...older, areas: older.areas!.map(({ column: _column, height: _height, ...area }) => area) });
    expect(grid(flat)).toBe('ac b d x');
    expect(total(flat)).toBeCloseTo(1);
    // What such a build stores has neither field, and is read as it is.
    expect(stored(three()).areas!.some((area) => 'column' in area || 'height' in area)).toBe(false);
  });

  it('a damaged column or height costs places, never a document', () => {
    const snap = stored(four());
    const [a, b, c, d] = snap.areas!;
    const damaged = [[a, { ...b, column: 7 }, c, d], [a, { ...b, height: -1 }, c, d], [a, c, b, d], [b, d], [{ ...a, from: d.id }, { ...b, from: d.id, height: 9 }, { ...c, column: 'a9' }, { ...d, column: 'a1' }]];
    for (const areas of damaged) {
      const slot = read({ ...snap, areas });
      expect(slotTabs(slot).sort()).toEqual(['a', 'b', 'c', 'd', 'x']);
      expect(total(slot)).toBeCloseTo(1);
      columnsOf(slot.areas).forEach((column) => expect(column.reduce((sum, { height }) => sum + height, 0)).toBeCloseTo(1));
      expect(drawnColumns(slot.areas, slot.used, { width: 500, height: 300 }).flatMap(({ areas: shownAreas }) => shownAreas)).toHaveLength(1);
      expect(slot.areas.flatMap(({ band }) => band)).toEqual(columnsOf(slot.areas).flat().flatMap(({ band }) => band));
    }
  });

  it('a document that no area names goes to the first one, one named twice stands once', () => {
    const snap = stored(three());
    const [first, second, third] = snap.areas!;
    const lost = read({ ...snap, areas: [first, { ...third, panes: [...third.panes, first.panes[0], 'p77'] }] });
    expect(shown(lost)).toEqual(['abd', 'c']);
    expect(total(lost)).toBeCloseTo(1);
    expect(shown(read({ ...snap, areas: [second, third] }))).toEqual(['abd', 'c']);
  });

  it('a damaged list costs places, never a document', () => {
    const snap = stored(three());
    const [first, second] = snap.areas!;
    for (const areas of [null, 'x', [], [null], [{}], [{ ...first, width: 0 }], [first, first], [{ ...first, order: 'x' }, second], [{ ...first, from: 'a9' }, { ...second, from: second.id }]]) {
      const slot = read({ ...snap, areas });
      expect(slotTabs(slot).sort()).toEqual(['a', 'b', 'c', 'd']);
      expect(new Set(slotBand(slot)).size).toBe(4);
      expect(total(slot)).toBeCloseTo(1);
      expect(drawnAreas(slot.areas, slot.used, 500)).toHaveLength(1);
    }
  });

  it('an area whose documents are all refused is gone', () => {
    const snap = stored(three());
    const slot = slotOfSnapshot(snap, (key) => key !== 'd', minter())!;
    expect(shown(slot)).toEqual(['ab', 'c']);
    expect(total(slot)).toBeCloseTo(1);
  });
});
