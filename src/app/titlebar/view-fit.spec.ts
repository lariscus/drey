import { describe, expect, it } from 'vitest';
import { fitViews } from './view-fit';

describe('fitViews', () => {
  const labels = ['Notes', 'Work', 'Review', 'Planning', 'Archive'];

  it('shows every view while they fit', () => {
    expect(fitViews(labels, 0, 2000)).toEqual([0, 1, 2, 3, 4]);
  });

  it('shows fewer segments when room is short, in order', () => {
    const shown = fitViews(labels, 0, 230);
    expect(shown[0]).toBe(0);
    expect(shown.length).toBeLessThan(labels.length);
    expect(shown).toEqual([...shown].sort((a, b) => a - b));
  });

  it('keeps the active view visible even when it is far down the list', () => {
    expect(fitViews(labels, 4, 230)).toContain(4);
  });

  it('shows only the active view when nothing else fits', () => {
    expect(fitViews(labels, 2, 100)).toEqual([2]);
  });
});
