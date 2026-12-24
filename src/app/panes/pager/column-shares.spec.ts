import { describe, expect, it } from 'vitest';
import { columnWidths, movedSeam, readColumnShares } from './column-shares';

const round = (widths: readonly number[]): number[] => widths.map((width) => Math.round(width));

describe('the widths of the columns', () => {
  it.each<[string, readonly number[] | undefined, number, number, number[]]>([
    ['nothing set: equal', undefined, 2, 1601, [800, 800]],
    ['a share each', [0.7, 0.3], 2, 1601, [1120, 480]],
    ['narrower: the small one is held at 420, the other gives', [0.7, 0.3], 2, 1201, [780, 420]],
    ['three: the two others give in proportion', [0.6, 0.3, 0.1], 3, 2102, [1120, 560, 420]],
    ['holding one pushes the next under 420 too', [0.7, 0.2, 0.1], 3, 1702, [860, 420, 420]],
    ['420 each and no more', [0.7, 0.3], 2, 841, [420, 420]],
    ['a set of another number of columns: equal', [0.7, 0.3], 3, 2402, [800, 800, 800]],
    ['not measured yet', [0.7, 0.3], 2, 0, [0, 0]],
  ])('%s', (_name, shares, count, area, widths) => {
    expect(round(columnWidths(shares, count, area))).toEqual(widths);
  });

  it.each<[string, number, number, number[]]>([
    ['moves its two neighbours only', 0, 700, [700, 900, 800]],
    ['the second line', 1, 1000, [800, 1000, 600]],
    ['stops at 420 on the left', 0, 10, [420, 1180, 800]],
    ['stops at 420 on the right', 0, 5000, [1180, 420, 800]],
  ])('a dragged line %s', (_name, seam, leftPx, widths) => {
    const moved = movedSeam(undefined, columnWidths(undefined, 3, 2402), seam, leftPx);
    expect(round(columnWidths(moved ?? undefined, 3, 2402))).toEqual(widths);
  });

  it('a line back in the middle keeps nothing', () => {
    const moved = movedSeam(undefined, [800, 800], 0, 1000)!;
    expect(movedSeam(moved, columnWidths(moved, 2, 1601), 0, 800)).toBeNull();
  });

  it('a line dragged in a narrow window follows the mouse, and the column held at 420 there gets its old part back', () => {
    const shares = [0.4, 0.4, 0.2];
    const narrow = columnWidths(shares, 3, 1602);
    expect(round(narrow)).toEqual([590, 590, 420]);
    const moved = movedSeam(shares, narrow, 0, 700)!;
    expect(round(columnWidths(moved, 3, 1602))).toEqual([700, 480, 420]);
    expect(round(columnWidths(moved, 3, 3002))[2]).toBe(600);
  });

  it.each<[string, unknown]>([
    ['nothing', undefined],
    ['no object', 'wide'],
    ['a wrong number of shares', { 2: [0.5, 0.3, 0.2] }],
    ['a share of nothing', { 2: [1, 0] }],
    ['a share that is no number', { 2: ['0.5', null] }],
    ['no list', { 2: { left: 0.5 } }],
    ['one column', { 1: [0.5] }],
  ])('a damaged value means equal columns: %s', (_name, raw) => {
    expect(readColumnShares(raw)).toEqual({});
  });

  it('a damaged set costs only itself', () => {
    expect(readColumnShares({ 2: [0.7, 0.3], 3: [0.5] })).toEqual({ 2: [0.7, 0.3] });
  });
});
