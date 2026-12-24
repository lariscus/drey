/**
 * The workspaces' *Never read* lists (`deny:`) as the read point carries them: every reader's access holds them, so
 * the note tools of the Assistant, of Pia and of the programs on Drey's MCP server refuse the same files as the
 * repository tools and the crew. A folder several workspaces hold (the same one, one around it, one inside it) keeps
 * the list of each, read from the root it was written for.
 */
import { DenyList, type PlacedDeny } from '../../packages/workspace/src/deny/deny-list';
import { ReadGate } from '../../packages/workspace/src/deny/read-gate';
import { relativeInside } from '../../packages/workspace/src/pia-places';
import type { AccessWorkspace, VaultAccess } from './access';

/** The lists per vault id; undefined when no workspace adds one. */
export type NeverRead = Readonly<Record<string, readonly PlacedDeny[]>>;

type Source = AccessWorkspace['sources'][number];

const placesOf = (source: Source): string[] => [source.path, source.real].filter((place): place is string => place !== undefined && place !== '');

/** How the folder at `outer` holds the one at `inner`: the same folder, around it or inside it; none when it does not. */
function placeIn(outer: string, inner: string): Pick<PlacedDeny, 'at' | 'within'>[] {
  const [at, within] = [relativeInside(outer, inner), relativeInside(inner, outer)];
  if (at === null && within === null) {
    return [];
  }
  return [at === '' || within === '' ? {} : at !== null ? { at } : { within: within! }];
}

/** Every way the folder `list` (a workspace's source) holds `source`: by its path and by where that really lies. */
function placesIn(list: Source, source: Source): Pick<PlacedDeny, 'at' | 'within'>[] {
  const same = list.vaultId !== '' && list.vaultId === source.vaultId ? [{}] : [];
  return [...same, ...placesOf(list).flatMap((outer) => placesOf(source).flatMap((inner) => placeIn(outer, inner)))];
}

/** Every workspace's list that reaches `source`, each once per way it does. */
export function denyListsOver(workspaces: readonly Pick<AccessWorkspace, 'deny' | 'sources'>[], source: Source): readonly PlacedDeny[] {
  const lists = new Map<string, PlacedDeny>();
  for (const { deny, sources } of workspaces) {
    for (const place of deny === undefined || deny.length === 0 ? [] : sources.flatMap((one) => placesIn(one, source))) {
      add(lists, { deny: deny!, ...place });
    }
  }
  return [...lists.values()];
}

const add = (lists: Map<string, PlacedDeny>, list: PlacedDeny): void => void lists.set(JSON.stringify(list), list);

export function neverReadOf(workspaces: readonly AccessWorkspace[]): NeverRead | undefined {
  const byVault = new Map<string, Map<string, PlacedDeny>>();
  for (const source of workspaces.flatMap((workspace) => workspace.sources).filter(({ vaultId }) => vaultId !== '')) {
    const lists = byVault.get(source.vaultId) ?? new Map<string, PlacedDeny>();
    denyListsOver(workspaces, source).forEach((list) => add(lists, list));
    byVault.set(source.vaultId, lists);
  }
  const lists = [...byVault].filter(([, over]) => over.size > 0).map(([vaultId, over]) => [vaultId, [...over.values()]] as const);
  return lists.length === 0 ? undefined : Object.fromEntries(lists);
}

/** The lists read once for all the paths they are asked about: a listing asks for thousands. */
const gates = new WeakMap<object, ReadGate>();

function gateOf(lists: readonly PlacedDeny[]): ReadGate {
  const known = gates.get(lists);
  if (known !== undefined) {
    return known;
  }
  const gate = ReadGate.over(new DenyList([], lists));
  gates.set(lists, gate);
  return gate;
}

const refuses = (gate: ReadGate, path: string): boolean => gate.runRefusal(path)?.kind === 'workspace';

/** Whether a *Never read* list the access carries denies `path` of `vaultId`. */
export function neverReadBy(access: VaultAccess | undefined, vaultId: string, path: string): boolean {
  const all = access?.neverRead;
  const lists = all !== undefined && Object.prototype.hasOwnProperty.call(all, vaultId) ? all[vaultId]! : [];
  return lists.length > 0 && refuses(gateOf(lists), path);
}

/** The refusal of such a file, to the model. */
export function neverReadRefusal(path: string): string {
  return `Error: ${path} is on the workspace's Never read list and is never read.`;
}
