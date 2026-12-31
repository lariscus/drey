import type { DockSide } from '../dock';
import type { ViewPresetLayout } from '../../../shared/plugin-api/renderer';

/**
 * One description of a view's layout (req-743, ADR-0089): the regions of the
 * frame with their sizes and their panels, what the document area shows
 * first, and the top strip.
 *
 * Every source of a view's layout is read into this shape before the
 * resolver (`layout-resolver.ts`) lays the view out: the frame's own
 * default, a plugin's preset, and -- from the later rows -- a plugin's view
 * or a model's proposal, which hand it in as it stands here. Nothing in it
 * is drawn by anything but `DockService` and `PaneService`.
 */

/** One region of the frame: a side dock's width or the bottom dock's height, and its strip's panels in order. */
export interface LayoutRegion {
  /** In px: a side dock's width, the bottom dock's height. */
  readonly size: number;
  /** The panels of the region's strip, in order; empty for a region that holds none. */
  readonly panels: readonly string[];
}

/**
 * The docks of a description: its three regions, and which of their panels
 * are open, folded to their header and folded away. This is the half
 * `DockService` compiles (`layOut`, `resetTo`).
 */
export interface DockDescription {
  /** On the frame of Notes (`shared/view-frame.ts`): a preset that says so, never a description handed in. */
  readonly frame?: true;
  readonly left?: LayoutRegion;
  readonly right?: LayoutRegion;
  readonly bottom?: LayoutRegion;
  /** The panels shown open; every other panel of the strips shows only its icon. Absent: each listed panel is open. */
  readonly open?: readonly string[];
  /** Open panels that show only their header at first. */
  readonly collapsed?: readonly string[];
  /** The regions folded away at first. */
  readonly folded?: readonly DockSide[];
}

/**
 * A plugin document the document area shows first, named by its kind and by
 * the key the kind's `restore` takes -- the form a preset's `openTabs` has
 * (SDK 1.50).
 */
export interface DocumentTab {
  readonly kind: string;
  readonly path: string;
}

/** A vault file the document area shows first, opened the way a click in Files opens it (req-745). */
export interface FileTab {
  readonly file: string;
}

/** A diff: reserved -- no diff document exists yet, so the form is understood and opens nothing (req-745). */
export interface DiffTab {
  readonly diff: { readonly repo: string; readonly ref: string };
}

/** A tab the document area shows first: one of the three forms (`layout-tab.ts` reads them). */
export type LayoutTab = DocumentTab | FileTab | DiffTab;

/**
 * One column of the document area. The columns of a description lie beside
 * one another on the band. `width`, a share in twelfths, is still understood
 * and checked, but has no effect: all columns are equally wide.
 */
export interface LayoutColumn {
  /** At least one. */
  readonly tabs: readonly LayoutTab[];
  readonly width?: number;
}

/** The whole description: the docks, the document area's columns and the top strip. */
export interface ViewLayoutDescription extends DockDescription {
  /** The columns the document area shows first. Absent: the view's tree stays as it is and nothing opens. */
  readonly documents?: readonly LayoutColumn[];
  /**
   * The strip of 40 px above the document area. A description
   * may declare it; no build draws one yet -- the resolver only remembers
   * which views did.
   */
  readonly top?: boolean;
}

/**
 * Opens a plugin document by its kind and its key, the way a restored session
 * opens it; handed in with a source. It throws when the tab cannot be opened
 * (a kind whose plugin is off): the document area then skips the tab with a
 * log line.
 */
export type TabOpener = (kind: string, path: string) => void;

/**
 * Opens a vault file the way a click in Files opens it (req-745), into the focused pane; resolves true when
 * the file is open as a tab, false when it could not be (not in this workspace, opened in its own program).
 */
export type FileOpener = (file: string) => Promise<boolean>;

/**
 * Where the layout of a view that has none of its own comes from.
 *
 * - `preset` -- a plugin's view with a `preset` (`ui.registerView`), read by that contract: a panel
 *   the registry does not know is skipped, a size is held at the region's least like a resize.
 * - `description` -- a description in the shape above, as a plugin's view or a model hands it in. It is
 *   `unknown` on purpose: the validator decides whether the host understands it, whole or not at all.
 *   `exact` (a plugin's view, SDK 1.124): its strips list exactly the panels it names -- the other panels
 *   do not join a dock of this view, closed or otherwise.
 */
export type LayoutSource =
  | { readonly kind: 'preset'; readonly layout: ViewPresetLayout; readonly opener?: TabOpener }
  | { readonly kind: 'description'; readonly layout: unknown; readonly opener?: TabOpener; readonly files?: FileOpener; readonly exact?: boolean };
