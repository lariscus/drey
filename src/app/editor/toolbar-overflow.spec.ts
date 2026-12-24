import { overflowingSlots, stripWidth, type ToolbarSlot } from './toolbar-overflow';

const SLOTS: readonly ToolbarSlot[] = [
  { id: 'bold', group: 0, priority: 'A', width: 24 },
  { id: 'italic', group: 0, priority: 'A', width: 24 },
  { id: 'strike', group: 0, priority: 'B', width: 24 },
  { id: 'colour', group: 0, priority: 'A', width: 24 },
  { id: 'code', group: 0, priority: 'B', width: 24 },
  { id: 'paragraph', group: 1, priority: 'A', width: 104 },
  { id: 'bullet', group: 1, priority: 'A', width: 24 },
  { id: 'ordered', group: 1, priority: 'A', width: 24 },
  { id: 'quote', group: 1, priority: 'B', width: 24 },
  { id: 'link', group: 2, priority: 'B', width: 24 },
  { id: 'table', group: 2, priority: 'C', width: 24 },
];

describe('stripWidth', () => {
  it('adds the gaps and one separator per group change', () => {
    expect(stripWidth(SLOTS.slice(0, 2))).toBe(50);
    expect(stripWidth([SLOTS[0], SLOTS[5]])).toBe(24 + 17 + 104);
  });
});

describe('overflowingSlots', () => {
  const full = stripWidth(SLOTS);

  it('keeps everything when the bar fits', () => {
    expect(overflowingSlots(SLOTS, full)).toEqual([]);
  });

  it('moves C out first', () => {
    expect(overflowingSlots(SLOTS, full - 1)).toEqual(['table']);
  });

  it('then B from the right, and drops the emptied group with its separator', () => {
    // Without Table, Link and the insert group's separator, the rest fits.
    const withoutInsert = stripWidth(SLOTS.slice(0, 9));
    expect(overflowingSlots(SLOTS, withoutInsert)).toEqual(['link', 'table']);
    expect(overflowingSlots(SLOTS, withoutInsert - 1)).toEqual(['quote', 'link', 'table']);
  });

  it('moves A out last, from the right end, and lists the overflow in bar order (D-113)', () => {
    const onlyA = SLOTS.filter((slot) => slot.priority === 'A');
    expect(overflowingSlots(SLOTS, stripWidth(onlyA))).toEqual(['strike', 'code', 'quote', 'link', 'table']);
    expect(overflowingSlots(SLOTS, stripWidth(onlyA) - 1)).toEqual(['strike', 'code', 'ordered', 'quote', 'link', 'table']);
    expect(overflowingSlots(SLOTS, 50)).toEqual(SLOTS.slice(2).map((slot) => slot.id));
    expect(overflowingSlots(SLOTS, 0)).toEqual(SLOTS.map((slot) => slot.id));
  });
});
