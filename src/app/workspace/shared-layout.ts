import type { WorkspaceView } from '../../../shared/ipc-api';

export const SESSION_KEY = 'drey.session';

/** What the window keeps per workspace, `<base>:<id>`; an id is lower-case letters, digits and `-` (`mintWorkspaceId`). */
const KEPT = /^(drey\.(?:session|dock|views\.saved)):([a-z0-9-]+)/;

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

/** The vaults that only the open workspace holds: a tab of one of them was opened in this workspace and in no other. */
export function vaultsOfOpenAlone(workspaces: readonly WorkspaceView[]): ReadonlySet<string> {
  const vaults = (open: boolean): string[] => workspaces.filter((w) => w.active === open).flatMap((w) => w.sources.map((s) => s.vaultId));
  const elsewhere = new Set(vaults(false));
  return new Set(vaults(true).filter((id) => !elsewhere.has(id)));
}
