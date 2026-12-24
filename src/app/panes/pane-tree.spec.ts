import { describe, expect, it } from 'vitest';
import { leafIds, moveWithinArray, PaneNode } from './pane-tree';

describe('pane-tree', () => {
  it('leafIds reads left to right, top to bottom', () => {
    const tree: PaneNode = {
      kind: 'split',
      id: 's1',
      direction: 'row',
      children: [
        { kind: 'leaf', paneId: 'a' },
        {
          kind: 'split',
          id: 's2',
          direction: 'column',
          children: [
            { kind: 'leaf', paneId: 'b' },
            { kind: 'leaf', paneId: 'c' },
          ],
          sizes: [1, 1],
        },
      ],
      sizes: [1, 1],
    };
    expect(leafIds(tree)).toEqual(['a', 'b', 'c']);
  });

  it('moveWithinArray moves and clamps', () => {
    expect(moveWithinArray(['a', 'b', 'c'], 'a', 2)).toEqual(['b', 'c', 'a']);
    expect(moveWithinArray(['a', 'b', 'c'], 'c', -4)).toEqual(['c', 'a', 'b']);
    expect(moveWithinArray(['a', 'b'], 'z', 0)).toEqual(['a', 'b']);
  });
});
