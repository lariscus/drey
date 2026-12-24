/**
 * SDK 1.222: a plugin closes documents and folders to tools (`DocumentRoute.closedToTools`) without owning their
 * saves. Asked for the path as named and for the place it really lands on, links followed. The owner's own saves,
 * renames and deletes do not come through here.
 */
import { cleanPath } from './paths';
import { NO_VAULT, type ToolVault } from './types';
import { nearestRealPlace } from './write-place';

/** The refusal of changing `path` in `vaultId`, at `absolutePath` on disk; null: nothing closes it. */
export type ClosedToTools = (vaultId: string, path: string, absolutePath: string) => string | null;

export async function closedRefusal(vault: Pick<ToolVault, 'listVaults' | 'realPath' | 'entryExists'>, closed: ClosedToTools, vaultId: string, path: string): Promise<string | null> {
  const root = vaultId === NO_VAULT ? undefined : vault.listVaults().find((entry) => entry.id === vaultId)?.path;
  if (root === undefined) {
    return null;
  }
  const ask = (rel: string): string | null => closed(vaultId, rel, `${root.replace(/[\\/]+$/, '')}/${rel}`);
  const named = cleanPath(path);
  const refused = ask(named);
  if (refused !== null) {
    return refused;
  }
  const place = await nearestRealPlace(named, (rel) => vault.realPath(rel, vaultId), { present: (rel) => vault.entryExists(rel, vaultId) });
  return place.kind === 'at' && place.path !== named ? ask(place.path) : null;
}
