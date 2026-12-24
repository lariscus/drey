import type { DockSide, PanelId } from './dock.service';

/** What the splitter rule reads of a dock's panels (`DockService`'s answers). */
export interface DockSplitFacts {
  /** Closed to its icon, or folded to its head. */
  hidden(id: PanelId): boolean;
  /** Sized to its content height (`contentHeight` of its descriptor). */
  contentHeight(id: PanelId): boolean;
  /** The next panel of the same dock that is neither closed nor folded. */
  nextOpenId(id: PanelId): PanelId | null;
  /** The panel's stored flex share. */
  flexOf(id: PanelId): number;
}

/**
 * A content-high panel has no height to give or take -- in a side dock's stack. The bottom dock lays its panels
 * side by side (req-744), where content height says nothing about width: there every shown panel takes a width
 * share and has a splitter against its next one (D-296).
 */
function sizedByContent(side: DockSide, id: PanelId, facts: DockSplitFacts): boolean {
  return side !== 'bottom' && facts.contentHeight(id);
}

/** The panel's `flex` in its dock: a share of the free room, or its own size. */
export function panelFlex(side: DockSide, id: PanelId, facts: DockSplitFacts): string {
  return facts.hidden(id) || sizedByContent(side, id, facts) ? '0 0 auto' : `${facts.flexOf(id)} 1 0%`;
}

/** The panel a splitter after `id` resizes against, or null where none is drawn. */
export function splitTargetOf(side: DockSide, id: PanelId, facts: DockSplitFacts): PanelId | null {
  if (facts.hidden(id) || sizedByContent(side, id, facts)) {
    return null;
  }
  const next = facts.nextOpenId(id);
  return next !== null && sizedByContent(side, next, facts) ? null : next;
}
