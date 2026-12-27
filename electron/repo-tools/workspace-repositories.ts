/**
 * Where the repository tools' host resolves the open workspace (req-611, req-676): its repositories
 * on this device, each carrying its deny list (the built-in patterns plus the `deny:` of every workspace
 * that holds the folder) and the read point's right as the call's reader reads it: the open workspace decides *Private*
 * and *Deny* (ADR-0130), and lists of another one that cannot be read close what it holds. The list is built
 * here, in the main process, never in a plugin; an entry that is not a pattern is left out again by
 * `DenyList` (the built-in part holds whatever the file says).
 */
import { DenyList, PIA_ACCESS_INITIAL, denyUnreadable, foreignUnreadable, piaAccessOf, piaThrough, piaUnreadable, type PiaAccess } from '../../packages/workspace/src/index';
import type { RepoRef } from '../../shared/repo-tools';
import { denyListsOver, foreignRightsOf, piaAround, piaForReader, placedSources, shutFoldersOf, strictestInNotes, type AccessWorkspace } from '../../shared/vault-tools';
import type { WorkspaceState, WorkspaceView } from '../../shared/ipc-api';

/** What the resolver reads of the workspace manager. */
export interface WorkspaceReader {
  isEnabled(): boolean;
  state(): WorkspaceState;
}

/** Whether the repository `name`, or a folder in it, is on the *Private* list as the owner set it. */
function holdsPrivate(pia: PiaAccess, name: string): boolean {
  const prefix = `${name}/`.toLowerCase();
  return piaAccessOf(pia, name, '') === 'local' || Object.entries(pia.folders ?? {}).some(([key, state]) => state === 'local' && key.toLowerCase().startsWith(prefix));
}

/** A workspace as the read point takes it: its lists, and whether they could be read. */
const listsOf = (view: WorkspaceView): AccessWorkspace => ({
  ...(view.pia === undefined ? {} : { pia: view.pia }),
  active: view.active,
  ...(view.notes === undefined ? {} : { notes: view.notes }),
  sources: view.sources,
  ...(view.deny === undefined ? {} : { deny: view.deny }),
  ...(piaUnreadable(view.problems) ? { piaUnreadable: true as const } : {}),
  ...(denyUnreadable(view.problems) ? { denyUnreadable: true as const } : {}),
  ...(view.foreign === undefined ? {} : { foreign: view.foreign }),
  ...(foreignUnreadable(view.problems) ? { foreignUnreadable: true as const } : {}),
});

/**
 * The active workspace's repositories that exist here and are not being cloned; none outside workspaces. Each carries
 * the read point's right for a reader that may (`mayReadPrivate`) or may not read *Private*.
 */
export function workspaceRepositories(workspaces: WorkspaceReader, mayReadPrivate = false): RepoRef[] {
  const state = workspaces.isEnabled() ? workspaces.state() : null;
  // The notes folder may be no project: then it is not among them, and its lists count all the same.
  const views = state === null ? [] : [...state.workspaces, ...(state.notes?.notes === 'only' ? [state.notes] : [])];
  const active = views.find((view) => view.active);
  if (active === undefined) {
    return [];
  }
  const all = views.map(listsOf);
  const shut = shutFoldersOf(all);
  const foreign = foreignRightsOf(all) ?? {};
  const owned = active.pia ?? PIA_ACCESS_INITIAL;
  // Lists that cannot be read close every repository (ADR-0141), as the vault tools' read point does.
  const unreadable = piaUnreadable(active.problems) || denyUnreadable(active.problems);
  const placed = placedSources(active.sources);
  // A repository inside the main folder is also closed by a rule on its folder there.
  const through = (name: string, vaultId: string): PiaAccess => {
    const place = placed.find((source) => source.key === name);
    const around = piaAround(place === undefined ? owned : piaThrough(owned, placed, place), { place, vaultId }, shut);
    return strictestInNotes(around, { place, of: listsOf(active) }, all);
  };
  return active.sources
    .filter((source) => source.kind === 'repository' && source.exists && source.clone?.state !== 'cloning')
    .map((source) => ({
      name: source.name,
      vaultId: source.vaultId,
      root: source.path.replace(/\\/g, '/'),
      deny: new DenyList(active.deny ?? [], denyListsOver(all, source)),
      access: { source: source.name, pia: unreadable ? { default: 'none' } : piaForReader(through(source.name, source.vaultId), mayReadPrivate) },
      ...(holdsPrivate(through(source.name, source.vaultId), source.name) ? { private: true as const } : {}),
      ...(Object.prototype.hasOwnProperty.call(foreign, source.vaultId) ? { foreign: foreign[source.vaultId]! } : {}),
    }));
}
