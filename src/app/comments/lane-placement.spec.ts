import { placeLane, type LaneItem } from './lane-placement';

/** Owner's draft A (2026-12-15): rows of 24 px at their lines, one open card at its own line, the others give way. */
describe('placeLane — one open card, the others as rows', () => {
  const ROW = 24;
  const row = (id: string, top: number): LaneItem => ({ id, top, height: ROW, margin: 0 });
  const open = (id: string, top: number, height = 120): LaneItem => ({ id, top, height, margin: 8 });
  const lines = (...tops: number[]): LaneItem[] => tops.map((top, i) => row(`r${i}`, top));

  function expectNoOverlap(items: readonly LaneItem[], at: ReadonlyMap<string, number>): void {
    for (let i = 0; i + 1 < items.length; i++) {
      expect(at.get(items[i]!.id)! + items[i]!.height).toBeLessThanOrEqual(at.get(items[i + 1]!.id)! + 0.001);
    }
  }

  it('with no active thread every row stands at its line, and one that would overlap is pushed under the one before', () => {
    const items = [row('a', 0), row('b', 10), row('c', 200)];
    const at = placeLane(items, []);
    expect([at.get('a'), at.get('b'), at.get('c')]).toEqual([0, 24, 200]);
  });

  it('rows on consecutive 24 px lines all stay at their lines', () => {
    const items = lines(0, 24, 48, 72);
    expect([...placeLane(items, []).values()]).toEqual([0, 24, 48, 72]);
  });

  it('the active card stands exactly at its top: first, middle and last', () => {
    for (const index of [0, 1, 2]) {
      const items = [row('a', 100), row('b', 124), row('c', 148)];
      items[index] = open(items[index]!.id, items[index]!.top);
      const id = items[index]!.id;
      const at = placeLane(items, [{ id, y: items[index]!.top }]);
      expect(at.get(id)).toBe(items[index]!.top);
      expectNoOverlap(items, at);
    }
  });

  it('rows above the open card move up only as far as needed, the rows below down only as far as needed', () => {
    const items = [row('a', 0), row('b', 100), open('card', 110), row('d', 130), row('e', 400)];
    const at = placeLane(items, [{ id: 'card', y: 110 }]);
    expect(at.get('a')).toBe(0);
    // b would end at 124 inside the card: it is lifted to end 8 above it.
    expect(at.get('b')).toBe(110 - 8 - ROW);
    expect(at.get('card')).toBe(110);
    expect(at.get('d')).toBe(110 + 120 + 8);
    // A row far below keeps its line.
    expect(at.get('e')).toBe(400);
    expectNoOverlap(items, at);
  });

  it('a row that stands clear of the open card does not move at all', () => {
    const items = [row('a', 10), open('card', 200), row('c', 500)];
    const at = placeLane(items, [{ id: 'card', y: 200 }]);
    expect([at.get('a'), at.get('card'), at.get('c')]).toEqual([10, 200, 500]);
  });

  it('two threads on the same line: the open one keeps the line, the other gives way', () => {
    const above = placeLane([row('a', 60), open('b', 60)], [{ id: 'b', y: 60 }]);
    expect(above.get('b')).toBe(60);
    expect(above.get('a')).toBe(60 - 8 - ROW);
    const below = placeLane([open('a', 60), row('b', 60)], [{ id: 'a', y: 60 }]);
    expect(below.get('a')).toBe(60);
    expect(below.get('b')).toBe(60 + 120 + 8);
  });

  it('a tall open card between dense rows: the rows give way on both sides and never overlap', () => {
    const items = [...lines(0, 24, 48, 72, 96).map((it, i) => ({ ...it, id: `u${i}` })), open('card', 210, 300), ...lines(220, 244, 268).map((it, i) => ({ ...it, id: `d${i}` }))];
    const at = placeLane(items, [{ id: 'card', y: 210 }]);
    expect(at.get('card')).toBe(210);
    expectNoOverlap(items, at);
    expect(at.get('u4')).toBe(96);
    expect(at.get('d0')).toBe(210 + 300 + 8);
    expect(at.get('d1')).toBe(210 + 300 + 8 + ROW);
  });

  it('rows on every line above the open card: nothing goes above the top, the card stands just under them', () => {
    const items = [...lines(0, 24, 48, 72, 96).map((it, i) => ({ ...it, id: `u${i}` })), open('card', 110, 300), ...lines(120, 144, 168).map((it, i) => ({ ...it, id: `d${i}` }))];
    const at = placeLane(items, [{ id: 'card', y: 110 }]);
    expect(at.get('u0')).toBe(0);
    expect(at.get('u4')).toBe(96);
    expect(at.get('card')).toBe(96 + ROW + 8);
    expectNoOverlap(items, at);
    expect(at.get('d0')).toBe(96 + ROW + 8 + 300 + 8);
  });

  it('the card under the pointer stays where it stood; the open card keeps its line when they fit', () => {
    const items = [row('a', 0), row('b', 30), open('card', 200), row('c', 600)];
    const at = placeLane(items, [
      { id: 'card', y: 200 },
      { id: 'b', y: 44 },
    ]);
    expect(at.get('b')).toBe(44);
    expect(at.get('card')).toBe(200);
    expectNoOverlap(items, at);
  });

  it('a pointer anchor that cannot stand beside the open card is given up, never an overlap', () => {
    const items = [open('card', 100), row('b', 110)];
    const at = placeLane(items, [
      { id: 'card', y: 100 },
      { id: 'b', y: 110 },
    ]);
    expect(at.get('card')).toBe(100);
    expect(at.get('b')).toBe(100 + 120 + 8);
  });

  it('nothing stands above the lane: three rows above an active card on the first lines move it down just enough', () => {
    const items = [row('a', 0), row('b', 0), row('c', 0), open('card', 10)];
    const at = placeLane(items, [{ id: 'card', y: 10 }]);
    expect([at.get('a'), at.get('b'), at.get('c')]).toEqual([0, 24, 48]);
    // The card clears the last row by the card gap: 72 + 8.
    expect(at.get('card')).toBe(80);
    expectNoOverlap(items, at);
    for (const item of items) {
      expect(at.get(item.id)).toBeGreaterThanOrEqual(0);
    }
  });

  it('a card whose rows above fit is not moved, and a pinned row is raised by the same rule', () => {
    const fits = placeLane([row('a', 0), open('card', 40)], [{ id: 'card', y: 40 }]);
    expect(fits.get('card')).toBe(40);
    expect(fits.get('a')).toBe(0);
    const pinned = placeLane([row('a', 0), row('b', 0), row('c', 100)], [{ id: 'b', y: 3 }]);
    expect(pinned.get('b')).toBe(24);
    expect(pinned.get('a')).toBe(0);
  });

  it('anchors that name no item are ignored; an empty lane is empty', () => {
    expect(placeLane([], [{ id: 'x', y: 3 }]).size).toBe(0);
    expect(placeLane([row('a', 5)], [{ id: 'x', y: 3 }]).get('a')).toBe(5);
  });

  it('expanded cards (margin 8 each) push down by the card gap, as before', () => {
    const items = [open('a', 40, 50), open('b', 41, 50), open('c', 300, 50)];
    const at = placeLane(items, []);
    expect([at.get('a'), at.get('b'), at.get('c')]).toEqual([40, 98, 300]);
  });
});
