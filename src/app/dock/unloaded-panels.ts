import type { DockLayout, DockSide } from './dock.service';
import { migrateWidgetAliases, type WidgetAliasTable } from './widget-aliases';
import type { WidgetId } from './widget-registry';

type Stored = Partial<DockLayout>;

const SIDES: readonly DockSide[] = ['left', 'right', 'bottom'];

const listOf = (layout: Stored, side: DockSide): readonly WidgetId[] => {
  const list: unknown = layout.dock?.[side];
  return Array.isArray(list) ? list : [];
};

/**
 * The panels the active view's layout names and no plugin offers now: one is switched off, failed to load or has not
 * registered yet. The docks do not draw them; their place, weight and state are kept here and written with the layout,
 * so a panel is back where it was when its plugin is.
 */
export class UnloadedPanels {
  private layout: Stored = {};
  private ids: ReadonlySet<WidgetId> = new Set();

  /** The view shows `layout` from now on; null = one that names no panel but those `known`. */
  take(layout: Stored | null, known: Iterable<WidgetId>): void {
    this.layout = layout ?? {};
    const offered = new Set(known);
    const named = [...SIDES.flatMap((side) => listOf(this.layout, side)), ...Object.keys(this.layout.flexes ?? {}), ...Object.keys(this.layout.open ?? {})];
    this.ids = new Set(named.filter((id) => typeof id === 'string' && !offered.has(id)));
  }

  /** What the layout says of `id`, a panel that was not there; null for any other. */
  of(id: WidgetId): Stored | null {
    return this.ids.has(id) ? this.layout : null;
  }

  /** The dock the layout names a panel in that was not there. */
  sideOf(id: WidgetId): DockSide | undefined {
    return this.ids.has(id) ? SIDES.find((side) => listOf(this.layout, side).includes(id)) : undefined;
  }

  /** The panels of `known` have their place in the docks now. */
  placed(known: Iterable<WidgetId>): void {
    const offered = new Set(known);
    this.ids = new Set([...this.ids].filter((id) => !offered.has(id)));
  }

  /** A panel that replaced others stands for their ids. True when one was renamed. */
  rename(aliases: WidgetAliasTable): boolean {
    const next = migrateWidgetAliases(this.layout as DockLayout, aliases);
    if (next === this.layout) {
      return false;
    }
    this.layout = next;
    this.ids = new Set([...this.ids].map((id) => aliases.get(id) ?? id));
    return true;
  }

  /** `layout` with the panels that are not there: each before the panel it stood before. */
  addTo(layout: DockLayout): DockLayout {
    if (this.ids.size === 0) {
      return layout;
    }
    const dock = { left: [...layout.dock.left], right: [...layout.dock.right], bottom: [...layout.dock.bottom] };
    for (const side of SIDES) {
      const order = listOf(this.layout, side);
      for (const id of order.filter((x) => this.ids.has(x) && !SIDES.some((d) => dock[d].includes(x)))) {
        insertInOrder(dock[side], id, order);
      }
    }
    return { ...layout, dock, flexes: this.kept('flexes', layout), open: this.kept('open', layout), collapsed: this.kept('collapsed', layout), tucked: this.kept('tucked', layout) };
  }

  /** One of the records of `layout`, with the entries of the panels that are not there. */
  private kept<K extends 'flexes' | 'open' | 'collapsed' | 'tucked'>(name: K, layout: DockLayout): DockLayout[K] {
    const mine = Object.entries(this.layout[name] ?? {}).filter(([id]) => this.ids.has(id));
    return { ...Object.fromEntries(mine), ...layout[name] } as DockLayout[K];
  }
}

/** Puts `id` before the first panel of `list` that stands after it in `order`, else at the end. */
export function insertInOrder(list: WidgetId[], id: WidgetId, order: readonly WidgetId[]): void {
  const later = new Set(order.slice(order.indexOf(id) + 1));
  const at = list.findIndex((x) => later.has(x));
  list.splice(at === -1 ? list.length : at, 0, id);
}
