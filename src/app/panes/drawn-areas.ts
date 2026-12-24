import { columnsOf, withoutArea, type AreaSide, type PaneArea } from './pane-areas';
import { columnWidths, movedSeam } from './pager/column-shares';
import { AREA_HEIGHT_PX, BESIDE_COLUMN_PX, COLUMN_SEAM_PX, columnsThatFit } from './pager/pager-fit';

/**
 * The areas as the screen shows them (ADR-0156): computed from the stored ones and the measured document area, which
 * they never change. Pure.
 */

/** An area as it is drawn: alone, or with the areas that joined it because there is no room for all. */
export interface DrawnArea {
  /** The id of the area the others joined. */
  readonly id: string;
  /** The area itself first, then the joined ones in their order. */
  readonly areas: readonly PaneArea[];
  readonly band: readonly string[];
  /** The active entry of the member he used last. */
  readonly active: string;
  readonly widthPx: number;
  readonly heightPx: number;
}

/** Areas above each other. */
export interface DrawnColumn {
  readonly id: string;
  readonly areas: readonly DrawnArea[];
  readonly widthPx: number;
}

/** The measured document area; 0 -- not measured yet, everything shows. */
export interface AreaSpace {
  readonly width: number;
  readonly height: number;
}

/**
 * The columns a document area of `space` shows. Without 420 px for each, the column divided off last joins the area it
 * came from; in one that is left without 240 px for each of its areas, the area divided off last does. `used` names the
 * areas from the last used on.
 */
export function drawnColumns(areas: readonly PaneArea[], used: readonly string[], space: AreaSpace): DrawnColumn[] {
  const shown = oldest(columnsOf(areas), (column) => Math.min(...column.map(({ order }) => order)), room(space.width, BESIDE_COLUMN_PX));
  const hosts = shown.map((column) => oldest(column, ({ order }) => order, room(space.height, AREA_HEIGHT_PX)));
  const hostIds = new Set(hosts.flat().map(({ id }) => id));
  const hostOf = (area: PaneArea): string => {
    const from = areas.find(({ id }) => id === area.from);
    return hostIds.has(area.id) || from === undefined ? area.id : hostOf(from);
  };
  const groups = hosts.map((column) => column.map((host) => [host, ...areas.filter((area) => area !== host && hostOf(area) === host.id)]));
  const widths = columnWidths(groups.map((column) => widthOf(column.flat())), groups.length, space.width);
  return groups.map((column, at) => {
    const heights = wholePx(columnWidths(column.map(heightOf), column.length, space.height, AREA_HEIGHT_PX));
    return { id: column[0][0].column, widthPx: widths[at], areas: column.map((group, row) => drawnArea(group, used, widths[at], heights[row])) };
  });
}

function drawnArea(group: readonly PaneArea[], used: readonly string[], widthPx: number, heightPx: number): DrawnArea {
  const rank = (area: PaneArea): number => (used.includes(area.id) ? used.indexOf(area.id) : used.length);
  const last = group.reduce((best, area) => (rank(area) < rank(best) ? area : best));
  return { id: group[0].id, areas: group, band: group.flatMap((area) => area.band), active: last.active, widthPx, heightPx };
}

/** The same sizes with every line between two on a whole pixel: the tab row under it is drawn sharp. */
function wholePx(sizes: readonly number[]): number[] {
  const ends = sizes.map((_, at) => Math.round(sizes.slice(0, at + 1).reduce((sum, px) => sum + px, 0)));
  return ends.map((end, at) => end - (ends[at - 1] ?? 0));
}

const room = (px: number, least: number): number => (px > 0 ? Math.max(1, columnsThatFit(px, least)) : Infinity);

/** The `count` oldest of `all`, in the order they stand. */
function oldest<T>(all: readonly T[], age: (one: T) => number, count: number): T[] {
  const kept = new Set([...all].sort((a, b) => age(a) - age(b)).slice(0, count));
  return all.filter((one) => kept.has(one));
}

/** The part of the width of all columns that have an area in `group`. */
const widthOf = (group: readonly PaneArea[]): number => columnsOf(group).reduce((sum, [{ width }]) => sum + width, 0);

/** The part of its column of a drawn area; one that joined from another column adds none. */
const heightOf = (group: readonly PaneArea[]): number =>
  group.reduce((sum, area) => (area.column === group[0].column ? sum + area.height : sum), 0);

/** Why an area cannot be divided: its one tab would leave it empty, or the two halves have no room. */
export type DivideBlock = 'one-tab' | 'no-room';

export function divideBlock(areas: readonly PaneArea[], area: PaneArea, space: AreaSpace, to: AreaSide): DivideBlock | null {
  return area.band.length < 2 ? 'one-tab' : hasRoomAt(areas, area, space, to) ? null : 'no-room';
}

