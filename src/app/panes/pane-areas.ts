import { leaveBand } from './pane-band';
import { columnWidths, movedSeam, type ColumnShares } from './pager/column-shares';
import { BESIDE_COLUMN_PX, columnsThatFit } from './pager/pager-fit';

/**
 * The areas of the document area (ADR-0156): each a band of its own with its own tab row, its own columns and widths.
 * There is one until the owner divides it. Pure.
 */
export interface PaneArea {
  readonly id: string;
  /** The pane ids of its documents, in order; never empty -- with no document it holds one pane without a tab. */
  readonly band: readonly string[];
  /** The active entry's pane id: the middle of its aperture. */
  readonly active: string;
  /** The slider's wish; `null` -- as many as fit. */
  readonly wanted: number | null;
  /** The columns asked for with "open beside"; `null` -- none. */
  readonly beside: number | null;
  /** The widths he gave its columns, for each number of them; a number without is equal columns. */
  readonly shares: ColumnShares;
  /** Its part of the document area's width; the parts of all areas make 1. */
  readonly width: number;
  /** The area it was divided from; `null` for the first. */
  readonly from: string | null;
  /** When it was divided off: a later one has a higher number, and joins first in a narrow window. */
  readonly order: number;
}

/** The id of the one area of a layout that was never divided. */
export const FIRST_AREA_ID = 'a1';

export function firstArea(band: readonly string[], active: string): PaneArea {
  return { id: FIRST_AREA_ID, band, active, wanted: null, beside: null, shares: {}, width: 1, from: null, order: 0 };
}

/** An area as it is drawn: alone, or with the areas that joined it because the window is too narrow for all. */
export interface DrawnArea {
  /** The id of the area the others joined. */
  readonly id: string;
  /** The area itself first, then the joined ones from left to right. */
  readonly areas: readonly PaneArea[];
  readonly band: readonly string[];
  /** The active entry of the member he used last. */
  readonly active: string;
  readonly widthPx: number;
}

/**
 * The areas a document area `areaWidth` px wide shows. While 420 px each do not fit, the area divided off last joins the
 * one it came from. `used` names the areas from the last used on. An area not measured yet (0) shows them all.
 */
export function drawnAreas(areas: readonly PaneArea[], used: readonly string[], areaWidth: number): DrawnArea[] {
  const fitting = areaWidth > 0 ? Math.max(1, columnsThatFit(areaWidth, BESIDE_COLUMN_PX)) : areas.length;
  const byAge = [...areas].sort((a, b) => a.order - b.order);
  const hosts = new Set(byAge.slice(0, fitting).map((area) => area.id));
  const hostOf = (area: PaneArea): string => {
    const from = areas.find((other) => other.id === area.from);
    return hosts.has(area.id) || from === undefined ? area.id : hostOf(from);
  };
  const groups = areas.filter((area) => hosts.has(area.id)).map((host) => [host, ...areas.filter((area) => area !== host && hostOf(area) === host.id)]);
  const widths = columnWidths(groups.map(widthOf), groups.length, areaWidth);
  return groups.map((group, at) => {
    const rank = (area: PaneArea): number => (used.includes(area.id) ? used.indexOf(area.id) : used.length);
    const last = group.reduce((best, area) => (rank(area) < rank(best) ? area : best));
    return { id: group[0].id, areas: group, band: group.flatMap((area) => area.band), active: last.active, widthPx: widths[at] };
  });
}

const widthOf = (group: readonly PaneArea[]): number => group.reduce((sum, area) => sum + area.width, 0);

/** Why an area cannot be divided: its one tab would leave it empty, or 420 px do not fit once more. */
export type DivideBlock = 'one-tab' | 'no-room';

export function divideBlock(areas: readonly PaneArea[], area: PaneArea, areaWidth: number): DivideBlock | null {
  if (area.band.length < 2) {
    return 'one-tab';
  }
  return columnsThatFit(areaWidth, BESIDE_COLUMN_PX) > areas.length ? null : 'no-room';
}

/** `paneId` leaves its area for a new one right of it, which takes `part` of its width. Unchanged with one entry only. */
export function dividedRight(areas: readonly PaneArea[], paneId: string, part: number): readonly PaneArea[] {
  const area = areas.find(({ band }) => band.includes(paneId));
  if (area === undefined || area.band.length < 2) {
    return areas;
  }
  const left = leaveBand({ band: area.band, active: area.band.indexOf(area.active) }, paneId);
  const rest: PaneArea = { ...area, band: left.band, active: left.band[left.active], beside: null, width: area.width * (1 - part) };
  const divided: PaneArea = {
    ...firstArea([paneId], paneId),
    id: newId(areas),
    width: area.width * part,
    from: area.id,
    order: Math.max(...areas.map(({ order }) => order)) + 1,
  };
  return areas.flatMap((other) => (other === area ? [rest, divided] : [other]));
}

function newId(areas: readonly PaneArea[]): string {
  let n = 2;
  while (areas.some(({ id }) => id === `a${n}`)) {
    n++;
  }
  return `a${n}`;
}

/** The area `id` is gone: the one it was divided from takes its room -- for the first area the oldest one left. */
export function withoutArea(areas: readonly PaneArea[], id: string): { readonly areas: readonly PaneArea[]; readonly heir: string } {
  const gone = areas.find((area) => area.id === id);
  const left = areas.filter((area) => area !== gone);
  const oldest = left.reduce((a, b) => (b.order < a.order ? b : a));
  const heir = left.find((area) => area.id === gone?.from) ?? oldest;
  return {
    heir: heir.id,
    areas: left.map((area) => ({
      ...area,
      width: area === heir ? area.width + (gone?.width ?? 0) : area.width,
      from: area.from !== id ? area.from : area === heir ? null : heir.id,
    })),
  };
}

/** Every area joined into one, its documents in the order they stood; `current` lends its columns. */
export function joinedAreas(areas: readonly PaneArea[], current: PaneArea): PaneArea {
  return { ...current, ...firstArea(areas.flatMap(({ band }) => band), current.active), wanted: current.wanted, beside: current.beside };
}

/** Parts of the document area's width, by the id of the area. */
export type AreaWidths = Readonly<Record<string, number>>;

/** The widths of all areas after the line right of the drawn area `seam` went to where that area is `leftPx` wide. */
export function movedAreaSeam(drawn: readonly DrawnArea[], seam: number, leftPx: number): AreaWidths {
  const before = drawn.map(({ areas }) => widthOf(areas));
  const next = movedSeam(before, drawn.map(({ widthPx }) => widthPx), seam, leftPx) ?? drawn.map(() => 1 / drawn.length);
  return Object.fromEntries(drawn.flatMap(({ areas }, at) => areas.map(({ id, width }) => [id, width * (next[at] / before[at])])));
}

/** The areas with `widths`; unchanged when these are not the widths of just these areas (one came or went meanwhile). */
export function withWidths(areas: readonly PaneArea[], widths: AreaWidths): readonly PaneArea[] {
  const isTheirs = Object.keys(widths).length === areas.length && areas.every(({ id }) => id in widths);
  return isTheirs ? areas.map((area) => ({ ...area, width: widths[area.id] })) : areas;
}
