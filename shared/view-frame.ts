/**
 * One frame for Notes and every plugin view that asks for it (req-740, ADR-0089;
 * `ViewPresetLayout.frame`): the same panels in the same two strips, at the same
 * widths -- only `open` differs, so no panel changes its place or its width when
 * the owner switches between them.
 *
 * The owner chose the widths at his window of 1360 x 860, not full screen: with
 * the 44 px rail and the 1 px line at each dock's inner edge the document area is
 * 634 in every view.
 *
 * A panel the frame does not name stands after the frame's panels of its dock,
 * in the registry's order (`PluginWidgetContrib.order`) (D-171). That is one
 * rule for a fresh layout, a reset, a view switched to and the migration, so
 * such a panel is at the same place in every view.
 */
export const VIEW_FRAME = {
  /** The left strip, in its order: Calendar, Files, Source control. */
  left: ['calendar', 'files', 'git'],
  /** The right strip, in its order: Find, Outline, Backlinks, the Assistant (req-832: the Comments panel is gone). */
  right: ['find', 'outline', 'backlinks', 'assistant'],
  leftW: 320,
  rightW: 360,
} as const;
