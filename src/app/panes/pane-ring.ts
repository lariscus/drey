import { leafIds, PaneNode } from './pane-tree';

/**
 * The band as a node tree, and a saved split tree read as the band (req-763). Pure, beside `pane-tree.ts`, for the same reason: tested without Angular.
 *
 * The document area holds no split tree any more: its root is a row of leaves, one pane and one document to
 * each, in the band's order. A tree written by an older session is read once: the panes left to right and top
 * to bottom, each pane's active tab first in its own pane and its other tabs after it, each in a new pane.
 * Nothing closes; who stood above whom and the splitters' weights are not kept.
 */

/** A pane as the band needs it: its tabs and the active one. */
export interface RingPane {
  readonly id: string;
  readonly tabs: readonly string[];
  readonly active: string | null;
}

/** The id of the row the band is drawn as. */
export const BAND_ROW_ID = 'band';

/** The band drawn as a node: its one pane, or a row of its panes. */
export function bandRoot(band: readonly string[]): PaneNode {
  const leaves = band.map((paneId): PaneNode => ({ kind: 'leaf', paneId }));
  return leaves.length === 1
    ? leaves[0]
    : { kind: 'split', id: BAND_ROW_ID, direction: 'row', children: leaves, sizes: leaves.map(() => 1) };
}

/** What {@link readBand} made: the band's pane ids, and every pane it changed or added. */
export interface ReadBand {
  readonly band: readonly string[];
  readonly panes: Readonly<Record<string, RingPane>>;
}

/**
 * Any tree read as the band: its leaves in document order (left to right, top to bottom), a pane with
 * several tabs keeping its active tab and giving each other one a pane of its own (`mint` names it) right
 * after it, in tab order. A pane with no tab is left out; an unknown pane too.
 */
export function readBand(root: PaneNode, panes: Readonly<Record<string, RingPane>>, mint: () => string): ReadBand {
  const band: string[] = [];
  const out: Record<string, RingPane> = {};
  for (const id of leafIds(root)) {
    const pane = panes[id];
    if (pane === undefined || pane.tabs.length === 0 || out[id] !== undefined) {
      continue;
    }
    const first = pane.active !== null && pane.tabs.includes(pane.active) ? pane.active : pane.tabs[0];
    out[id] = { id, tabs: [first], active: first };
    band.push(id);
    for (const tab of pane.tabs.filter((t) => t !== first)) {
      const fresh = mint();
      out[fresh] = { id: fresh, tabs: [tab], active: tab };
      band.push(fresh);
    }
  }
  return { band, panes: out };
}
