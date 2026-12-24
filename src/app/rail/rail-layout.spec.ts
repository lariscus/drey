import { describe, expect, it } from 'vitest';
import {
  arrangeItems,
  fitRail,
  isSwitcher,
  moveInOrder,
  parseArrangement,
  RAIL_BUTTON,
  RAIL_ITEM_PITCH,
  RAIL_SWITCHER_FRAME,
  splitGroups,
  switcherBlockHeight,
} from './rail-layout';

const items = [
  { key: 'tickets:board', order: 10, seq: 0 },
  { key: 'drawio:new', seq: 1 },
  { key: 'tickets:crew', order: 20, seq: 2 },
  { key: 'browser:new', seq: 3 },
];

/** `k` buttons of one column: 32 px each and the 4 px gaps between them. */
const column = (k: number): number => k * RAIL_ITEM_PITCH - 4;
/** A rail whose top has room for `actions` action buttons above `switchers` switchers, and nothing more. */
const rail = (actions: number, switchers: number): number => column(actions) + switcherBlockHeight(switchers);
/** The room a rail of `available` px leaves above `n` switchers. */
const above = (available: number, n: number): number => available - switcherBlockHeight(n);

describe('arrangeItems', () => {
  it('sorts by spec order, then registration', () => {
    const { visible } = arrangeItems(items, { order: [], hidden: [] });
    expect(visible.map((i) => i.key)).toEqual(['tickets:board', 'tickets:crew', 'drawio:new', 'browser:new']);
  });

  it("puts the owner's order first and splits off hidden items", () => {
    const { visible, hidden } = arrangeItems(items, { order: ['browser:new', 'tickets:crew'], hidden: ['drawio:new'] });
    expect(visible.map((i) => i.key)).toEqual(['browser:new', 'tickets:crew', 'tickets:board']);
    expect(hidden.map((i) => i.key)).toEqual(['drawio:new']);
  });
});

describe('the two groups (req-741)', () => {
  const entry = (key: string, kind: 'command' | 'tab' | 'view') => ({ key, spec: { opens: { kind } } });
  const arranged = {
    visible: [entry('a1', 'command'), entry('s1', 'view'), entry('a2', 'tab'), entry('s2', 'view')],
    hidden: [entry('a3', 'command'), entry('s3', 'view')],
  };

  it('tells a switcher by its target: an item that opens a view, and nothing else', () => {
    expect(isSwitcher(entry('s', 'view'))).toBe(true);
    expect(isSwitcher(entry('a', 'command'))).toBe(false);
    expect(isSwitcher(entry('t', 'tab'))).toBe(false);
  });

  it("splits an arrangement into the actions and the switchers, each in the arrangement's order, hidden ones apart", () => {
    const groups = splitGroups(arranged);
    expect(groups.actions.visible.map((e) => e.key)).toEqual(['a1', 'a2']);
    expect(groups.switchers.visible.map((e) => e.key)).toEqual(['s1', 's2']);
    expect(groups.actions.hidden.map((e) => e.key)).toEqual(['a3']);
    expect(groups.switchers.hidden.map((e) => e.key)).toEqual(['s3']);
  });

  it('counts what the stylesheet draws (`shared/rail-css.spec.ts` holds it to the same numbers)', () => {
    expect(RAIL_BUTTON).toBe(32);
    expect(RAIL_ITEM_PITCH).toBe(36); // a button and the 4 px gap of the column at the top
    expect(RAIL_SWITCHER_FRAME).toBe(12); // the group's 2 px of padding above and below, and its 8 px to the foot
    expect(switcherBlockHeight(0)).toBe(0);
    expect(switcherBlockHeight(1)).toBe(44); // 12 and one button
    expect(switcherBlockHeight(3)).toBe(112); // 12, three buttons and two gaps of 2
  });
});

