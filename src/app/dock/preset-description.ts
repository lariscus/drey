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
 * stay in their order. What the preset does with a size or a panel id
 * the table or the registry has no room for is the dock's to do, as it
 * always was for a preset: held at the least, skipped. A preset on the frame
 * (`frame`) has the frame's widths, and the frame's strips where it names none.
 */
export function presetDescription(layout: ViewPresetLayout): ViewLayoutDescription {
  const onFrame = layout.frame === true;
  const { leftW, rightW } = onFrame ? VIEW_FRAME : layout;
  const left = region(layout.left ?? (onFrame ? VIEW_FRAME.left : undefined), leftW, BASE_SIZES.leftW);
  const right = region(layout.right ?? (onFrame ? VIEW_FRAME.right : undefined), rightW, BASE_SIZES.rightW);
  const bottom = region(layout.bottom, layout.bottomH, BASE_SIZES.bottomH);
  return {
    ...(onFrame ? { frame: true } : {}),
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

/** The panels a layout names, in a strip or as open: the view's own, with an icon in its strips. */
export function ownPanels({ left, right, bottom, open }: ViewLayoutDescription): ReadonlySet<string> {
  return new Set([left, right, bottom].flatMap((side) => side?.panels ?? []).concat(open ?? []));
}

/**
 * The strips a panel is placed by in a layout on the frame; undefined for any other, where the registry's rule stands.
 * A panel of the frame that the layout does not name keeps the frame's side, so it is at the same edge in every view.
 */
export function frameLists(description: ViewLayoutDescription): RegionLists | undefined {
  if (description.frame !== true) {
    return undefined;
  }
  const [left, right, bottom] = [description.left, description.right, description.bottom].map((region) => region?.panels ?? []);
  const named = new Set([...left, ...right, ...bottom]);
  const others = (side: readonly string[]): readonly string[] => side.filter((id) => !named.has(id));
  return { left: [...left, ...others(VIEW_FRAME.left)], right: [...right, ...others(VIEW_FRAME.right)], bottom };
}
