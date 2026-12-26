import { columnsOf, firstArea, type PaneArea } from './pane-areas';
import { readColumnShares, type ColumnShares } from './pager/column-shares';

/**
 * The areas as a session stores them (ADR-0156), beside its one row of all documents, and the way back. A layout with
 * one area stores none. An entry that cannot be read costs a place, never a document. Pure.
 */
export interface AreaSnapshot {
  readonly id: string;
  readonly panes: readonly string[];
  readonly active?: string;
  readonly width: number;
  /** Below another area: the column it stands in and its part of the height. Without them it is a column of its own. */
  readonly column?: string;
  readonly height?: number;
  readonly from?: string;
  readonly order: number;
  readonly columns?: number;
  readonly beside?: number;
  readonly narrow?: number;
  readonly shares?: ColumnShares;
}

export function snapshotOfAreas(areas: readonly PaneArea[]): readonly AreaSnapshot[] | undefined {
  if (areas.length === 1) {
    return undefined;
  }
  return areas.map(({ id, band, active, wanted, beside, narrow, shares, column, width, height, from, order }) => ({
    id,
    panes: band,
    active,
    width,
    order,
    ...(column === id ? {} : { column }),
    ...(height === 1 ? {} : { height }),
    ...(from === null ? {} : { from }),
    ...(wanted === null ? {} : { columns: wanted }),
    ...(beside === null ? {} : { beside }),
    ...(narrow === null ? {} : { narrow }),
    ...(Object.keys(shares).length === 0 ? {} : { shares }),
  }));
}

/**
 * The stored areas over the documents of `band`. A document no area names stands in the first area; an area left without
 * a document is gone, and its room goes to the others. `null`: none stored.
 */
export function readAreas(raw: unknown, band: readonly string[]): readonly PaneArea[] | null {
  const stored = (Array.isArray(raw) ? raw : []).filter(isArea).filter((area, at, all) => all.findIndex(({ id }) => id === area.id) === at);
  const placed = new Set<string>();
  const bands = stored.map(({ panes }) => panes.filter((id) => band.includes(id) && !placed.has(id) && placed.add(id)));
  if (placed.size === 0) {
    return null;
  }
  const first = bands.findIndex((panes) => panes.length > 0);
  const added = band.filter((id) => !placed.has(id));
  // The first area keeps its own order; an added document stands behind the last one that precedes it in the row.
  bands[first] = added.reduce((panes, id) => {
    const before = panes.filter((other) => band.indexOf(other) < band.indexOf(id)).at(-1);
    const at = before === undefined ? 0 : panes.indexOf(before) + 1;
    return [...panes.slice(0, at), id, ...panes.slice(at)];
  }, bands[first]);
  return inOneTree(stored.flatMap((area, at) => (bands[at].length === 0 ? [] : [areaOf(area, bands[at])])));
}

function areaOf(stored: AreaSnapshot, band: readonly string[]): PaneArea {
  return {
    ...firstArea(band, stored.active !== undefined && band.includes(stored.active) ? stored.active : band[0]),
    id: stored.id,
    wanted: wishOf(stored.columns),
    beside: band.length > 1 ? wishOf(stored.beside) : null,
    narrow: wishOf(stored.narrow),
    shares: readColumnShares(stored.shares),
    column: stored.column ?? stored.id,
    width: stored.width,
    height: stored.height ?? 1,
    from: stored.from ?? null,
    order: stored.order,
  };
}

/**
 * One area is the first, every other comes from an older one, in its own column except the one that began it. The widths
 * of the columns make 1, and so do the heights in each.
 */
function inOneTree(areas: readonly PaneArea[]): PaneArea[] {
  const byAge = [...areas].sort((a, b) => a.order - b.order);
  const columns = columnsOf(areas);
  const sum = columns.reduce((all, [{ width }]) => all + width, 0);
  return columns.flatMap((column) => {
    const high = column.reduce((all, { height }) => all + height, 0);
    const began = byAge.find((area) => column.includes(area));
    return column.map((area) => {
      const order = byAge.indexOf(area);
      const older = byAge.slice(0, order).filter((other) => area === began || column.includes(other));
      const from = older.find(({ id }) => id === area.from) ?? older[0];
      return { ...area, order, from: from?.id ?? null, width: partOf(column[0].width, sum), height: partOf(area.height, high) };
    });
  });
}

const partOf = (part: number, sum: number): number => (Math.abs(sum - 1) < 1e-6 ? part : part / sum);

function isArea(raw: unknown): raw is AreaSnapshot {
  const area = raw as Partial<AreaSnapshot> | null;
  const isPart = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value) && value > 0;
  const isColumn = area?.column === undefined || typeof area.column === 'string';
  return typeof area === 'object' && area !== null && typeof area.id === 'string' && isColumn && Array.isArray(area.panes) && isPart(area.width) && (area.height === undefined || isPart(area.height)) && Number.isFinite(area.order);
}

export function wishOf(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 ? raw : null;
}
