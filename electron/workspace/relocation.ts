import * as path from 'node:path';
import { PIA_ACCESS_INITIAL, PIA_MAIN_SOURCE, denyUnreadable, foreignKeysOf, marksOf, piaThrough, piaUnreadable, relativeInside, type PiaAccess, type PlacedSource } from '../../packages/workspace/src/index';
import { compileGlob } from '../../packages/workspace/src/deny/glob-match';
import { applyMarkChanges, placesOf, withinAll, type MarkChange } from '../../packages/workspace/src/pia-places';
import type { WorkspaceSourceView, WorkspaceView } from '../../shared/ipc/workspace';
import { decideAccess, neverReadBy, vaultAccessOf, type AccessDecision, type AccessWorkspace } from '../../shared/vault-tools';
import { folderStands, placedOf } from './access-lists';
import { readCatalog, readEntry, type CatalogEntry, type CatalogRead } from './workspace-catalog';
import { folderKey, type WorkspaceConfigFile } from './workspace-config-file';

/**
 * Folders known at one place are known at another one from now on. What closed them there comes along, so no folder is
 * more open afterwards; where that cannot be ensured, the plan is refused and nothing was written.
 */

/** The access lists of one workspace's file as they have to stand before the new places count. */
export interface ListsAlong {
  readonly entry: CatalogEntry;
  readonly pia: PiaAccess;
  /** The marks for text from others, as rules (`marksOf`). */
  readonly foreign: PiaAccess;
}

/** Further changes of one workspace's rules. */
export interface AlsoChanged {
  readonly pia: readonly MarkChange[];
  readonly foreign: readonly MarkChange[];
}

/** A folder would be read by someone it was closed to before. */
export class MoreOpenError extends Error {
  constructor(
    readonly source: string,
    readonly workspace: string,
  ) {
    super(`"${source}" was closed in the workspace "${workspace}" by the place it lay in, and that does not come along.`);
  }
}

const keyOf = (source: WorkspaceSourceView): string => (source.kind === 'main' ? PIA_MAIN_SOURCE : source.name);

/** What `next` needs written, `also` being further changes by workspace id. Throws {@link MoreOpenError}. */
export function planRelocation(now: CatalogRead, next: WorkspaceConfigFile, also: ReadonlyMap<string, AlsoChanged> = new Map()): ListsAlong[] {
  const entries = next.workspaces.map((device, i) => readEntry(device, now.entries[i]));
  const there = readCatalog(next, entries).views;
  const along = entries.map((entry, i): ListsAlong => {
    const places = new Map(there[i]!.sources.map((source) => [keyOf(source), source.path]));
    const placed = placedOf(now.views[i]!);
    const more = also.get(now.views[i]!.id);
    const pia = listsAlong(entry.definition.pia ?? PIA_ACCESS_INITIAL, placed, places);
    const foreign = listsAlong(marksOf(entry.definition.foreign), placed, places);
    return { entry, pia: applyMarkChanges(pia, more?.pia ?? []), foreign: applyMarkChanges(foreign, more?.foreign ?? []) };
  });
  const after = readCatalog(next, along.map(({ entry, pia }) => ({ ...entry, definition: { ...entry.definition, pia } }))).views;
  // The old places, judged by the lists as they stand: a file that was out of reach until now closed everything.
  const before = now.views.map((view, i) => ({ ...view, pia: entries[i]!.definition.pia ?? PIA_ACCESS_INITIAL, deny: entries[i]!.definition.deny ?? [], problems: entries[i]!.problems }));
  assertNoneMoreOpen(before, after);
  return along.filter(({ entry, pia, foreign }) => JSON.stringify(pia) !== JSON.stringify(entry.definition.pia ?? PIA_ACCESS_INITIAL) || JSON.stringify(foreignKeysOf(foreign)) !== JSON.stringify(entry.definition.foreign ?? []));
}

/** What closed a source through another one it no longer lies in (or that no longer lies in it) becomes a rule of its own. */
function listsAlong(pia: PiaAccess, placed: readonly PlacedSource[], places: ReadonlyMap<string, string>): PiaAccess {
  const at = (source: PlacedSource): string => places.get(source.key) ?? source.path;
  const stays = (source: PlacedSource): boolean => folderKey(source.path) === folderKey(at(source));
  const together = (a: PlacedSource, b: PlacedSource): boolean => {
    const was = relationOf(a.path, b.path);
    return (stays(a) && stays(b)) || (was !== null && was === relationOf(at(a), at(b)));
  };
  return placed.reduce((lists, source) => piaThrough(lists, placed.filter((other) => other === source || !together(other, source)), source), pia);
}

