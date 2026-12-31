import { Injectable, inject, signal } from '@angular/core';
import { DockService, FRAME_REVISION, reframeSavedLayouts, type DockLayout } from '../dock';
import { PaneService, readColumnShares, type AreaSnapshot, type PaneLayoutSnapshot } from '../panes';
import { vaultIdOfKey } from '../services/open-doc';
import { WorkspaceService } from '../workspace';

/**
 * The layouts the owner saved (D-6), one per view: the source a view goes
 * back to on *Revert view*, and what *modified* measures the working
 * layout against (req-743). The resolver
 * (`layout-resolver.ts`) reaches them for `ViewService`; nothing else
 * reads the store.
 */

/** What "Save view" keeps of one view: its docks and its pane tree with the tabs. */
export interface SavedLayout {
  readonly dock: DockLayout;
  /** Absent in a layout this workspace took over without its tabs, until the view is first shown here. */
  readonly panes?: PaneLayoutSnapshot;
}

const KEY = 'drey.views.saved';

@Injectable({ providedIn: 'root' })
export class SavedLayouts {
  private readonly workspaces = inject(WorkspaceService);
  /** `drey.views.saved:<workspace>`, or `drey.views.saved` for plain vaults. */
  private readonly key = this.workspaces.layoutKey(KEY, (raw) => withoutForeignTabs(raw, this.workspaces.ownVaults()));
  private readonly layouts = signal<Readonly<Record<string, SavedLayout>>>(this.read());

  constructor(
    private readonly dock: DockService,
    private readonly panes: PaneService,
  ) {}

  /** The layout saved for `view`; undefined while the view saved none. */
  saved(view: string): SavedLayout | undefined {
    return this.layouts()[view];
  }

  /** The working layout of the active view as it stands: its docks and its pane tree. */
  current(): SavedLayout {
    return { dock: this.dock.layout(), panes: this.panes.snapshot() };
  }

  /** True while the working layout of `view` differs from the one it saved. */
  differs(view: string): boolean {
    const saved = this.layouts()[view];
    if (saved === undefined) {
      return false;
    }
    const { dock, panes } = this.current();
    return fingerprint(saved.panes === undefined ? { dock } : { dock, panes }) !== fingerprint(saved);
  }

  /** "Save view": the working layout of the active view becomes its saved one. */
  save(view: string): void {
    this.keep(view, this.current());
  }

  /**
   * The active view's layout, as it stands, is its saved one when it has none yet (a first start, a view first shown).
   * One taken over without its tabs gets those of this workspace; its docks stay as they were saved.
   */
  adopt(view: string): void {
    const saved = this.layouts()[view];
    if (saved?.panes === undefined) {
      this.keep(view, { ...this.current(), ...saved });
    }
  }

  /** The views that saved a layout. */
  viewIds(): string[] {
    return Object.keys(this.layouts());
  }

  /** Forgets the layout saved for a deleted view. */
  forget(view: string): void {
    this.layouts.update(({ [view]: _gone, ...rest }) => rest);
    this.persist();
  }

  /** "Revert view": the active view back to its saved layout. `keep` is asked for every tab; one it refuses is dropped with its pane. */
  restore(view: string, keep: (path: string) => boolean): void {
    const saved = this.layouts()[view];
    if (saved === undefined) {
      return;
    }
    this.dock.applyLayout(saved.dock);
    if (saved.panes !== undefined) {
      this.panes.restore(saved.panes, keep);
    }
  }

  private keep(view: string, layout: SavedLayout): void {
    this.layouts.update((all) => ({ ...all, [view]: layout }));
    this.persist();
  }

  private persist(): void {
    try {
      localStorage.setItem(this.key(), JSON.stringify({ views: this.layouts(), frame: FRAME_REVISION }));
    } catch {
      // Storage disabled: the saved layouts last for this session.
    }
  }

