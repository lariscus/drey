/**
 * The rail's pure halves: the order the items show in, and how many
 * of them fit the rail's height before the rest folds into the `⋯` menu.
 */

/** What ordering needs to know of one registered item. */
export interface RailOrderInput {
  /** `<pluginId>:<id>` — what the owner's order and hidden set remember. */
  readonly key: string;
  /** The spec's `order`; absent sorts after every numbered item. */
  readonly order?: number;
  /** Registration sequence, the tie breaker. */
  readonly seq: number;
}

/** What the rail's two groups need to know of one arranged item. */
export interface RailGroupInput {
  readonly spec: { readonly opens: { readonly kind: string } };
}

/** The owner's arrangement, as persisted. */
export interface RailArrangement {
  /** Keys in the owner's order; keys not listed follow, by spec order. */
  readonly order: readonly string[];
  readonly hidden: readonly string[];
}

export const EMPTY_ARRANGEMENT: RailArrangement = { order: [], hidden: [] };

/** A rail button: 32 px, the same in both groups (`rail.css`, `.rb`). */
export const RAIL_BUTTON = 32;

/** The 4 px gap between two actions of the column at the top (`.items`). */
const RAIL_ITEM_GAP = 4;

/** An action button with its gap: the column's unit of room. */
export const RAIL_ITEM_PITCH = RAIL_BUTTON + RAIL_ITEM_GAP;

/** The 2 px gap between two switchers of the tab group at the rail's foot (`.views`). */
const RAIL_SWITCHER_GAP = 2;

/** What the switcher group takes around its buttons: 2 px of padding above and below, and 8 px to the foot. */
export const RAIL_SWITCHER_FRAME = 12;

/**
 * The items in the order they show: the owner's order first, then the rest by
 * their spec `order` and registration. Hidden items are split off.
 */
export function arrangeItems<T extends RailOrderInput>(
  items: readonly T[],
  arrangement: RailArrangement,
): { readonly visible: T[]; readonly hidden: T[] } {
  const rank = new Map(arrangement.order.map((key, i) => [key, i] as const));
  const sorted = [...items].sort((a, b) => {
    const ra = rank.get(a.key);
    const rb = rank.get(b.key);
    if (ra !== undefined || rb !== undefined) {
      return (ra ?? Number.MAX_SAFE_INTEGER) - (rb ?? Number.MAX_SAFE_INTEGER) || specCompare(a, b);
    }
    return specCompare(a, b);
  });
  const hiddenSet = new Set(arrangement.hidden);
  return {
    visible: sorted.filter((item) => !hiddenSet.has(item.key)),
    hidden: sorted.filter((item) => hiddenSet.has(item.key)),
  };
}

function specCompare(a: RailOrderInput, b: RailOrderInput): number {
  return (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) || a.seq - b.seq;
}

/** A switcher shows a view (req-741); everything else is an action. */
export function isSwitcher(item: RailGroupInput): boolean {
  return item.spec.opens.kind === 'view';
}

/** The rail's two groups, each in the arrangement's order (req-741). */
export interface RailGroups<T> {
  /** Above: the items that run a command or open a tab. */
  readonly actions: { readonly visible: T[]; readonly hidden: T[] };
  /** Below, above the foot: the items that open a view. */
  readonly switchers: { readonly visible: T[]; readonly hidden: T[] };
}

/** Splits an arrangement into the actions and the switchers; an item never changes its group by the owner's order. */
export function splitGroups<T extends RailGroupInput>(arranged: { readonly visible: readonly T[]; readonly hidden: readonly T[] }): RailGroups<T> {
  const by = (list: readonly T[], switcher: boolean): T[] => list.filter((item) => isSwitcher(item) === switcher);
  return {
    actions: { visible: by(arranged.visible, false), hidden: by(arranged.hidden, false) },
    switchers: { visible: by(arranged.visible, true), hidden: by(arranged.hidden, true) },
  };
}

/** What fits the rail's height. */
export interface RailFit {
  /** The actions with a button: the first ones in their order. */
  readonly actions: number;
  /** The switchers with a button: the first ones in their order. */
  readonly switchers: number;
  /** The `⋯` button shows: an item is folded, or the owner hid one. */
  readonly overflow: boolean;
}

/** The height `count` buttons of the column at the top take, their gaps included. */
export function columnHeight(count: number): number {
  return count === 0 ? 0 : count * RAIL_ITEM_PITCH - RAIL_ITEM_GAP;
}

/** The height the switcher group takes, its margin to the foot included; nothing for no switcher. */
export function switcherBlockHeight(count: number): number {
  return count === 0 ? 0 : RAIL_SWITCHER_FRAME + count * RAIL_BUTTON + (count - 1) * RAIL_SWITCHER_GAP;
}

/**
 * How many buttons of the column fit `available` px: `k` buttons take
 * `k × 32` and `k − 1` gaps, 36k − 4. Never negative.
 */
function slotsOf(available: number): number {
  return Math.max(0, Math.floor((available + RAIL_ITEM_GAP) / RAIL_ITEM_PITCH));
}

/**
 * How many of `count` items get a button in `available` px of height.
 * All of them when they fit; otherwise one slot goes to the `⋯` button and the
 * last items fold into its menu.
 */
function fitColumn(count: number, available: number, needMore: boolean): { readonly shown: number; readonly overflow: boolean } {
  const slots = slotsOf(available);
  if (count <= slots && !needMore) {
    return { shown: count, overflow: false };
  }
  const shown = Math.max(0, Math.min(count, slots - 1));
  return { shown, overflow: true };
}

/**
 * What the rail draws in `available` px, from its top to the foot (req-741).
 * The switchers sit at the foot and keep their buttons while the group fits.
 * The actions take the room above and fold first, the last before the first:
 * a plugin view stays reachable while an action waits in `⋯`. When the switchers
 * alone do not fit, their last ones fold too. `⋯` is the only door to what is
 * folded, so it gets its slot before a switcher keeps its button.
 */
export function fitRail(actions: number, switchers: number, available: number, hidden: number): RailFit {
  let shownSwitchers = switchers;
  while (shownSwitchers > 0 && switcherBlockHeight(shownSwitchers) > available) {
    shownSwitchers -= 1;
  }
  const room = (count: number): number => available - switcherBlockHeight(count);
  const anyFolded = hidden > 0 || shownSwitchers < switchers;
  let fit = fitColumn(actions, room(shownSwitchers), anyFolded);
  while (fit.overflow && fit.shown === 0 && shownSwitchers > 0 && slotsOf(room(shownSwitchers)) < 1) {
    shownSwitchers -= 1;
    fit = fitColumn(actions, room(shownSwitchers), true);
  }
  return { actions: fit.shown, switchers: shownSwitchers, overflow: fit.overflow };
}

/** The arrangement after moving `key` to sit before `beforeKey` (null = to the end). */
export function moveInOrder(visibleKeys: readonly string[], key: string, beforeKey: string | null): string[] {
  const rest = visibleKeys.filter((k) => k !== key);
  const at = beforeKey === null ? rest.length : rest.indexOf(beforeKey);
  rest.splice(at < 0 ? rest.length : at, 0, key);
  return rest;
}

/** A stored arrangement, read defensively. */
export function parseArrangement(raw: unknown): RailArrangement {
  if (typeof raw !== 'object' || raw === null) {
    return EMPTY_ARRANGEMENT;
  }
  const value = raw as { order?: unknown; hidden?: unknown };
  const strings = (list: unknown): string[] => (Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : []);
  return { order: strings(value.order), hidden: strings(value.hidden) };
}
