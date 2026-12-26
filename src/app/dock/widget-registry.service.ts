import { refuseTaken } from '../../../shared/taken-id';
import { warnInLog } from '../services/log.service';
import { Injectable, Signal, computed, inject, signal } from '@angular/core';
import { CalendarService } from '../calendar';
import { isIconName } from '../icons/icon';
import type { PluginWidgetContrib, Unsubscribe } from '../../../shared/plugin-api/renderer';
import { CORE_WIDGETS, type WidgetDescriptor, type WidgetId, type WidgetStatusContext } from './widget-registry';

/** One entry a panel adds to its header's right-click menu; `separated` draws a line above it. */
export interface PanelHeaderMenuEntry {
  readonly label: string;
  readonly separated?: boolean;
  readonly run: () => void;
}

/** What a panel does with a drag over its header (req-772): the Files panel takes a moved entry for its main folder. */
export interface PanelHeaderDrop {
  /** True while the header shows the drop highlight. */
  readonly hover: () => boolean;
  readonly over: (event: DragEvent) => void;
  readonly leave: (event: DragEvent) => void;
  readonly drop: (event: DragEvent) => void;
}

/**
 * The runtime widget registry (ADR-0034 made data-driven, ADR-0044 makes it
 * runtime): `CORE_WIDGETS` registered here at construction -- with the
 * header-status callbacks attached, which read the feature services -- plus
 * whatever plugins contribute through `api.ui.registerWidget`.
 *
 * Everything is derived signals, so a registration that happens before the
 * first consumer reads it (the app initializer runs before any dock
 * component) is simply part of the list.
 */
@Injectable({ providedIn: 'root' })
export class WidgetRegistryService {
  private readonly pluginWidgets = signal<readonly WidgetDescriptor[]>([]);
  private readonly contribs = new Map<WidgetId, PluginWidgetContrib>();

  /**
   * Bumped whenever an event plugins react to lands (document changes,
   * vault pushes). A plugin's `status()` reads plain plugin state -- no
   * signal the shell could track -- so the dock reads this tick instead:
   * every bump re-renders the headers, re-evaluating every status callback
   * (core statuses re-read their services the same way).
   */
  private readonly statusTick = signal(0);
  readonly statusVersion = this.statusTick.asReadonly();
  bumpStatusTick(): void {
    this.statusTick.update((v) => v + 1);
  }

  /**
   * All registerable widgets in default order (SDK 1.60 `order`, lower
   * first): the ordered ones by their number, then the rest -- core first,
   * then plugin contributions in registration order. The per-dock default
   * order of a fresh layout is this list filtered by `defaultDock`.
   */
  readonly widgets: Signal<readonly WidgetDescriptor[]> = computed(() =>
    byDefaultOrder([...this.coreWidgets, ...this.pluginWidgets()]),
  );
  readonly widgetMap: Signal<ReadonlyMap<WidgetId, WidgetDescriptor>> = computed(
    () => new Map(this.widgets().map((w) => [w.id, w])),
  );
  readonly allWidgetIds: Signal<readonly WidgetId[]> = computed(() =>
    this.widgets().map((w) => w.id),
  );

  private readonly coreWidgets: readonly WidgetDescriptor[];

  constructor() {
    // The header-status readers. This is the one place (post-conversion: a
    // shrinking place) that knows which feature service backs which core
    // widget; a converted plugin brings its own `status()` callback.
    const calendar = inject(CalendarService);

    const statusCallbacks: Record<WidgetId, (context: WidgetStatusContext) => string | null> = {
      calendar: ({ collapsed }) =>
        // The open calendar shows the month in its own header row, so only
        // surface it (in the strip icon's tooltip) while closed.
        collapsed
          ? `${String(calendar.viewMonth() + 1).padStart(2, '0')}/${calendar.viewYear()}`
          : null,
    };

    this.coreWidgets = CORE_WIDGETS.map((w) => {
      const status = statusCallbacks[w.id];
      return status === undefined ? w : { ...w, status };
    });
  }

  descriptor(id: WidgetId): WidgetDescriptor | undefined {
    return this.widgetMap().get(id);
  }

  /**
   * A panel's title for now, in place of its descriptor's (req-494: Files
   * names the active workspace); null gives the descriptor's title back.
   */
  private readonly titles = signal<ReadonlyMap<string, string>>(new Map());
  setTitle(id: WidgetId, title: string | null): void {
    this.titles.update((map) => {
      const next = new Map(map);
      if (title === null) {
        next.delete(id);
      } else {
        next.set(id, title);
      }
      return next;
    });
  }
  titleOf(id: WidgetId): string {
    return this.titles().get(id) ?? this.descriptor(id)?.title ?? id;
  }

  /**
   * Entries a panel puts at the top of its header's right-click menu, above
   * Move and Close (req-605: Files gives its head the main folder's menu);
   * null takes them away again.
   */
  private readonly headerMenus = signal<ReadonlyMap<string, readonly PanelHeaderMenuEntry[]>>(new Map());
  setHeaderMenu(id: WidgetId, entries: readonly PanelHeaderMenuEntry[] | null): void {
    this.headerMenus.update((map) => {
      const next = new Map(map);
      if (entries === null || entries.length === 0) {
        next.delete(id);
      } else {
        next.set(id, entries);
      }
      return next;
    });
  }
  headerMenuOf(id: WidgetId): readonly PanelHeaderMenuEntry[] {
    return this.headerMenus().get(id) ?? [];
  }

