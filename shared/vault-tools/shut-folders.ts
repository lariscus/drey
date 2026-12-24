/**
 * A workspace whose lists cannot be read is closed (ADR-0141), and so is every folder of it another workspace reaches:
 * the same folder under both, a folder of it inside another source, or a source inside it. The other workspace's own
 * rules hold everywhere else.
 */
import { PIA_MAIN_SOURCE, type PiaAccess } from '../../packages/workspace/src/pia-access';
import { applyMarkChanges, marksOnto, placeOf, sourceInside, type PlacedSource } from '../../packages/workspace/src/pia-places';
import type { AccessWorkspace } from './access';

/** The key a source has in `pia:`. */
export const ruleKeyOf = (source: { readonly name: string; readonly kind: string }): string => (source.kind === 'main' ? PIA_MAIN_SOURCE : source.name);

/** The sources with a folder on this device, as the marks are placed by (`pia-places.ts`). */
export function placedSources(sources: AccessWorkspace['sources']): PlacedSource[] {
  return sources.flatMap((source) => (source.path === undefined || source.path === '' ? [] : [{ key: ruleKeyOf(source), path: source.path, ...(source.real === undefined ? {} : { real: source.real }), ...(source.inner === undefined ? {} : { inner: source.inner }) }]));
}

/** The folders of the workspaces that cannot be read: by vault id, and by their places where they are known. */
export interface ShutFolders {
  readonly vaultIds: ReadonlySet<string>;
  readonly places: readonly PlacedSource[];
}

export function shutFoldersOf(workspaces: readonly AccessWorkspace[]): ShutFolders {
  const sources = workspaces.filter((workspace) => workspace.piaUnreadable === true || workspace.denyUnreadable === true).flatMap((workspace) => workspace.sources);
  const places = sources.flatMap((source) => [source.path, source.real, ...Object.values(source.inner ?? {})].filter((place): place is string => place !== undefined && place !== ''));
  return { vaultIds: new Set(sources.map((source) => source.vaultId)), places: places.map((path) => ({ key: '', path })) };
}

/** `pia` for one source, with what lies in a shut folder closed whatever rule stands there. */
export function piaAround(pia: PiaAccess, source: { readonly place: PlacedSource | undefined; readonly vaultId: string }, shut: ShutFolders): PiaAccess {
  const { place } = source;
  const holds = (folder: PlacedSource): boolean => place !== undefined && sourceInside(place, [folder.path]) !== null;
  if (shut.vaultIds.has(source.vaultId) || shut.places.some(holds)) {
    return { default: 'none' };
  }
  const inside = place === undefined ? [] : shut.places.filter((folder) => placeOf([place], folder.path) !== null);
  return inside.reduce((lists, folder) => applyMarkChanges(lists, marksOnto(lists, [place!], { marks: [{ list: 'sources', key: folder.key, rel: '', state: 'none' }] }, folder.path)), pia);
}