  private read(): Readonly<Record<string, SavedLayout>> {
    // The dock has just read its store: the saved layouts of the frame's views go onto the frame with the
    // working ones, so a view that read unmodified still does (req-740).
    reframeSavedLayouts(localStorage, this.key());
    try {
      const raw = localStorage.getItem(this.key());
      const views = (raw ? (JSON.parse(raw) as { views?: unknown }).views : null) as Record<string, SavedLayout> | null;
      if (typeof views === 'object' && views !== null) {
        return views;
      }
    } catch {
      // A damaged store: every view adopts its current layout again.
    }
    return {};
  }
}

/**
 * The shared store as a workspace takes it over: every view keeps its docks, and its tabs only where one of them is a
 * file of a vault in `own`. That view was saved in this workspace. The tabs of any other are not this workspace's:
 * measured against them the view would read changed, and *Revert view* would close what is open here.
 */
function withoutForeignTabs(raw: string, own: ReadonlySet<string>): string {
  const store = JSON.parse(raw) as { views?: Record<string, SavedLayout> };
  const isOwn = ({ panes }: SavedLayout): boolean =>
    Object.values(panes?.panes ?? {}).some((pane) => pane.tabs.some((tab) => own.has(vaultIdOfKey(tab) ?? '')));
  const views = Object.entries(store.views ?? {}).map(([id, saved]) => [id, isOwn(saved) ? saved : { dock: saved.dock }]);
  return JSON.stringify({ ...store, views: Object.fromEntries(views) });
}

/**
 * What makes two layouts "the same view": docks, split tree, the areas, the widths and which tabs
 * sit in which pane. Which tab is active or focused is not layout.
 */
function fingerprint(layout: SavedLayout): string {
  const { root, panes, dock: dockPane, shares, areas } = layout.panes ?? { panes: {} };
  // A baseline saved before panels could fold has no `collapsed`: same as none folded.
  const { dock: lists, collapsed, flexes, open, tucked, foldedSides, ...dockRest } = layout.dock;
  // A closed panel laid behind the strip's ⋯ is not in sight, and one in no dock is not there: neither is layout.
  const docked = [...lists.left, ...lists.right, ...lists.bottom];
  const seen = new Set(docked.filter((id) => tucked?.[id] !== true || open[id]));
  const inSight = (ids: readonly string[]): string[] => ids.filter((id) => seen.has(id));
  const ofSeen = <T>(record: Readonly<Record<string, T>> | undefined): [string, T][] => sortedEntries(record).filter(([id]) => seen.has(id));
  return JSON.stringify({
    ...dockRest,
    lists: [inSight(lists.left), inSight(lists.right), inSight(lists.bottom)],
    // Records and the folded sides by content, not by the order their keys
    // were added in -- a reset builds them in default order, a running app
    // in plugin-registration order (req-297).
    flexes: ofSeen(flexes),
    open: ofSeen(open),
    tucked: ofSeen(tucked),
    foldedSides: [...(foldedSides ?? [])].sort(),
    collapsed: inSight(Object.keys(collapsed ?? {})).sort(),
    root,
    tabs: Object.fromEntries(Object.entries(panes).map(([id, pane]) => [id, pane.tabs])),
    docked: dockPane ?? null,
    // With areas the widths of the row's columns are those of the area used last, which is not layout.
    ...(areas === undefined ? { shares: readColumnShares(shares) } : { areas: areas.map(areaPrint) }),
  });
}

/** An area as layout: its documents and widths, not its active document or how many columns it shows. */
function areaPrint({ id, panes, column, width, height, from, order, shares }: AreaSnapshot): unknown {
  return { id, panes, column, width: Math.round(width * 1000), height: Math.round((height ?? 1) * 1000), from, order, shares: readColumnShares(shares) };
}

function sortedEntries<T>(record: Readonly<Record<string, T>> | undefined): [string, T][] {
  return Object.entries(record ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}
