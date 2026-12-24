import type { VaultStatus } from '../../../shared/ipc-api';
import { FIRST_AREA_ID, bandRoot, leafIds, snapshotPaneNums, type AreaSnapshot, type PaneLayoutSnapshot } from '../panes';
import type { SessionTab } from './session-snapshot';

/** Tabs whose folder is missing (moved, its drive not connected): they stay in the stored list, in their places. */

type Folders = readonly Pick<VaultStatus, 'id' | 'exists'>[];

/** The name of the copy that holds the tab's unsaved text. */
export const copyOf = (tab: SessionTab): string | undefined => ('backupId' in tab ? tab.backupId : undefined);

/** Whether a folder of the workspace is missing, or none is known: what a tab needs may lie in it. */
export const isFolderMissing = (folders: Folders): boolean => folders.length === 0 || folders.some((folder) => !folder.exists);

/**
 * Whether the tab can be opened now (`here`), waits for its folder, or has none any more (`gone`: taken out of the
 * workspace). While a folder is missing nothing is `gone`: the list of the workspace's folders may lie in it.
 */
export function standingOf(tab: SessionTab, folders: Folders): 'here' | 'waits' | 'gone' {
  if (tab.vaultId === null) {
    return 'here';
  }
  const own = folders.find((folder) => folder.id === tab.vaultId);
  if (own !== undefined) {
    return own.exists ? 'here' : 'waits';
  }
  return copyOf(tab) !== undefined || isFolderMissing(folders) ? 'waits' : 'gone';
}

/** A layout for each view, by the view's id. */
export type Layouts = Readonly<Record<string, PaneLayoutSnapshot>>;

type Pane = PaneLayoutSnapshot['panes'][string];

/** `now` with the `waiting` tabs, each in the views and beside the neighbour it had in `before`. */
export function withWaiting(now: Layouts, before: Layouts, waiting: ReadonlySet<string>): Record<string, PaneLayoutSnapshot> {
  let last = Math.max(0, ...Object.values(now).flatMap(snapshotPaneNums));
  const mint = (): string => `p${++last}`;
  const out: Record<string, PaneLayoutSnapshot> = { ...now };
  for (const [view, was] of Object.entries(before)) {
    const held = new Set(now[view] === undefined ? [] : Object.values(now[view].panes).flatMap((pane) => pane.tabs));
    const missing = new Set(Object.values(was.panes).flatMap((pane) => pane.tabs).filter((key) => waiting.has(key) && !held.has(key)));
    if (missing.size > 0) {
      const { dock: _dock, ...bare } = was;
      out[view] = inDocks(inBand(now[view] ?? { ...bare, panes: {} }, was, missing, mint), was, missing, mint);
    }
  }
  return out;
}

function inBand(now: PaneLayoutSnapshot, was: PaneLayoutSnapshot, missing: ReadonlySet<string>, mint: () => string): PaneLayoutSnapshot {
  const order = leafIds(was.root).flatMap((id) => was.panes[id]?.tabs ?? []);
  const shown = leafIds(now.root).map((id) => now.panes[id]).filter((pane) => pane !== undefined && pane.tabs.length > 0);
  const band: Pane[] = [...shown];
  order.forEach((key, index) => {
    if (missing.has(key)) {
      const left = order.slice(0, index).reverse().map((other) => band.findIndex((pane) => pane.tabs.includes(other))).find((at) => at >= 0);
      band.splice(left === undefined ? 0 : left + 1, 0, { id: mint(), tabs: [key], active: key });
    }
  });
  if (band.length === shown.length) {
    return now;
  }
  const docked = Object.entries(now.panes).filter(([id]) => !leafIds(now.root).includes(id));
  const added = band.filter((pane) => !shown.includes(pane));
  const areas = areasWith(now, was, new Set(shown.map((pane) => pane.id)), added)?.map((area) => ({
    ...area,
    panes: band.map(({ id }) => id).filter((id) => area.panes.includes(id)),
  }));
  const layout = { ...now, ...(areas === undefined ? {} : { areas }), root: bandRoot(band.map((pane) => pane.id)), panes: { ...Object.fromEntries(docked), ...Object.fromEntries(band.map((pane) => [pane.id, pane])) } };
  if (shown.length > 0) {
    return layout;
  }
  // Nothing else is open: the tab that was in front is it again.
  const front = was.panes[was.active ?? was.focusedId]?.active;
  const { id } = band.find((pane) => pane.active === front) ?? band[0]!;
  return { ...layout, active: id, focusedId: id };
}

