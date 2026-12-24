import type { WorkspaceView } from '../../../shared/ipc-api';

export const SESSION_KEY = 'drey.session';

/** What the window keeps per workspace, `<base>:<id>`; an id is lower-case letters, digits and `-` (`mintWorkspaceId`). */
const KEPT = /^(drey\.(?:session|dock|views\.saved)):([a-z0-9-]+)/;

/** The list of open tabs of the plain vaults or of a workspace; not the copies of damaged ones, nor the released backups. */
const LIST = /^drey\.session(?::[a-z0-9-]+)?$/;

/** Every copy of unsaved text a stored list names, damaged or not. */
export function backupsNamedIn(raw: string): string[] {
  return [...new Set([...raw.matchAll(/"backupId"\s*:\s*"([^"\\]+)"/g)].map((found) => found[1]!))];
}

/** The copies of unsaved text that a stored list names, those under the keys `own` excepted: they are not theirs. */
export function copiesNamedOutside(...own: readonly string[]): ReadonlySet<string> {
  const lists = Object.keys(localStorage).filter((key) => LIST.test(key) && !own.includes(key));
  return new Set(lists.flatMap((key) => backupsNamedIn(localStorage.getItem(key) ?? '')));
}

/** The workspaces something is kept of here, those removed from the list included. */
export function usedWorkspaceIds(): string[] {
  return [...new Set(Object.keys(localStorage).flatMap((key) => KEPT.exec(key)?.[2] ?? []))];
}

/** What is kept of workspace `from` becomes that of `to`. False, and nothing is moved, when `to` has something of its own. */
export function moveKept(from: string, to: string): boolean {
  if (usedWorkspaceIds().includes(to)) {
    return false;
  }
  for (const key of Object.keys(localStorage)) {
    const [, base, id] = KEPT.exec(key) ?? [];
    if (id === from && key === `${base}:${id}`) {
      localStorage.setItem(`${base}:${to}`, localStorage.getItem(key)!);
      localStorage.removeItem(key);
    }
  }
  return true;
}

/** The workspaces that have another id in `next`: the same main folder, and neither id in both lists. */
export function renamedIds(before: readonly WorkspaceView[], next: readonly WorkspaceView[]): [from: string, to: string][] {
  const has = (list: readonly WorkspaceView[], id: string): boolean => list.some((w) => w.id === id);
  return before
    .filter((w) => !has(next, w.id))
    .flatMap((w) => next.filter((n) => n.mainFolder === w.mainFolder && !has(before, n.id)).map((n): [string, string] => [w.id, n.id]));
}

/**
 * The first layout of a workspace that has none of its own: a copy of the one under `shared`, where every workspace
 * kept it before and plain vaults still do. `adapt` changes what the copy takes along. The shared one stays, for the
 * next workspace that has none.
 */
export function startFromShared(key: string, shared: string, adapt: (raw: string) => string): void {
  try {
    const raw = key === shared || localStorage.getItem(key) !== null ? null : localStorage.getItem(shared);
    if (raw !== null) {
      localStorage.setItem(key, adapt(raw));
    }
  } catch {
    // Storage full or the shared layout damaged: nothing is copied, and the next start tries again.
  }
}

/** The device's first workspace takes the open tabs of the plain vaults over; those keep them when it has a list already or none can be stored. */
export function takeShared(key: string): void {
  const had = localStorage.getItem(key) !== null;
  startFromShared(key, SESSION_KEY, (raw) => raw);
  if (!had && localStorage.getItem(key) !== null) {
    localStorage.removeItem(SESSION_KEY);
  }
}

/** The vaults that only the open workspace holds: a tab of one of them was opened in this workspace and in no other. */
export function vaultsOfOpenAlone(workspaces: readonly WorkspaceView[]): ReadonlySet<string> {
  const vaults = (open: boolean): string[] => workspaces.filter((w) => w.active === open).flatMap((w) => w.sources.map((s) => s.vaultId));
  const elsewhere = new Set(vaults(false));
  return new Set(vaults(true).filter((id) => !elsewhere.has(id)));
}
