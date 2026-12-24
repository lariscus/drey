import { CLAMP_TABLE, type DockSide } from '../dock';
import { readTab, tabName } from './layout-tab';
import type { LayoutColumn, LayoutRegion, LayoutTab, ViewLayoutDescription } from './view-layout';

/**
 * The validator of a description (req-743).
 *
 * A description may come from a plugin or from a model, so it arrives as
 * `unknown` and is refused whole when the host does not understand it: a
 * key it does not know, a region with no size, a size under the clamp
 * table's least for its region, a panel that is not registered or sits in
 * two regions, a column with no tab. Nothing is repaired -- a layout the
 * host half understands is not what its author meant, and the resolver
 * lays the view out as the frame does instead.
 *
 * The clamp table declares no upper limit for a size, so none is refused:
 * as for a drag, the editor's room is the limit, and that is the window's
 * to say when the view is drawn (the fold rule, `dock-fold.ts`).
 */

/** What a validation ended in: the description as the host understands it, or every reason it refuses it. */
export type LayoutVerdict =
  | { readonly ok: true; readonly layout: ViewLayoutDescription }
  | { readonly ok: false; readonly reasons: readonly string[] };

/** The panels the host can draw, as the validator asks about them. */
export interface PanelSet {
  has(id: string): boolean;
}

/** Every problem found in one description, in the order the validator met it. */
type Problems = string[];

/** A description as it was read: every part optional and still being filled in. */
type Read = { -readonly [K in keyof ViewLayoutDescription]?: ViewLayoutDescription[K] };

const KEYS: readonly string[] = ['left', 'right', 'bottom', 'open', 'collapsed', 'folded', 'documents', 'top'];
const REGION_KEYS: readonly string[] = ['size', 'panels'];
const COLUMN_KEYS: readonly string[] = ['tabs', 'width'];
const SIDES: readonly DockSide[] = ['left', 'right', 'bottom'];
const NOTHING: Record<string, unknown> = {};

/** Validates `input` as a description, its panels looked up in `panels`. Pure: it logs and changes nothing. */
export class ViewLayoutValidator {
  validate(input: unknown, panels: PanelSet): LayoutVerdict {
    const problems: Problems = [];
    const root = object(input, 'layout', KEYS, problems) ?? NOTHING;
    const { regions, held } = regionsOf(root, panels, problems);
    const read: Read = {
      ...regions,
      ...statesOf(root, held, problems),
      ...documentsOf(root['documents'], problems),
      ...topOf(root['top'], problems),
    };
    return problems.length > 0 ? { ok: false, reasons: problems } : { ok: true, layout: read };
  }
}

