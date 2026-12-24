import { RAIL_ITEM_PITCH } from './rail-layout';

/** What the list of workspaces takes around its tiles: 8 px above, 2 px of padding twice, and the two arrows' 16 px each. */
export const WORKSPACE_LIST_FRAME = 8 + 4 + 32;

/** The room kept free below the list, down to what follows it. */
export const WORKSPACE_LIST_GAP = 8;

/** The height the list takes with `count` tiles in view, its gap included; nothing for no workspace. */
export function workspaceListHeight(count: number): number {
  return count === 0 ? 0 : WORKSPACE_LIST_FRAME + count * RAIL_ITEM_PITCH - 4 + WORKSPACE_LIST_GAP;
}

/** How many whole tiles of `count` stand in `room` px; one always, so the open workspace stays reachable. */
export function tilesIn(count: number, room: number): number {
  const fitting = Math.floor((room - workspaceListHeight(1)) / RAIL_ITEM_PITCH) + 1;
  return Math.max(Math.min(count, 1), Math.min(count, fitting));
}

/** The first tile in view, kept so that no place stays empty below the last one. */
export function clampFirst(first: number, count: number, visible: number): number {
  return Math.max(0, Math.min(first, count - visible));
}

/** The first tile in view after the list moved just far enough to show tile `at`. */
export function revealTile(at: number, first: number, visible: number): number {
  return at < first ? at : at >= first + visible ? at - visible + 1 : first;
}

/** The wheel turned: whole tiles, one per notch. A touchpad's small steps add up to a tile's height. */
export function wheelSteps(deltaY: number, rest: number): { readonly tiles: number; readonly rest: number } {
  const NOTCH = 60;
  if (Math.abs(deltaY) >= NOTCH) {
    return { tiles: Math.sign(deltaY), rest: 0 };
  }
  const sum = rest + deltaY;
  const tiles = Math.trunc(sum / RAIL_ITEM_PITCH);
  return { tiles, rest: sum - tiles * RAIL_ITEM_PITCH };
}
