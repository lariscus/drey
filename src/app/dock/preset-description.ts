import type { ViewPresetLayout } from '../../../shared/plugin-api/renderer';
import { VIEW_FRAME } from '../../../shared/view-frame';
import type { LayoutRegion, ViewLayoutDescription } from '../views';
import { NOTES_LAYOUT } from './notes-layout';

/**
 * A view's layout read into the one description (req-743): the frame's own default, and a plugin's preset in the
 * shape the SDK froze (SDK 1.39, `ViewPresetLayout`). `DockService` builds
 * every layout from the description (`layOut`, `resetTo`), so a preset
 * handed to its older entry points is read here first.
 */

/**
 * The sizes a preset leaves out -- "absent: the default width" (SDK 1.39,
 * SDK 1.51, SDK 1.82). Those of a fresh install before the frame; every
 * layout is built on them (`DockService.registryDefaults`).
 */
export const BASE_SIZES = { leftW: 256, rightW: 380, bottomH: 280 } as const;

/** A layout's three lists, as `DockService` orders a panel by: a preset's declared on the frame, or a description's. */
export interface RegionLists {
  readonly left?: readonly string[];
  readonly right?: readonly string[];
  readonly bottom?: readonly string[];
}

/**
 * A preset's layout as a description. Each list the preset names, or names
 * a size for, is a region; a size it leaves out is the base's. Its lists
 * stay by reference, so a preset declared on the frame stays declared on
 * the frame (`onTheFrame`). What the preset does with a size or a panel id
 * the table or the registry has no room for is the dock's to do, as it
 * always was for a preset: held at the least, skipped. A preset on the frame
 * (`frame`) has the frame's strips and widths, whatever it names besides.
 */
export function presetDescription(layout: ViewPresetLayout): ViewLayoutDescription {
  const sides = layout.frame === true ? VIEW_FRAME : layout;
  const left = region(sides.left, sides.leftW, BASE_SIZES.leftW);
  const right = region(sides.right, sides.rightW, BASE_SIZES.rightW);
  const bottom = region(layout.bottom, layout.bottomH, BASE_SIZES.bottomH);
  return {
    ...(left !== undefined ? { left } : {}),
    ...(right !== undefined ? { right } : {}),
    ...(bottom !== undefined ? { bottom } : {}),
    ...(layout.open !== undefined ? { open: layout.open } : {}),
    ...(layout.collapsed !== undefined ? { collapsed: layout.collapsed } : {}),
    ...(layout.folded !== undefined ? { folded: layout.folded } : {}),
    ...(layout.openTabs !== undefined ? { documents: [{ tabs: layout.openTabs }] } : {}),
  };
}

function region(panels: readonly string[] | undefined, size: number | undefined, least: number): LayoutRegion | undefined {
  return panels === undefined && size === undefined ? undefined : { size: size ?? least, panels: panels ?? [] };
}

/**
 * The frame's own description: what the Notes view opens with, what *View
 * → Reset layout* returns Notes and a user view to, and what a view whose
 * own description was refused is laid out as.
 */
export const FRAME_LAYOUT: ViewLayoutDescription = presetDescription(NOTES_LAYOUT);

/** True for a description whose two strips are the frame's, by reference: the frame's own, or a preset's declared on the frame (req-456, req-740). */
export function onTheFrame(description: ViewLayoutDescription): boolean {
  return description.left?.panels === VIEW_FRAME.left && description.right?.panels === VIEW_FRAME.right;
}

/** The frame's lists while a panel is placed into a layout declared on the frame; undefined for any other, where the registry's rule stands. */
export function frameLists(description: ViewLayoutDescription): RegionLists | undefined {
  if (!onTheFrame(description)) {
    return undefined;
  }
  return {
    left: description.left?.panels ?? [],
    right: description.right?.panels ?? [],
    bottom: description.bottom?.panels ?? [],
  };
}
