import { VIEW_FRAME } from '../../../shared/view-frame';
import type { DockSide, DockState, SideDock } from './dock.service';

const SIDES: readonly DockSide[] = ['left', 'right', 'bottom'];

/**
 * The plugin views that stood on the frame before a view said so itself (`FrameViews`), and the panels the frame named
 * for them. Layouts were stored under these names, whether their plugin is there today or not; a new name never joins.
 */
export const FRAME_VIEWS_BEFORE: readonly string[] = ['tickets.work', 'tickets.crew'];
const STRIPS_BEFORE: Readonly<Record<SideDock, readonly string[]>> = { left: [...VIEW_FRAME.left, 'tickets', 'crew'], right: ['find', 'outline', 'backlinks', 'assistant'] };

/** Every panel the frame named, in either strip. */
const FRAME_PANELS: ReadonlySet<string> = new Set([...STRIPS_BEFORE.left, ...STRIPS_BEFORE.right]);

const wasOnFrame = (view: string): boolean => view === 'notes' || FRAME_VIEWS_BEFORE.includes(view);

/**
 * The revision of the frame a stored layout sits on: `frame` in `localStorage['drey.dock']` and in
 * `localStorage['drey.views.saved']`, and in those of each workspace (`<key>:<id>`). A blob without it, or with a lower one, was stored before the frame of
 * this revision; the frame's views in it are put onto the frame when the store is first read, once per
 * revision. Afterwards the owner's widths are his again. A blob of a later revision -- a newer build's -- is
 * left as it is.
 *
 * - 1 (req-740): the frame's widths and strips; a panel the frame did not name kept its old place.
 * - 2 (D-171): the frame names Source control, and a panel it does not name stands after the frame's panels.
 * - 3 (D-185): the bottom dock of the frame's views is folded where it holds a band no hand arranged.
 * - 4 (req-832): the Comments panel is gone -- every view's layout, the frame's and a user view's, drops it.
 */
export const FRAME_REVISION = 4;

/** Panels that no longer exist: a layout stored before their revision drops them from every dock and record. */
const RETIRED: readonly { readonly id: string; readonly before: number }[] = [{ id: 'comments', before: 4 }];

/**
 * Puts one dock layout onto the frame: the frame's panels take their strip's place in the frame's order.
 * Every other panel of the two side docks stands after the frame's panels of its dock, in its stored order --
 * the registry's order, as the dock placed it. `from` is the revision the layout was stored at (0: before the
 * frame). The two widths move onto the frame from before req-740 only -- a width set since is the owner's;
 * the strips move from every earlier revision. Which panels are open or folded, their weights and the bottom
 * dock are the owner's and do not move; of the folded sides one moves, from before D-185: the bottom dock is
 * folded where it holds a band no hand arranged (`foldedBottom`). Pure, and the same for the working layout
 * and the saved one, so a view that read unmodified still does.
 */
export function putOnFrame(stored: Partial<DockState>, from: number): Partial<DockState> {
  return frameOf(dropRetired(stored, from), from);
}

function frameOf(stored: Partial<DockState>, from: number): Partial<DockState> {
  const { dock } = stored;
  if (!isRecord(dock)) {
    return { ...stored, ...widths(from) };
  }
  const left = ids(dock['left']);
  const right = ids(dock['right']);
  const inSides = new Set([...left, ...right]);
  return {
    ...stored,
    dock: { ...dock, left: strip('left', left, inSides), right: strip('right', right, inSides) },
    ...widths(from),
    ...foldedBottom(from, ids(dock['bottom']), stored.foldedSides),
  };
}

/**
 * A layout without the panels retired since `from` (req-832: the Comments panel): out of the three docks, the
 * open, folded and weight records. Every view's layout, a user view's too -- a panel no build registers any more
 * has no place anywhere.
 */
export function dropRetired<T extends Partial<DockState>>(stored: T, from: number): T {
  const gone = new Set(RETIRED.filter((panel) => from < panel.before).map((panel) => panel.id));
  if (gone.size === 0) {
    return stored;
  }
  const out: Record<string, unknown> = { ...stored };
  const dock = stored.dock as unknown;
  if (isRecord(dock)) {
    out['dock'] = mapValues(dock, (list) => (Array.isArray(list) ? list.filter((id) => !gone.has(id as string)) : list));
  }
  for (const field of ['flexes', 'open', 'collapsed'] as const) {
    const record = stored[field] as unknown;
    if (isRecord(record)) {
      out[field] = Object.fromEntries(Object.entries(record).filter(([id]) => !gone.has(id)));
    }
  }
  return out as T;
}

