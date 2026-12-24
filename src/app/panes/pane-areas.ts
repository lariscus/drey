import { leaveBand } from './pane-band';
import type { ColumnShares } from './pager/column-shares';

/**
 * The areas of the document area (ADR-0156): each a band of its own with its own tab row, its own columns and widths.
 * There is one until the owner divides it. Areas stand in columns, one above the other; there is no column inside a lower
 * one. The list goes through the columns from the left, and through each from the top. Pure.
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
  /** The column it stands in, by the id of the area that began it (which may be gone). */
  readonly column: string;
  /** Its column's part of the document area's width, the same for all areas of a column; the parts of all columns make 1. */
  readonly width: number;
  /** Its part of its column's height; the parts of a column make 1. */
  readonly height: number;
  /** The area it was divided from; `null` for the first. */
  readonly from: string | null;
  /** When it was divided off: a later one has a higher number, and joins first where there is no room. */
  readonly order: number;
}

/** The id of the one area of a layout that was never divided. */
export const FIRST_AREA_ID = 'a1';

export function firstArea(band: readonly string[], active: string): PaneArea {
  return { id: FIRST_AREA_ID, band, active, wanted: null, beside: null, shares: {}, column: FIRST_AREA_ID, width: 1, height: 1, from: null, order: 0 };
}

/** The columns the areas stand in, left to right, each from top to bottom. */
export function columnsOf(areas: readonly PaneArea[]): PaneArea[][] {
  const columns = new Map<string, PaneArea[]>();
  areas.forEach((area) => columns.set(area.column, [...(columns.get(area.column) ?? []), area]));
  return [...columns.values()];
}

/** `paneId` leaves its area for a new column right of the one it stands in, which gives `part` of its width. Unchanged with one entry only. */
export function dividedRight(areas: readonly PaneArea[], paneId: string, part: number): readonly PaneArea[] {
  const split = takenOut(areas, paneId);
  if (split === null) {
    return areas;
  }
  const { rest, taken } = split;
  const column = areas.filter((area) => area.column === rest.column).map((area) => ({ ...(area.id === rest.id ? rest : area), width: rest.width * (1 - part) }));
  const first = areas.findIndex((area) => area.column === rest.column);
  return [...areas.slice(0, first), ...column, { ...taken, width: rest.width * part }, ...areas.slice(first + column.length)];
}

/** `paneId` leaves its area for a new one below it, in the same column; each has half of the height. Unchanged with one entry only. */
export function dividedDown(areas: readonly PaneArea[], paneId: string): readonly PaneArea[] {
  const split = takenOut(areas, paneId);
  if (split === null) {
    return areas;
  }
  const { rest, taken } = split;
  const height = rest.height / 2;
  const below: PaneArea = { ...taken, column: rest.column, width: rest.width, height };
  return areas.flatMap((area) => (area.id === rest.id ? [{ ...rest, height }, below] : [area]));
}

/** The area of `paneId` without it, and an area of its own for it, in a column of its own; `null` with one entry only. */
function takenOut(areas: readonly PaneArea[], paneId: string): { readonly rest: PaneArea; readonly taken: PaneArea } | null {
  const area = areas.find(({ band }) => band.includes(paneId));
  if (area === undefined || area.band.length < 2) {
    return null;
  }
  const left = leaveBand({ band: area.band, active: area.band.indexOf(area.active) }, paneId);
  const id = newId(areas);
  return {
    rest: { ...area, band: left.band, active: left.band[left.active], beside: null },
    taken: { ...firstArea([paneId], paneId), id, column: id, from: area.id, order: Math.max(...areas.map(({ order }) => order)) + 1 },
  };
}

function newId(areas: readonly PaneArea[]): string {
  let n = 2;
  while (areas.some(({ id, column }) => id === `a${n}` || column === `a${n}`)) {
    n++;
  }
  return `a${n}`;
}

/**
 * The area `id` is gone. Its room stays in its column while another area stands there, else the whole column goes; it
 * goes to the area it was divided from, or to the oldest one that can take it. That one also takes its place in the
 * order of dividing, so an area never comes from a younger one.
 */
export function withoutArea(areas: readonly PaneArea[], id: string): { readonly areas: readonly PaneArea[]; readonly heir: string } {
  const gone = areas.find((area) => area.id === id);
  const left = areas.filter((area) => area !== gone);
  if (gone === undefined) {
    return { areas, heir: areas[0].id };
  }
  const mates = left.filter(({ column }) => column === gone.column);
  const takers = mates.length > 0 ? mates : left;
  const heir = takers.find((area) => area.id === gone.from) ?? takers.reduce((a, b) => (b.order < a.order ? b : a));
  const grown = (area: PaneArea): Partial<PaneArea> => {
    if (mates.length > 0) {
      return area === heir ? { height: area.height + gone.height } : {};
    }
    return area.column === heir.column ? { width: area.width + gone.width } : {};
  };
  return {
    heir: heir.id,
    areas: left.map((area) => ({
      ...area,
      ...grown(area),
      ...(area === heir ? { order: Math.min(area.order, gone.order) } : {}),
      from: area.from !== id ? area.from : area === heir ? gone.from : heir.id,
    })),
  };
}

/** Every area joined into one, its documents in the order they stood; `current` lends its columns. */
export function joinedAreas(areas: readonly PaneArea[], current: PaneArea): PaneArea {
  return { ...current, ...firstArea(areas.flatMap(({ band }) => band), current.active), wanted: current.wanted, beside: current.beside };
}
