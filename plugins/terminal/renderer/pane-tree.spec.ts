import { describe, expect, it } from 'vitest';
import { layoutPanes, leaf, neighbourPane, paneIds, removePane, splitPane } from './pane-tree';

describe('terminal pane tree (req-601b)', () => {
  it('splits a pane: it keeps the first half, the new one takes the second', () => {
    const tree = splitPane(leaf('a'), 'a', 'right', 'b');
    expect(paneIds(tree)).toEqual(['a', 'b']);
    expect(layoutPanes(tree).get('b')).toEqual({ x: 0.5, y: 0, w: 0.5, h: 1 });
    const deeper = splitPane(tree, 'b', 'down', 'c');
    expect(paneIds(deeper)).toEqual(['a', 'b', 'c']);
    expect(layoutPanes(deeper).get('c')).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
  });

  it('leaves the tree unchanged for an unknown pane', () => {
    const tree = leaf('a');
    expect(splitPane(tree, 'x', 'right', 'b')).toBe(tree);
  });

  it('removes a pane and lets its sibling take the split, null for the last one', () => {
    const tree = splitPane(splitPane(leaf('a'), 'a', 'right', 'b'), 'b', 'down', 'c');
    expect(paneIds(removePane(tree, 'b')!)).toEqual(['a', 'c']);
    expect(removePane(leaf('a'), 'a')).toBeNull();
  });

  it('moves focus to the neighbour with the longest shared edge, null at the edge', () => {
    const tree = splitPane(splitPane(leaf('a'), 'a', 'right', 'b'), 'b', 'down', 'c');
    expect(neighbourPane(tree, 'a', 'right')).toBe('b');
    expect(neighbourPane(tree, 'b', 'down')).toBe('c');
    expect(neighbourPane(tree, 'c', 'up')).toBe('b');
    expect(neighbourPane(tree, 'c', 'left')).toBe('a');
    expect(neighbourPane(tree, 'a', 'left')).toBeNull();
  });
});