/**
 * The bottom dock of a view of the frame, folded once from revision 3 (D-185): where it holds panels and the
 * frame names none of them. Such a band no hand arranged -- the Terminal's, which came by its plugin's default
 * while the view declares none -- is the one the three views open folded from now on (`DockService.merge`). A
 * frame panel the owner moved down himself keeps his band as it is, and a dock folded already is not doubled.
 */
function foldedBottom(from: number, bottom: readonly string[], foldedSides: unknown): Partial<DockState> {
  if (from >= 3 || bottom.length === 0 || bottom.some((id) => FRAME_PANELS.has(id))) {
    return {};
  }
  const sides: DockSide[] = Array.isArray(foldedSides) ? SIDES.filter((side) => foldedSides.includes(side)) : [];
  return sides.includes('bottom') ? {} : { foldedSides: [...sides, 'bottom'] };
}

/** The frame's widths for a layout stored before them; none for one that had them. */
function widths(from: number): Partial<DockState> {
  return from < 1 ? { leftW: VIEW_FRAME.leftW, rightW: VIEW_FRAME.rightW } : {};
}

/**
 * `localStorage['drey.dock']`, the working layout of every view: the frame's views go onto the frame, the
 * parked ones and the active one alike; a layout stored before views is Notes'. Called before the dock reads
 * the store, so nothing is drawn off the frame. A user view and another plugin's preset are not touched.
 */
export function reframeWorkingLayouts(storage: Storage, key: string): void {
  once(storage, key, (blob, from) => {
    const { views } = blob;
    if (!isRecord(views)) {
      return putOnFrame(blob, from);
    }
    return {
      ...blob,
      views: mapValues(views, (layout, id) =>
        wasOnFrame(id) && isRecord(layout) ? putOnFrame(layout, from) : isRecord(layout) ? dropRetired(layout, from) : layout,
      ),
    };
  });
}

/**
 * `localStorage['drey.views.saved']`, what *Save view* kept of each view: the same, for the dock layout of the
 * frame's views. Their panes are not the dock's and stay.
 */
export function reframeSavedLayouts(storage: Storage, key: string): void {
  once(storage, key, (blob, from) => {
    const { views } = blob;
    if (!isRecord(views)) {
      return blob;
    }
    return {
      ...blob,
      views: mapValues(views, (saved, id) =>
        isRecord(saved) && isRecord(saved['dock'])
          ? { ...saved, dock: wasOnFrame(id) ? putOnFrame(saved['dock'], from) : dropRetired(saved['dock'], from) }
          : saved,
      ),
    };
  });
}

/**
 * A side dock's list on the frame: the frame's panels that sit in the two side docks, in the frame's order;
 * then every other panel of this dock, in its stored order. A frame panel of the other strip comes over; one
 * in the bottom dock is no strip's and stays there.
 */
function strip(side: SideDock, stored: readonly string[], inSides: ReadonlySet<string>): string[] {
  const frame = STRIPS_BEFORE[side];
  return [...frame.filter((id) => inSides.has(id)), ...stored.filter((id) => !FRAME_PANELS.has(id))];
}

/**
 * Rewrites the blob under `key` with `migrate`, unless it already sits on the frame's revision. `migrate`
 * hears the revision the blob was stored at (0: before the frame). A missing or a damaged store is left
 * alone: its reader handles it as before.
 */
function once(
  storage: Storage,
  key: string,
  migrate: (blob: Record<string, unknown>, from: number) => Record<string, unknown>,
): void {
  try {
    const raw = storage.getItem(key);
    if (raw === null) {
      return;
    }
    const blob: unknown = JSON.parse(raw);
    if (!isRecord(blob)) {
      return;
    }
    const revision = blob['frame'];
    if (typeof revision === 'number' && revision >= FRAME_REVISION) {
      return;
    }
    storage.setItem(key, JSON.stringify({ ...migrate(blob, typeof revision === 'number' ? revision : 0), frame: FRAME_REVISION }));
  } catch {
    // The store cannot be read, understood or written: it stays as it is, and this session reads it as before.
  }
}

function ids(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapValues(record: Record<string, unknown>, map: (value: unknown, id: string) => unknown): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).map(([id, value]) => [id, map(value, id)]));
}