describe('fitRail', () => {
  it('shows every item while they fit, in either group', () => {
    expect(fitRail(3, 0, rail(3, 0), 0)).toEqual({ actions: 3, switchers: 0, overflow: false });
    expect(fitRail(3, 2, rail(3, 2), 0)).toEqual({ actions: 3, switchers: 2, overflow: false });
    expect(fitRail(0, 2, switcherBlockHeight(2), 0)).toEqual({ actions: 0, switchers: 2, overflow: false });
  });

  it('gives one slot to the overflow button when the actions do not fit', () => {
    expect(fitRail(6, 0, rail(4, 0), 0)).toEqual({ actions: 3, switchers: 0, overflow: true });
  });

  it('shows the overflow button for hidden items even when the rest fit', () => {
    expect(fitRail(2, 1, rail(3, 1), 1)).toEqual({ actions: 2, switchers: 1, overflow: true });
  });

  it('never goes negative in a tiny window', () => {
    expect(fitRail(4, 0, 10, 0)).toEqual({ actions: 0, switchers: 0, overflow: true });
  });

  it('measures a column as it is laid out: three buttons fit in 104 px, which four 36 px slots would have called two', () => {
    expect(fitRail(3, 0, 104, 0)).toEqual({ actions: 3, switchers: 0, overflow: false });
    expect(fitRail(3, 0, 103, 0)).toEqual({ actions: 1, switchers: 0, overflow: true }); // one px short: ⋯ and one action
  });

  it('the actions fold first, the last before the first, while every switcher keeps its button', () => {
    const available = rail(2, 2);
    expect(fitRail(3, 2, available, 0)).toEqual({ actions: 1, switchers: 2, overflow: true });
    expect(above(available, 2)).toBe(column(2)); // the first action and ⋯ above the two switchers
  });

  it('all the actions fold before a switcher does', () => {
    const available = rail(1, 2);
    expect(fitRail(3, 2, available, 0)).toEqual({ actions: 0, switchers: 2, overflow: true });
    expect(above(available, 2)).toBe(RAIL_BUTTON); // ⋯ alone above the two switchers
  });

  it('⋯ gets its slot before a switcher keeps its button: when it does not fit above them, the last switcher folds', () => {
    const available = switcherBlockHeight(2) + 31;
    expect(switcherBlockHeight(2)).toBeLessThanOrEqual(available); // both switchers would have fitted
    expect(fitRail(3, 2, available, 0)).toEqual({ actions: 0, switchers: 1, overflow: true });
    expect(above(available, 1)).toBeGreaterThanOrEqual(RAIL_BUTTON);
  });

  it('folds the last switchers when the group alone does not fit the rail', () => {
    expect(fitRail(0, 3, switcherBlockHeight(2) + 33, 0)).toEqual({ actions: 0, switchers: 2, overflow: true });
    expect(fitRail(0, 3, switcherBlockHeight(2), 0)).toEqual({ actions: 0, switchers: 1, overflow: true });
  });

  it('leaves ⋯ alone in a rail too short for it above any switcher: everything else waits in its menu', () => {
    expect(fitRail(3, 2, 31, 0)).toEqual({ actions: 0, switchers: 0, overflow: true });
    expect(fitRail(0, 2, switcherBlockHeight(1) + RAIL_BUTTON - 2, 0)).toEqual({ actions: 0, switchers: 0, overflow: true });
  });

  it('counts a hidden switcher like a hidden action', () => {
    expect(fitRail(2, 1, rail(3, 1), 1)).toEqual({ actions: 2, switchers: 1, overflow: true });
    expect(fitRail(2, 1, rail(2, 1), 1)).toEqual({ actions: 1, switchers: 1, overflow: true });
  });
});

describe('moveInOrder', () => {
  it('moves a key before another, or to the end', () => {
    expect(moveInOrder(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(moveInOrder(['a', 'b', 'c'], 'a', null)).toEqual(['b', 'c', 'a']);
  });
});

describe('parseArrangement', () => {
  it('reads a stored value defensively', () => {
    expect(parseArrangement({ order: ['a', 3], hidden: 'x' })).toEqual({ order: ['a'], hidden: [] });
    expect(parseArrangement(null)).toEqual({ order: [], hidden: [] });
  });
});