  /** A panel's drop handling on its header (req-772); null takes it away again. */
  private readonly headerDrops = signal<ReadonlyMap<string, PanelHeaderDrop>>(new Map());
  setHeaderDrop(id: WidgetId, drop: PanelHeaderDrop | null): void {
    this.headerDrops.update((map) => {
      const next = new Map(map);
      if (drop === null) {
        next.delete(id);
      } else {
        next.set(id, drop);
      }
      return next;
    });
  }
  headerDropOf(id: WidgetId): PanelHeaderDrop | null {
    return this.headerDrops().get(id) ?? null;
  }

  /** Earlier widget id -> the plugin panel that replaced it (SDK 1.54 `aliases`). */
  aliasTable(): ReadonlyMap<string, string> {
    const table = new Map<string, string>();
    for (const w of this.pluginWidgets()) {
      for (const alias of w.aliases ?? []) {
        if (!this.widgetMap().has(alias)) {
          table.set(alias, w.id);
        }
      }
    }
    return table;
  }

  /** The plugin contribution behind a plugin-registered widget id, if any. */
  contribFor(id: WidgetId): PluginWidgetContrib | undefined {
    return this.contribs.get(id);
  }

  isPlugin(id: WidgetId): boolean {
    return this.contribs.has(id);
  }

  /**
   * Registers a plugin widget. A taken id is refused, a core widget's too (a
   * plugin may not impersonate the shell) -- and a plugin
   * replacing a converted feature reuses that feature's id only after the
   * conversion removed it from `CORE_WIDGETS`.
   */
  registerPluginWidget(contrib: PluginWidgetContrib): Unsubscribe {
    if (this.widgetMap().has(contrib.id)) {
      return refuseTaken(warnInLog, 'panel', contrib.id); // i18n-ignore: a log line's noun
    }
    if (contrib.icon !== undefined && !isIconName(contrib.icon)) {
      warnInLog(`panel "${contrib.id}": no icon "${contrib.icon}" in the app's set, its first letter is shown`); // i18n-ignore: a log line
    }
    this.contribs.set(contrib.id, contrib);
    const { status } = contrib;
    this.pluginWidgets.update((list) => [
      ...list,
      {
        id: contrib.id,
        title: contrib.title,
        ...(contrib.icon !== undefined && isIconName(contrib.icon) ? { icon: contrib.icon } : {}),
        // `component` stays unset for plugin widgets: `Dock` renders
        // `PluginWidgetHost` for them (keeps this service free of
        // component imports).
        defaultDock: contrib.defaultDock,
        defaultOpen: contrib.defaultOpen,
        defaultFlex: contrib.defaultFlex,
        ...(typeof contrib.order === 'number' && Number.isFinite(contrib.order) ? { order: contrib.order } : {}),
        ...(contrib.flush !== undefined ? { flush: contrib.flush } : {}),
        removable: true,
        capabilities: [],
        ...(status !== undefined
          ? { status: (context: WidgetStatusContext) => status(context) }
          : {}),
        ...(contrib.attention !== undefined ? { attention: () => contrib.attention!() } : {}),
        ...(contrib.headerActions !== undefined
          ? { headerActionsMount: (el: HTMLElement) => contrib.headerActions!(el) }
          : {}),
        ...(contrib.headerTitle !== undefined
          ? { headerTitleMount: (el: HTMLElement) => contrib.headerTitle!(el) }
          : {}),
        ...(contrib.workspaceSwitcher === true ? { workspaceSwitcher: true } : {}),
        ...(contrib.aliases !== undefined ? { aliases: contrib.aliases } : {}),
        ...(contrib.tabView === true ? { tabView: true } : {}),
        ...(contrib.tabTitle !== undefined ? { tabTitle: () => contrib.tabTitle!() } : {}),
      },
    ]);
    return () => {
      this.contribs.delete(contrib.id);
      this.pluginWidgets.update((list) => list.filter((w) => w.id !== contrib.id));
      for (const listener of [...this.unregisterListeners]) {
        listener(contrib.id);
      }
    };
  }

  private readonly unregisterListeners = new Set<(id: WidgetId) => void>();

  /** Told the id of every plugin widget that goes (req-853: a kept panel body is disposed then). */
  onUnregister(listener: (id: WidgetId) => void): () => void {
    this.unregisterListeners.add(listener);
    return () => this.unregisterListeners.delete(listener);
  }
}

/** Stable sort by `order`; a widget without one goes after every ordered widget. */
export function byDefaultOrder(widgets: readonly WidgetDescriptor[]): WidgetDescriptor[] {
  const rank = (w: WidgetDescriptor): number => w.order ?? Number.POSITIVE_INFINITY;
  return widgets
    .map((w, at) => ({ w, at }))
    .sort((a, b) => rank(a.w) - rank(b.w) || a.at - b.at)
    .map(({ w }) => w);
}
