/**
 * The node shape the editor layout is drawn and stored in (`PaneService`). A `PaneNode` is either a `leaf`
 * (one pane, identified by id) or a `split` (a row/column of child nodes with `flex-grow` `sizes`).
 *
 * Since req-763 the document area is a band, not a split tree: its root is a row of leaves (`pane-ring.ts`,
 * `bandRoot`). The `split` form stays because a session file written before req-763 holds a tree, which is
 * read once as the band.
 */

export type PaneNode =
  | { readonly kind: 'leaf'; readonly paneId: string }
  | {
      readonly kind: 'split';
      readonly id: string;
      readonly direction: 'row' | 'column';
      readonly children: readonly PaneNode[];
      readonly sizes: readonly number[];
    };

/** Every leaf's pane id, in document order: left to right, top to bottom. */
export function leafIds(node: PaneNode): string[] {
  return node.kind === 'leaf' ? [node.paneId] : node.children.flatMap(leafIds);
}

/** Moves `item` within `list` to `toIndex` (clamped). Same array if already there or `item` is absent. */
export function moveWithinArray<T>(list: readonly T[], item: T, toIndex: number): T[] {
  const from = list.indexOf(item);
  if (from === -1) {
    return list.slice();
  }
  const clamped = Math.max(0, Math.min(list.length - 1, toIndex));
  if (clamped === from) {
    return list.slice();
  }
  const next = list.slice();
  next.splice(from, 1);
  next.splice(clamped, 0, item);
  return next;
}