/** The areas of `now` with each of the `added` panes in the area its tab had in `was`; one that is gone is there again. */
function areasWith(now: PaneLayoutSnapshot, was: PaneLayoutSnapshot, shown: ReadonlySet<string>, added: readonly Pane[]): readonly AreaSnapshot[] | undefined {
  if (now.areas === undefined && was.areas === undefined) {
    return undefined;
  }
  const before = was.areas ?? [onlyArea(was)];
  const standing = (now.areas ?? [onlyArea(now)]).map((area) => ({ ...area, panes: area.panes.filter((id) => shown.has(id)) }));
  return added.reduce<readonly AreaSnapshot[]>((areas, pane) => withPane(areas, before, was, pane), standing.filter((area) => area.panes.length > 0));
}

function onlyArea({ root, columns, beside, shares }: PaneLayoutSnapshot): AreaSnapshot {
  return { id: FIRST_AREA_ID, panes: leafIds(root), width: 1, order: 0, columns, beside, shares };
}

function withPane(areas: readonly AreaSnapshot[], before: readonly AreaSnapshot[], was: PaneLayoutSnapshot, pane: Pane): readonly AreaSnapshot[] {
  const home = before.find(({ panes }) => panes.some((id) => was.panes[id]?.tabs.includes(pane.tabs[0]!))) ?? before[0]!;
  const at = areas.findIndex(({ id }) => id === home.id);
  if (at >= 0) {
    return areas.map((area, i) => (i === at ? { ...area, panes: [...area.panes, pane.id] } : area));
  }
  const leftOf = before.slice(0, before.indexOf(home)).map(({ id }) => id);
  const place = Math.max(-1, ...areas.map(({ id }, i) => (leftOf.includes(id) ? i : -1))) + 1;
  const back = (own: Partial<AreaSnapshot>): AreaSnapshot => ({ ...home, panes: [pane.id], active: pane.id, ...own });
  const mate = areas.find((area) => columnOf(area) === columnOf(home));
  if (mate !== undefined) {
    // Its column still stands: it takes the height it had there.
    const part = home.height ?? 1 / 2;
    const others = areas.map((area) => (columnOf(area) === columnOf(home) ? { ...area, height: (area.height ?? 1) * (1 - part) } : area));
    return [...others.slice(0, place), back({ width: mate.width, height: part }), ...others.slice(place)];
  }
  const part = areas.length === 0 ? 1 : home.width;
  const others = areas.map((area) => ({ ...area, width: area.width * (1 - part) }));
  return [...others.slice(0, place), back({ width: part, height: 1 }), ...others.slice(place)];
}

const columnOf = ({ id, column }: AreaSnapshot): string => column ?? id;

function inDocks(now: PaneLayoutSnapshot, was: PaneLayoutSnapshot, missing: ReadonlySet<string>, mint: () => string): PaneLayoutSnapshot {
  let layout = now;
  for (const side of ['left', 'right', 'bottom'] as const) {
    const place = was.dock?.[side];
    const pane = place === undefined ? undefined : was.panes[place.paneId];
    const tabs = pane?.tabs.filter((key) => missing.has(key)) ?? [];
    if (place === undefined || pane === undefined || tabs.length === 0) {
      continue;
    }
    const id = layout.dock?.[side]?.paneId ?? mint();
    const there = layout.panes[id];
    const active = pane.active !== null && tabs.includes(pane.active) ? pane.active : tabs[0]!;
    const filled: Pane = { id, tabs: [...(there?.tabs ?? []), ...tabs], active: there?.active ?? active };
    layout = { ...layout, panes: { ...layout.panes, [id]: filled }, dock: { ...layout.dock, [side]: layout.dock?.[side] ?? { paneId: id, height: place.height } } };
  }
  return layout;
}
