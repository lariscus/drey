import type { WorkspaceSourceView } from '../../../shared/ipc-api';
import { PIA_MAIN_SOURCE } from '../../../packages/workspace/src/pia-access';

/** The key a source's rule sits under (req-814): `main` for the main folder, the folder's name for any other. */
export function piaSourceKey(source: Pick<WorkspaceSourceView, 'kind' | 'name'>): string {
  return source.kind === 'main' ? PIA_MAIN_SOURCE : source.name;
}

/**
 * A picked folder as a rule names it (req-814): a folder inside a source as `main/journal`, `drey/private` —
 * with the case the folder has on the disk — and a source's own root as the source's key, `main` or its name
 * (req-820: the lists have no row per source, so the root goes on a list as the source). Null when it cannot be
 * one: it lies in no source of the workspace that is on this device.
 *
 * A folder in two sources — one lies inside the other — is named by the one deeper in, the nearest: its rule
 * is the one the gate looks for when a tool reads the folder through that source.
 */
export function piaRuleKeyFor(picked: string, sources: readonly Pick<WorkspaceSourceView, 'kind' | 'name' | 'path' | 'exists'>[]): string | null {
  const plain = (folder: string): string => folder.replace(/\\/g, '/').replace(/\/+$/, '');
  const target = plain(picked).toLowerCase();
  const roots = sources
    .filter((source) => source.exists)
    .map((source) => ({ source, root: plain(source.path) }))
    .filter(({ root }) => root.toLowerCase() === target || target.startsWith(`${root.toLowerCase()}/`))
    .sort((a, b) => b.root.length - a.root.length);
  const nearest = roots[0];
  if (nearest === undefined) {
    return null;
  }
  const inside = plain(picked).slice(nearest.root.length).replace(/^\//, '');
  return inside === '' ? piaSourceKey(nearest.source) : `${piaSourceKey(nearest.source)}/${inside}`;
}
