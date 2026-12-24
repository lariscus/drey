import type { VaultStatus } from '../../../shared/ipc-api';
import { bandRoot, leafIds, snapshotPaneNums, type PaneLayoutSnapshot } from '../panes';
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
  const layout = { ...now, root: bandRoot(band.map((pane) => pane.id)), panes: { ...Object.fromEntries(docked), ...Object.fromEntries(band.map((pane) => [pane.id, pane])) } };
  if (shown.length > 0) {
    return layout;
  }
  // Nothing else is open: the tab that was in front is it again.
  const front = was.panes[was.active ?? was.focusedId]?.active;
  const { id } = band.find((pane) => pane.active === front) ?? band[0]!;
  return { ...layout, active: id, focusedId: id };
}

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