/** How two folders lie to each other, when one lies in the other. */
function relationOf(a: string, b: string): string | null {
  const [inA, inB] = [relativeInside(a, b), relativeInside(b, a)];
  return inA !== null ? `>${inA.toLowerCase()}` : inB !== null ? `<${inB.toLowerCase()}` : null;
}

const RANK: Readonly<Record<AccessDecision, number>> = { open: 0, local: 1, none: 2 };

function assertNoneMoreOpen(before: readonly WorkspaceView[], after: readonly WorkspaceView[]): void {
  before.forEach((view, i) => {
    // Each workspace is the open one at some time, and then its lists decide.
    const was = closedness(before, i);
    const is = closedness(after, i);
    for (const source of view.sources) {
      const same = after[i]!.sources.find((other) => keyOf(other) === keyOf(source));
      if (same === undefined) {
        continue;
      }
      const opened = was.closed(source.vaultId).some((folder) => is.of(same.vaultId, folder) < was.of(source.vaultId, folder) && (folder === '' || folderStands(path.join(same.path, folder))));
      if (opened || (is.of(same.vaultId, '') < RANK.none && neverReadStaysBehind(before, source, same))) {
        throw new MoreOpenError(source.name, view.name);
      }
    }
  });
}

interface Closedness {
  /** How closed a folder of a vault is to a reader without any right of its own. */
  of(vaultId: string, folder: string): number;
  /** The folders of a vault that may be closed: itself, and those with a rule, in whatever case the rule is kept. */
  closed(vaultId: string): readonly string[];
}

function closedness(views: readonly WorkspaceView[], open: number): Closedness {
  const access = vaultAccessOf(views.map((view, i): AccessWorkspace => ({ active: i === open, ...(view.notes === undefined ? {} : { notes: view.notes }), pia: view.pia, deny: view.deny, sources: view.sources, ...(piaUnreadable(view.problems) ? { piaUnreadable: true } : {}), ...(denyUnreadable(view.problems) ? { denyUnreadable: true } : {}) })), false);
  return {
    of: (vaultId, folder) => {
      const file = path.posix.join(folder, 'any.md');
      return neverReadBy(access, vaultId, file) ? RANK.none : RANK[decideAccess(access, vaultId, file) ?? 'open'];
    },
    closed: (vaultId) => {
      const right = access?.vaults[vaultId];
      const under = `${right?.source ?? ''}/`.toLowerCase();
      return ['', ...Object.keys(right?.pia.folders ?? {}).filter((key) => key.toLowerCase().startsWith(under)).map((key) => key.slice(under.length))];
    },
  };
}

const namesOf = (source: WorkspaceSourceView): readonly string[] => placesOf({ ...source, key: keyOf(source) });

/** Whether a *Never read* entry names something in `was` by the way to it from a source around it, which it no longer lies in. */
function neverReadStaysBehind(views: readonly WorkspaceView[], was: WorkspaceSourceView, is: WorkspaceSourceView): boolean {
  if (folderKey(was.path) === folderKey(is.path)) {
    return false;
  }
  return views.some((view) => view.sources.some((outer) => {
    // Either folder may be known by a link, a drive letter of its own or a short name.
    const ways = (source: WorkspaceSourceView): string[] => withinAll(namesOf(outer), namesOf(source)).map((way) => way.toLowerCase());
    const now = ways(is);
    return ways(was).some((way) => way !== '' && !now.includes(way) && (view.deny ?? []).some((pattern) => leadsInto(pattern, way.split('/'))));
  }));
}

/** Whether a pattern written from the root of a folder can match something in the folder `inside` it. */
function leadsInto(pattern: string, inside: readonly string[]): boolean {
  const parts = pattern.replace(/\\/g, '/').replace(/^\/|\/$/g, '').split('/');
  const fixed = parts.slice(0, parts.includes('**') ? parts.indexOf('**') : parts.length).slice(0, inside.length);
  return fixed.length > 0 && pattern.replace(/\/$/, '').includes('/') && compileGlob(`/${fixed.join('/')}`)(inside);
}
