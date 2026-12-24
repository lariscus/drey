import { Type } from '@angular/core';
import type { IconName } from '../icons/icon';
import type { WidgetCapability } from '../widgets';
import type { DockSide } from './dock.service';
import { CalendarPanel } from './panels/calendar-panel';
import { FilesPanel } from './panels/files-panel';

/** A widget id. Was the closed `PanelId` union; now the registry is the source of truth. */
export type WidgetId = string;

/**
 * What a header status callback may read. Carried as a parameter (not a
 * service injection) so the registry does not need `DockService` — which
 * needs the registry.
 */
export interface WidgetStatusContext {
  /** True while the panel is closed -- only its strip icon shows. */
  readonly collapsed: boolean;
}

/**
 * One dockable widget. The runtime registry
 * (`WidgetRegistryService`) is the single source of truth the dock, the
 * `PanelFrame` header and the View menu all read from, so adding another
 * widget is one registration -- core widgets come from `CORE_WIDGETS`
 * below, plugin widgets from `api.ui.registerWidget` (ADR-0034, extended by
 * ADR-0044).
 */
export interface WidgetDescriptor {
  /** Stored in `DockState` and (milestone 18) `AppConfig.widgets`. */
  id: WidgetId;
  /** Header label (sentence case). */
  title: string;
  /**
   * Its glyph in the dock's icon strip. Unset only for a plugin widget that
   * names none -- the strip then shows the title's first letter.
   */
  icon?: IconName;
  /**
   * Body component, rendered via `*ngComponentOutlet`. Unset for a
   * plugin-registered widget — `Dock` renders `PluginWidgetHost` for those.
   */
  component?: Type<unknown>;
  /** Where it lives on a fresh layout / after `View → Reset layout`. */
  defaultDock: DockSide;
  /** Open (`true`) or closed to its strip icon (`false`) by default. */
  defaultOpen: boolean;
  /**
   * Its place in the default dock on a fresh layout / after Reset layout
   * (SDK 1.60): lower first; absent = after the ordered ones, in
   * registration order.
   */
  order?: number;
  /** `flex-grow` weight when expanded (ignored for a content-height widget). */
  defaultFlex: number;
  /** Sizes to its content instead of a flex share; draws no splitter (was `CONTENT_HEIGHT_PANELS`). */
  contentHeight?: boolean;
  /** Body fills the frame instead of scrolling (was `PanelFrame.flush`). */
  flush?: boolean;
  /**
   * The panel's header content (its `appPanelHeaderActions` template) takes
   * the whole header row and the title + status are not shown -- the
   * calendar's month/year dropdown IS its heading.
   */
  headerReplacesTitle?: boolean;
  /** Can be disabled in Settings. */
  removable: boolean;
  /** Read surfaces it declares (descriptive; see `WidgetCapability`). */
  capabilities: readonly WidgetCapability[];
  /** Header status value (right-aligned, dimmed); recomputed on change detection. */
  status?(context: WidgetStatusContext): string | null;
  /** `true` while the panel needs a look (SDK 1.67): the strip icon of a closed panel carries the orange LED. */
  attention?(): boolean;
  /**
   * Builds the panel's own control row into the shared header (plugin
   * widgets only — core panels use the `[appPanelHeaderActions]` template).
   */
  headerActionsMount?(el: HTMLElement): () => void;
  /** A plugin widget that draws its own title into the header's title slot (SDK 1.54). */
  headerTitleMount?(el: HTMLElement): () => void;
  /** The header names the open workspace after the title, with its switcher (SDK 1.226). */
  workspaceSwitcher?: boolean;
  /** Earlier widget ids a stored layout may still name (SDK 1.54). */
  aliases?: readonly string[];
  /** The panel can stand on the band as a tab (SDK 1.151, req-853): its header menu offers *Open as a tab*. */
  tabView?: boolean;
  /** The tab's name while it stands as a tab (SDK 1.151); null names it by `title`. */
  tabTitle?(): string | null;
}

/**
 * The built-in core widgets, in per-dock default order (ADR-0044: the
 * features that are becoming plugins will leave this list as they
 * convert, registering through the same runtime registry instead).
 * Status callbacks are attached by `WidgetRegistryService`, which owns
 * the feature services they read.
 */
export const CORE_WIDGETS: readonly WidgetDescriptor[] = [
  {
    id: 'calendar',
    title: 'Calendar',
    icon: 'calendar',
    component: CalendarPanel,
    defaultDock: 'left',
    defaultOpen: true,
    order: 10,
    defaultFlex: 250,
    contentHeight: true,
    headerReplacesTitle: true,
    removable: true,
    capabilities: ['active-document'],
  },
  {
    id: 'files',
    title: 'Files',
    icon: 'folder',
    component: FilesPanel,
    defaultDock: 'left',
    defaultOpen: true,
    order: 20,
    defaultFlex: 340,
    removable: true,
    capabilities: ['file-tree', 'active-document'],
  },
  // `tasks` and `search` were core widgets until the ADR-0044 conversions;
  // the Tasks and Tags plugins register them at bootstrap through the same
  // runtime registry, keeping the ids (and so every persisted layout). The
  // `assistant` widget (right dock, flush) joined them in stage 7.
  // The `entry` widget ("Add entry", bottom dock) was removed in milestone
  // 43: capture is the `/` menu's Entry block now. A persisted
  // layout still naming the id is dropped by `DockService` on load.
];
