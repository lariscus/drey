import { describe, expect, it } from 'vitest';
import { caretAfterPull, enterAfter, enterAfterActive, leaveBand, ledBand, moveInBand, placedAfter, pulledBy } from './pane-band';

const band = ['a', 'b', 'c', 'd', 'e'];

describe('pane-band (req-763)', () => {
  it('a new document enters right after the active one and becomes active', () => {
    expect(enterAfterActive({ band, active: 1 }, 'x')).toEqual({ band: ['a', 'b', 'x', 'c', 'd', 'e'], active: 2 });
    expect(enterAfterActive({ band, active: 4 }, 'x')).toEqual({ band: [...band, 'x'], active: 5 });
    expect(enterAfterActive({ band: [], active: -1 }, 'x')).toEqual({ band: ['x'], active: 0 });
  });

  it('enters after an anchor, or after the active one when the anchor is not on the band', () => {
    expect(enterAfter({ band, active: 0 }, 'c', 'x').band).toEqual(['a', 'b', 'c', 'x', 'd', 'e']);
    expect(enterAfter({ band, active: 0 }, 'zz', 'x').band).toEqual(['a', 'x', 'b', 'c', 'd', 'e']);
  });

  it('req-890: an entry on the band moves right after the anchor, which becomes the active one', () => {
    expect(placedAfter({ band, active: 4 }, 'b', 'e')).toEqual({ band: ['a', 'b', 'e', 'c', 'd'], active: 1 });
    expect(placedAfter({ band, active: 0 }, 'd', 'a')).toEqual({ band: ['b', 'c', 'd', 'a', 'e'], active: 2 });
    expect(placedAfter({ band, active: 3 }, 'b', 'c')).toEqual({ band, active: 1 });
  });

  it('req-890: unchanged when the anchor or the entry is not on the band, or both are one', () => {
    expect(placedAfter({ band, active: 2 }, 'zz', 'a')).toEqual({ band, active: 2 });
    expect(placedAfter({ band, active: 2 }, 'a', 'zz')).toEqual({ band, active: 2 });
    expect(placedAfter({ band, active: 2 }, 'a', 'a')).toEqual({ band, active: 2 });
  });

  it('closing the active document makes its right neighbour active, at the end the left one', () => {
    expect(leaveBand({ band, active: 2 }, 'c')).toEqual({ band: ['a', 'b', 'd', 'e'], active: 2 });
    expect(leaveBand({ band, active: 4 }, 'e')).toEqual({ band: ['a', 'b', 'c', 'd'], active: 3 });
  });

  it('closing another document leaves the active one active', () => {
    expect(leaveBand({ band, active: 2 }, 'a')).toEqual({ band: ['b', 'c', 'd', 'e'], active: 1 });
    expect(leaveBand({ band, active: 2 }, 'e')).toEqual({ band: ['a', 'b', 'c', 'd'], active: 2 });
    expect(leaveBand({ band: ['a'], active: 0 }, 'a')).toEqual({ band: [], active: -1 });
    expect(leaveBand({ band, active: 2 }, 'zz')).toEqual({ band, active: 2 });
  });

  it('pulls one document at a time and stops at the ends', () => {
    expect(pulledBy({ band, active: 2 }, 1)).toBe(3);
    expect(pulledBy({ band, active: 4 }, 1)).toBe(4);
    expect(pulledBy({ band, active: 0 }, -1)).toBe(0);
    expect(pulledBy({ band: [], active: -1 }, 1)).toBe(-1);
  });

  it('a drag reorders the band; the active document stays active', () => {
    expect(moveInBand({ band, active: 2 }, 0, 4)).toEqual({ band: ['b', 'c', 'd', 'e', 'a'], active: 1 });
    expect(moveInBand({ band, active: 2 }, 2, 0)).toEqual({ band: ['c', 'a', 'b', 'd', 'e'], active: 0 });
  });

  it('a click, Ctrl+Alt+arrow and an opened document put the caret into the middle column', () => {
    expect(caretAfterPull('middle', 1, { n: 5, active: 3, count: 3 })).toBe(3);
    expect(caretAfterPull('middle', -1, { n: 5, active: 3, count: 3 })).toBe(3);
  });

  it('the arrows leave the caret with its document while it stays in view', () => {
    // three columns, the caret in the right column at 3, the band pulled from 2 to 3: 3 is the middle now, still in view
    expect(caretAfterPull('keep', 3, { n: 5, active: 3, count: 3 })).toBe(3);
    // the caret in the left column at 1, pulled from 2 to 3: 1 leaves the aperture -- the caret is in the middle
    expect(caretAfterPull('keep', 1, { n: 5, active: 3, count: 3 })).toBe(3);
    // one column: the caret's document always leaves
    expect(caretAfterPull('keep', 2, { n: 5, active: 3, count: 1 })).toBe(3);
    // a caret in a docked editor stays there
    expect(caretAfterPull('keep', -1, { n: 5, active: 3, count: 3 })).toBe(-1);
  });

  it('a view leads the band with its documents, the middle of them active', () => {
    expect(ledBand({ band, active: 4 }, ['d', 'b'])).toEqual({ band: ['d', 'b', 'a', 'c', 'e'], active: 0 });
    expect(ledBand({ band, active: 4 }, ['d', 'b', 'e'])).toEqual({ band: ['d', 'b', 'e', 'a', 'c'], active: 1 });
    expect(ledBand({ band, active: 4 }, ['zz'])).toEqual({ band, active: 4 });
  });
});