/** Whether a document of `source` (`null`: of a dock) can get an area of its own at the side `to` of `area`. */
export function canStandAt(areas: readonly PaneArea[], source: PaneArea | null, area: PaneArea, space: AreaSpace, to: AreaSide): boolean {
  if (source?.id === area.id) {
    return divideBlock(areas, area, space, to) === null;
  }
  return hasRoomAt(source?.band.length === 1 ? withoutArea(areas, source.id).areas : areas, area, space, to);
}

function hasRoomAt(areas: readonly PaneArea[], area: PaneArea, space: AreaSpace, to: AreaSide): boolean {
  const columns = columnsOf(areas);
  if (to === 'left' || to === 'right') {
    return columnsThatFit(space.width, BESIDE_COLUMN_PX) > columns.length;
  }
  // In a column that joined another, nothing would show that the area was divided.
  const stands = drawnColumns(areas, [], space).some(({ id }) => id === area.column);
  const rows = columns.find(([{ column }]) => column === area.column)?.length ?? 0;
  return stands && columnsThatFit(space.height, AREA_HEIGHT_PX) > rows;
}

/** A line between two columns (`below` is `null`: the one right of `column`) or under the area `below` of a column. */
export interface AreaLine {
  readonly column: number;
  readonly below: number | null;
}

/** The sizes in px of what stands on both sides of `line`, and the least each keeps. */
export function besideLine(columns: readonly DrawnColumn[], { column, below }: AreaLine): { readonly px: readonly [number, number]; readonly least: number } {
  return below === null
    ? { px: [columns[column].widthPx, columns[column + 1].widthPx], least: BESIDE_COLUMN_PX }
    : { px: [columns[column].areas[below].heightPx, columns[column].areas[below + 1].heightPx], least: AREA_HEIGHT_PX };
}

/** Parts of the document area's width and of their column's height, by the id of the area. */
export type AreaSizes = Readonly<Record<string, { readonly width: number; readonly height: number }>>;

/** The sizes of all areas after `line` went to where what stands before it is `px` wide, or high. */
export function movedLine(columns: readonly DrawnColumn[], { column, below }: AreaLine, px: number): AreaSizes {
  const moved = columns[column];
  const groups = below === null ? columns.map(({ areas }) => areas.flatMap((area) => area.areas)) : moved.areas.map(({ areas }) => areas);
  const before = groups.map(below === null ? widthOf : heightOf);
  const drawn = below === null ? columns.map(({ widthPx }) => widthPx) : moved.areas.map(({ heightPx }) => heightPx);
  const least = below === null ? BESIDE_COLUMN_PX : AREA_HEIGHT_PX;
  const next = movedSeam(before, drawn, below ?? column, px, least) ?? groups.map(() => 1 / groups.length);
  const scale = (area: PaneArea): { width: number; height: number } => {
    const at = groups.findIndex((group) => group.includes(area));
    const by = at < 0 ? 1 : next[at] / before[at];
    return below === null ? { width: area.width * by, height: area.height } : { width: area.width, height: area.column === moved.id ? area.height * by : area.height };
  };
  const all = columns.flatMap(({ areas }) => areas.flatMap((area) => area.areas));
  return Object.fromEntries(all.map((area) => [area.id, scale(area)]));
}

/** The areas with `sizes`; unchanged when these are not the sizes of just these areas (one came or went meanwhile). */
export function withSizes(areas: readonly PaneArea[], sizes: AreaSizes): readonly PaneArea[] {
  const isTheirs = Object.keys(sizes).length === areas.length && areas.every(({ id }) => id in sizes);
  return isTheirs ? areas.map((area) => ({ ...area, ...sizes[area.id] })) : areas;
}

/** Where a tab lands, in px from the corner of the document area: half of the area `id`, beside it half of its column, or all of it for `null`. */
export function landingBox(columns: readonly DrawnColumn[], id: string, side: AreaSide | null): { readonly left: number; readonly top: number; readonly width: number; readonly height: number } | null {
  const at = columns.findIndex(({ areas }) => areas.some((area) => area.id === id));
  if (at < 0) {
    return null;
  }
  const { areas, widthPx: width } = columns[at];
  const start = (sizes: readonly number[], index: number): number => sizes.slice(0, index).reduce((sum, px) => sum + px + COLUMN_SEAM_PX, 0);
  const left = start(columns.map(({ widthPx }) => widthPx), at);
  const heights = areas.map(({ heightPx }) => heightPx);
  if (side === 'left' || side === 'right') {
    return { left: side === 'left' ? left : left + width / 2, top: 0, width: width / 2, height: start(heights, heights.length) - COLUMN_SEAM_PX };
  }
  const row = areas.findIndex((area) => area.id === id);
  const top = start(heights, row);
  const height = heights[row];
  return side === null ? { left, top, width, height } : { left, top: side === 'up' ? top : top + height / 2, width, height: height / 2 };
}
