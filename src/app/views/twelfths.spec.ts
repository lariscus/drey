import { twelfths } from './twelfths';

describe('twelfths (req-746)', () => {
  it('leaves equal shares as declared: no column names a width', () => {
    expect(twelfths([undefined, undefined])).toBeUndefined();
  });

  it('keeps shares that sum to 12', () => {
    expect(twelfths([4, 8])).toEqual([4, 8]);
  });

  it('scales shares that do not sum to 12', () => {
    expect(twelfths([8, 8])).toEqual([6, 6]);
    expect(twelfths([1, 1, 1])).toEqual([4, 4, 4]);
    expect(twelfths([2, 3])).toEqual([5, 7]);
  });

  it('gives a column with no share an even part of what the others leave', () => {
    expect(twelfths([4, undefined])).toEqual([4, 8]);
    expect(twelfths([12, undefined])).toEqual([6, 6]);
  });

  it('keeps every column at a share of at least 1', () => {
    expect(twelfths([100, 1, 1])).toEqual([10, 1, 1]);
  });

  it('leaves a share that is not a number over 0 to the validator', () => {
    expect(twelfths([4, 'wide'])).toBeUndefined();
    expect(twelfths([4, -1])).toBeUndefined();
  });
});
