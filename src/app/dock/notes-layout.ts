import type { ViewPresetLayout } from '../../../shared/plugin-api/renderer';
import { VIEW_FRAME } from '../../../shared/view-frame';

/**
 * What the Notes view (and so every new user view) opens with, and what *View -> Reset layout* returns
 * it to (req-425, owner's answer to board `default-layouts`; on the frame since req-740): daily work with
 * notes. Left 320 px: Calendar with Files under it, both open; right 360 px: Search with Tasks under it, both open, Outline folded to
 * its header; Source control, Backlinks and the Assistant wait as icons in the strips, the panels nobody names here
 * behind the strips' `⋯`. The two strips and the two widths are the frame's (`shared/view-frame.ts`), which a plugin's view
 * may share, so a panel keeps its place and its width when the owner switches. Only the shipped
 * defaults: a layout a user has saved is never touched. Below, nothing: a panel that
 * takes its place in the bottom dock of a view of the frame finds it folded (D-185). So the layout names no
 * folded dock: one that does is taken at its word.
 */
export const NOTES_LAYOUT: ViewPresetLayout = {
  frame: true,
  left: VIEW_FRAME.left,
  right: VIEW_FRAME.right,
  bottom: [],
  open: ['calendar', 'files', 'find', 'tasks', 'outline'],
  collapsed: ['outline'],
  leftW: VIEW_FRAME.leftW,
  rightW: VIEW_FRAME.rightW,
};

/**
 * Where the Notes layout puts a panel a plugin registers after the dock was built (the plugins
 * activate a moment after the first layout): its side, whether it shows, whether it is folded to its
 * header. Null for a panel the layout does not name — it keeps its own descriptor's defaults.
 */
export function notesPlacement(id: string): { readonly side: 'left' | 'right' | 'bottom'; readonly open: boolean; readonly collapsed: boolean } | null {
  const sides = ['left', 'right', 'bottom'] as const;
  const side = sides.find((candidate) => (NOTES_LAYOUT[candidate] ?? []).includes(id));
  if (side === undefined) {
    return null;
  }
  return { side, open: (NOTES_LAYOUT.open ?? []).includes(id), collapsed: (NOTES_LAYOUT.collapsed ?? []).includes(id) };
}