/** An object with no key this build does not know; undefined, and a problem, for anything else. */
function object(value: unknown, where: string, keys: readonly string[], problems: Problems): Record<string, unknown> | undefined {
  if (!isRecord(value)) {
    problems.push(`${where} is not an object`);
    return undefined;
  }
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  if (unknown !== undefined) {
    problems.push(`${where}: "${unknown}" is not a key this build understands`);
    return undefined;
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A list of panel ids, each a non-empty string once. */
function idsOf(value: unknown, where: string, problems: Problems): string[] | undefined {
  if (!Array.isArray(value)) {
    problems.push(`${where} is not a list`);
    return undefined;
  }
  const ids: string[] = [];
  for (const id of value) {
    if (typeof id !== 'string' || id === '') {
      problems.push(`${where} names a panel that is not an id`);
      return undefined;
    }
    if (ids.includes(id)) {
      problems.push(`${where} names "${id}" twice`);
      return undefined;
    }
    ids.push(id);
  }
  return ids;
}

/** The three regions, their panels registered and each in one region; `held` is every id read, for the states to be checked against. */
function regionsOf(root: Record<string, unknown>, panels: PanelSet, problems: Problems): { regions: Read; held: Set<string> } {
  const regions: Read = {};
  const held = new Set<string>();
  const placed = new Map<string, DockSide>();
  for (const side of SIDES) {
    const record = root[side] === undefined ? undefined : object(root[side], side, REGION_KEYS, problems);
    const size = record === undefined ? undefined : sizeOf(record['size'], side, problems);
    const list = record === undefined ? undefined : idsOf(record['panels'], `${side}.panels`, problems);
    for (const id of list ?? []) {
      held.add(id);
      if (!panels.has(id)) {
        problems.push(`${side}.panels: "${id}" is not a registered panel`);
      } else if (placed.has(id)) {
        problems.push(`${side}.panels: "${id}" is already in the ${placed.get(id)} region`);
      } else {
        placed.set(id, side);
      }
    }
    if (list !== undefined && size !== undefined) {
      regions[side] = { size, panels: list };
    }
  }
  return { regions, held };
}

/** A size the clamp table has room for: a finite number at or over the region's least. No upper limit is declared. */
function sizeOf(value: unknown, side: DockSide, problems: Problems): number | undefined {
  if (value === undefined) {
    problems.push(`${side} declares no size`);
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    problems.push(`${side}.size is not a number`);
    return undefined;
  }
  const [least, dock] = side === 'bottom' ? [CLAMP_TABLE.bottom.min, 'the bottom dock'] : [CLAMP_TABLE.side.min, 'a side dock'];
  if (value < least) {
    problems.push(`${side}.size is ${value}, under the ${least} px the clamp table draws ${dock} at`);
    return undefined;
  }
  return value;
}

/** Which panels are open and which of them folded to their header, and which regions are folded away. */
function statesOf(root: Record<string, unknown>, held: Set<string>, problems: Problems): Read {
  const open = root['open'] === undefined ? undefined : idsOf(root['open'], 'open', problems);
  for (const id of open ?? []) {
    if (!held.has(id)) {
      problems.push(`open: "${id}" is not a panel a region holds`);
    }
  }
  const shown = open === undefined ? held : new Set(open);
  const collapsed = root['collapsed'] === undefined ? undefined : idsOf(root['collapsed'], 'collapsed', problems);
  for (const id of collapsed ?? []) {
    if (!shown.has(id)) {
      problems.push(`collapsed: "${id}" is not an open panel`);
    }
  }
  const folded = foldedOf(root['folded'], problems);
  return {
    ...(open !== undefined ? { open } : {}),
    ...(collapsed !== undefined ? { collapsed } : {}),
    ...(folded !== undefined ? { folded } : {}),
  };
}

/** The regions folded away at first: each one of the three, once. */
function foldedOf(value: unknown, problems: Problems): DockSide[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    problems.push('folded is not a list');
    return undefined;
  }
  const folded: DockSide[] = [];
  for (const side of value) {
    if (!SIDES.includes(side as DockSide)) {
      problems.push(`folded: ${String(side)} is not a region`);
    } else if (!folded.includes(side as DockSide)) {
      folded.push(side as DockSide);
    }
  }
  return folded;
}

/** The columns the document area shows first. */
function documentsOf(value: unknown, problems: Problems): Read {
  if (value === undefined) {
    return {};
  }
  if (!Array.isArray(value)) {
    problems.push('documents is not a list of columns');
    return {};
  }
  const columns: LayoutColumn[] = [];
  for (const [at, column] of value.entries()) {
    const read = columnOf(column, at, problems);
    if (read !== undefined) {
      columns.push(read);
    }
  }
  return { documents: columns };
}

function columnOf(value: unknown, at: number, problems: Problems): LayoutColumn | undefined {
  const where = `documents[${at}]`;
  const record = object(value, where, COLUMN_KEYS, problems);
  if (record === undefined) {
    return undefined;
  }
  const tabs = tabsOf(record['tabs'], `${where}.tabs`, problems);
  const width = shareOf(record['width'], where, problems);
  return tabs !== undefined && width !== undefined ? { tabs, ...width } : undefined;
}

/** A column's share of the area in twelfths; absent is an equal share. */
function shareOf(value: unknown, where: string, problems: Problems): { width?: number } | undefined {
  if (value === undefined) {
    return {};
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    problems.push(`${where}.width is not a number over 0`);
    return undefined;
  }
  return { width: value };
}

/** A column's tabs: at least one, each once. */
function tabsOf(value: unknown, where: string, problems: Problems): LayoutTab[] | undefined {
  if (!Array.isArray(value) || value.length === 0) {
    problems.push(`${where} is not a list of at least one tab`);
    return undefined;
  }
  const tabs: LayoutTab[] = [];
  for (const [at, tab] of value.entries()) {
    // A tab is one of three forms (`layout-tab.ts`): a plugin document's, a vault file's, a diff's.
    const read = readTab(tab, `${where}[${at}]`, problems);
    if (read === undefined) {
      continue;
    }
    if (tabs.some((other) => tabName(other) === tabName(read))) {
      problems.push(`${where} names the tab ${tabName(read)} twice`);
      continue;
    }
    tabs.push(read);
  }
  return tabs;
}

/** The top strip: declared, or not. */
function topOf(value: unknown, problems: Problems): Read {
  if (value === undefined || value === false) {
    return {};
  }
  if (value !== true) {
    problems.push('top is not a boolean');
    return {};
  }
  return { top: true };
}
