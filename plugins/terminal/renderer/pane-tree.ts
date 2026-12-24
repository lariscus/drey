/**
 * The panes of one terminal tab (req-601b): Windows Terminal's
 * model — a binary tree whose leaves are panes and whose inner nodes split
 * their area right (side by side) or down (stacked). Pure and immutable:
 * every operation returns a new tree.
 */

export type SplitDirection = 'right' | 'down';
export type FocusDirection = 'left' | 'right' | 'up' | 'down';

export interface PaneLeaf {
  readonly kind: 'leaf';
  readonly id: string;
}

export interface PaneSplit {
  readonly kind: 'split';
  readonly direction: SplitDirection;
  /** The first child's share of the area, 0 … 1. */
  readonly ratio: number;
  readonly first: PaneNode;
  readonly second: PaneNode;
}

export type PaneNode = PaneLeaf | PaneSplit;

/** A pane's area in the unit square. */
export interface PaneRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export function leaf(id: string): PaneLeaf {
  return { kind: 'leaf', id };
}

/** The pane ids, first to last (left to right, top to bottom). */
export function paneIds(node: PaneNode): string[] {
  return node.kind === 'leaf' ? [node.id] : [...paneIds(node.first), ...paneIds(node.second)];
}

/** Splits pane `id` in two: it keeps the first half, `newId` takes the second. */
export function splitPane(node: PaneNode, id: string, direction: SplitDirection, newId: string): PaneNode {
  if (node.kind === 'leaf') {
    return node.id === id ? { kind: 'split', direction, ratio: 0.5, first: node, second: leaf(newId) } : node;
  }
  const first = splitPane(node.first, id, direction, newId);
  const second = first === node.first ? splitPane(node.second, id, direction, newId) : node.second;
  return first === node.first && second === node.second ? node : { ...node, first, second };
}

/** Removes pane `id`; its sibling takes the split's place. Null when the last pane went. */
export function removePane(node: PaneNode, id: string): PaneNode | null {
  if (node.kind === 'leaf') {
    return node.id === id ? null : node;
  }
  const first = removePane(node.first, id);
  if (first === null) {
    return node.second;
  }
  const second = removePane(node.second, id);
  if (second === null) {
    return first;
  }
  return first === node.first && second === node.second ? node : { ...node, first, second };
}

/** Each pane's area in the unit square. */
export function layoutPanes(node: PaneNode, rect: PaneRect = { x: 0, y: 0, w: 1, h: 1 }): Map<string, PaneRect> {
  if (node.kind === 'leaf') {
    return new Map([[node.id, rect]]);
  }
  const [a, b] =
    node.direction === 'right'
      ? [
          { ...rect, w: rect.w * node.ratio },
          { ...rect, x: rect.x + rect.w * node.ratio, w: rect.w * (1 - node.ratio) },
        ]
      : [
          { ...rect, h: rect.h * node.ratio },
          { ...rect, y: rect.y + rect.h * node.ratio, h: rect.h * (1 - node.ratio) },
        ];
  return new Map([...layoutPanes(node.first, a), ...layoutPanes(node.second, b)]);
}

const EPSILON = 1e-9;

function overlap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.min(a1, b1) - Math.max(a0, b0);
}

/**
 * The pane `Alt+arrow` moves to from `id`: the one that touches its edge in
 * that direction with the longest shared border. Null at the tab's edge.
 */
export function neighbourPane(node: PaneNode, id: string, direction: FocusDirection): string | null {
  const rects = layoutPanes(node);
  const from = rects.get(id);
  if (from === undefined) {
    return null;
  }
  let best: string | null = null;
  let bestShared = EPSILON;
  for (const [other, r] of rects) {
    if (other === id) {
      continue;
    }
    const touches =
      direction === 'right'
        ? Math.abs(r.x - (from.x + from.w)) < EPSILON
        : direction === 'left'
          ? Math.abs(r.x + r.w - from.x) < EPSILON
          : direction === 'down'
            ? Math.abs(r.y - (from.y + from.h)) < EPSILON
            : Math.abs(r.y + r.h - from.y) < EPSILON;
    if (!touches) {
      continue;
    }
    const shared =
      direction === 'left' || direction === 'right'
        ? overlap(from.y, from.y + from.h, r.y, r.y + r.h)
        : overlap(from.x, from.x + from.w, r.x, r.x + r.w);
    if (shared > bestShared) {
      best = other;
      bestShared = shared;
    }
  }
  return best;
}

