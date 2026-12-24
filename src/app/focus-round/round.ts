/**
 * Where `F6` goes (the pure half): the open areas of the window in the order of the round -- the left dock top to
 * bottom, the columns in view left to right, the bottom dock left to right, the right dock top to bottom. A closed
 * panel, one folded to its header and everything in a folded dock are no areas. A whole-space view is the only one.
 */

export interface RoundPanel {
  readonly id: string;
  readonly closed: boolean;
  /** Folded to its header. */
  readonly folded: boolean;
}

export interface RoundDock {
  /** The dock as a whole is away. */
  readonly folded: boolean;
  /** The editor docked in this dock, above its panels. */
  readonly band: string | null;
  readonly panels: readonly RoundPanel[];
}

export interface RoundFacts {
  readonly wholeSpace: boolean;
  /** The panes of the columns in view, left to right. */
  readonly columns: readonly string[];
  readonly left: RoundDock;
  readonly bottom: RoundDock;
  readonly right: RoundDock;
}

export type Area =
  | { readonly kind: 'panel'; readonly id: string }
  | { readonly kind: 'pane'; readonly id: string }
  | { readonly kind: 'space' };

const paneArea = (id: string): Area => ({ kind: 'pane', id });

function dockAreas(dock: RoundDock): Area[] {
  if (dock.folded) {
    return [];
  }
  const panels = dock.panels.filter((panel) => !panel.closed && !panel.folded);
  return [...(dock.band === null ? [] : [paneArea(dock.band)]), ...panels.map((panel): Area => ({ kind: 'panel', id: panel.id }))];
}

export function roundOf(facts: RoundFacts): Area[] {
  if (facts.wholeSpace) {
    return [{ kind: 'space' }];
  }
  return [...dockAreas(facts.left), ...facts.columns.map(paneArea), ...dockAreas(facts.bottom), ...dockAreas(facts.right)];
}

/**
 * The index of the area after (`1`) or before (`-1`) the one at `current`, round and round. From outside every area
 * (`-1`) the step enters at the first, going back at the last. `-1` for an empty round.
 */
export function stepFrom(length: number, current: number, direction: 1 | -1): number {
  if (length === 0) {
    return -1;
  }
  if (current < 0) {
    return direction === 1 ? 0 : length - 1;
  }
  return (current + direction + length) % length;
}
