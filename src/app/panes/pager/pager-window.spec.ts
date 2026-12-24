import { describe, expect, it } from 'vitest';
import { apertureSlots, apertureStart, canTurn, middleSlot, turnedActive } from './pager-window';

describe('pager-window: the fixed aperture (req-763)', () => {
  it('the middle slot: 1 of 1, the left of 2, the second of 3 and of 4, the third of 5', () => {
    expect([1, 2, 3, 4, 5].map(middleSlot)).toEqual([0, 0, 1, 1, 2]);
  });

  it('lays 1 to 5 slots around a middle document of a long band', () => {
    expect(apertureSlots(9, 4, 1)).toEqual([4]);
    expect(apertureSlots(9, 4, 2)).toEqual([4, 5]);
    expect(apertureSlots(9, 4, 3)).toEqual([3, 4, 5]);
    expect(apertureSlots(9, 4, 4)).toEqual([3, 4, 5, 6]);
    expect(apertureSlots(9, 4, 5)).toEqual([2, 3, 4, 5, 6]);
  });

  it('the band stops at its last document: no empty slot, the active one off the middle (req-775)', () => {
    expect(apertureSlots(9, 8, 1)).toEqual([8]);
    expect(apertureSlots(9, 8, 2)).toEqual([7, 8]);
    expect(apertureSlots(9, 8, 3)).toEqual([6, 7, 8]);
    expect(apertureSlots(9, 8, 4)).toEqual([5, 6, 7, 8]);
    expect(apertureSlots(9, 8, 5)).toEqual([4, 5, 6, 7, 8]);
    expect(apertureSlots(3, 2, 3)).toEqual([0, 1, 2]);
    expect(apertureStart(9, 8, 3)).toBe(6);
  });

  it('fewer documents than slots: the active one still in the middle, the rest empty -- the one case of an empty slot', () => {
    expect(apertureSlots(1, 0, 3)).toEqual([null, 0, null]);
    expect(apertureSlots(2, 0, 4)).toEqual([null, 0, 1, null]);
    expect(apertureSlots(2, 1, 4)).toEqual([0, 1, null, null]);
  });

  it('an empty band or an active index off the band shows nothing', () => {
    expect(apertureSlots(0, 0, 3)).toEqual([]);
    expect(apertureSlots(3, 5, 3)).toEqual([]);
  });

  it('`‹ ›` move the aperture one document and make its middle active; dead once the first or last is in view (req-775)', () => {
    expect(canTurn(9, 4, 3, -1)).toBe(true);
    expect(turnedActive(9, 4, 3, -1)).toBe(3);
    expect(canTurn(9, 1, 3, -1)).toBe(false); // 0 is in view
    expect(turnedActive(9, 1, 3, -1)).toBe(1);
    expect(canTurn(9, 0, 3, 1)).toBe(true);
    expect(turnedActive(9, 0, 3, 1)).toBe(2); // slots 1, 2, 3
    expect(canTurn(9, 7, 3, 1)).toBe(false); // 8 is in view
    expect(canTurn(9, 8, 1, 1)).toBe(false);
    expect(turnedActive(9, 3, 1, 1)).toBe(4);
    expect(canTurn(2, 0, 3, 1)).toBe(false);
    expect(canTurn(2, 1, 3, -1)).toBe(false);
    expect(canTurn(0, 0, 3, 1)).toBe(false);
  });

});
