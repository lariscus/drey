/**
 * The read point's answer over folders (ADR-0130, ADR-0141), for a reader that has no workspace of its own: an agent of
 * the crew, whose run may touch the folders of several workspaces, and the owner's paired device, which is shown a
 * ticket of any of them. For both the lists of all workspaces are added up: what one closes is closed, and everything
 * inside it. A reader inside a workspace asks `vaultAccessOf` instead, where the active workspace decides.
 *
 * The folders are named as written; the reader resolves links on the way to its own folders and compares.
 */
import { DenyList } from '../../packages/workspace/src/deny/deny-list';
import { isPrivateRule, PIA_ACCESS_INITIAL, PIA_MAIN_SOURCE, piaFolderPath, piaSourceRule } from '../../packages/workspace/src/pia-access';
import { decideAccess, isClosed, vaultAccessOf, type AccessWorkspace } from './access';
import { recordFolders, storeRecords, type RecordPlaces } from './conversation-record';

/** `agent`: a model without the owner's trust, so *Private* is closed as *Deny* is. `owner`: his paired device, *Private* open, *Deny* closed. */
export type FolderReader = 'agent' | 'owner';

/** A folder of a workspace: `folder` inside the source at `root` ('' = the whole source). */
export interface RuledFolder {
  readonly workspace: string;
  readonly root: string;
  /** Where `root` really lies, when a link leads there. */
  readonly real?: string;
  readonly folder: string;
  /** Where links on the way to it, or in it, lead. */
  readonly leadsTo?: readonly string[];
}

/** The *Never read* patterns of one workspace over one of its sources. */
export interface NeverReadFolder {
  readonly workspace: string;
  readonly root: string;
  readonly real?: string;
  readonly patterns: readonly string[];
}

/** A workspace whose lists could not be read: its folders are closed to every reader. */
export interface UnreadLists {
  readonly id: string;
  readonly name: string;
  /** Why, and what helps; absent = an entry of the workspace file does not read. */
  readonly reason?: string;
  /** Which list it is: the marks of the folders, the *Never read* patterns. */
  readonly marks: boolean;
  readonly neverRead: boolean;
  /** Its folders, and where links in them lead. */
  readonly folders: readonly string[];
}

export interface FolderAccess {
  /**
   * What the reader may not read, each with the workspace that closes it. For an agent the conversation records are among
   * them: all of them while any folder is *Private* or may be, else those of a workspace that cannot be checked now.
   */
  readonly closed: readonly RuledFolder[];
  /** Folders with a mark of their own, whatever it says: they must not be moved by who cannot write the lists. */
  readonly marked: readonly RuledFolder[];
  readonly neverRead: readonly NeverReadFolder[];
  readonly unread: readonly UnreadLists[];
  /** The first workspace with a *Private* folder, or one that may have it: any conversation record may quote it. Set for an agent only. */
  readonly privateIn?: string;
}

/** What the answer is made from: a workspace with its lists as `ctx.vault.listWorkspaces` and Drey Service hold it. */
export interface FolderWorkspace extends AccessWorkspace, RecordPlaces {
  readonly id: string;
  readonly name: string;
  readonly listsProblem?: string;
  /** The marks could not be checked, but these are the ones read last (`RuledWorkspace.marksLastSent`): no *Private* folder is missing in them. */
  readonly marksLastSent?: true;
}

type Source = FolderWorkspace['sources'][number] & { readonly path: string };

const placedOf = (workspace: FolderWorkspace): Source[] => workspace.sources.filter((source): source is Source => source.path !== undefined && source.path !== '');
const keyOf = (source: Source): string => (source.kind === 'main' ? PIA_MAIN_SOURCE : source.name);
const at = (workspace: FolderWorkspace, source: Pick<Source, 'path' | 'real'>, folder: string, leadsTo: readonly string[] = []): RuledFolder => ({
  workspace: workspace.name,
  root: source.path,
  ...(source.real === undefined ? {} : { real: source.real }),
  folder,
  ...(leadsTo.length === 0 ? {} : { leadsTo }),
});

const linkOf = (source: Source, folder: string): readonly string[] => {
  const real = source.inner?.[folder.toLowerCase()];
  return real === undefined ? [] : [real];
};

/** The folders of `source` that carry a rule, relative to it. */
function ruledIn(workspace: FolderWorkspace, source: Source): string[] {
  const under = `${keyOf(source)}/`.toLowerCase();
  const folders = Object.keys(workspace.pia?.folders ?? {}).filter((key) => key.toLowerCase().startsWith(under)).map((key) => piaFolderPath(key.slice(under.length)));
  return [...new Set(folders)].filter((folder) => folder !== '').sort();
}

function closedOf(workspace: FolderWorkspace, reader: FolderReader): RuledFolder[] {
  const placed = placedOf(workspace);
  // One workspace alone, each source by its place in the list: which vault id two workspaces share does not matter here.
  const alone = { ...workspace, active: true, sources: placed.map(({ name, kind }, i) => ({ name, kind, vaultId: `${i}` })) };
  const access = vaultAccessOf([alone], reader === 'owner');
  const closed = (i: number, folder: string): boolean => isClosed(decideAccess(access, `${i}`, folder));
  return placed.flatMap((source, i) =>
    closed(i, '')
      ? [at(workspace, source, '', Object.values(source.inner ?? {}))]
      : ruledIn(workspace, source).filter((folder) => closed(i, folder)).map((folder) => at(workspace, source, folder, linkOf(source, folder))),
  );
}

function markedOf(workspace: FolderWorkspace): RuledFolder[] {
  return placedOf(workspace).flatMap((source) => [
    ...(piaSourceRule(workspace.pia, keyOf(source)) === undefined ? [] : [at(workspace, source, '')]),
    ...ruledIn(workspace, source).map((folder) => at(workspace, source, folder, linkOf(source, folder))),
  ]);
}

/** The folders where conversations lie in plain text (`conversation-record.ts`), closed by the workspace `because`. */
function recordsOf(workspace: FolderWorkspace, because: string): RuledFolder[] {
  const vaults = placedOf(workspace).filter((source) => source.kind === 'main' || source.vaultId !== '');
  return [
    ...vaults.flatMap((source) => recordFolders(workspace, source.kind === 'main').map((folder) => ({ ...at(workspace, source, folder), workspace: because }))),
    ...storeRecords(workspace).map((place) => ({ workspace: because, ...place })),
  ];
}

function neverReadIn(workspace: FolderWorkspace): NeverReadFolder[] {
  const patterns = new DenyList(workspace.deny ?? []).added;
  return patterns.length === 0
    ? []
    : placedOf(workspace).map((source) => ({ workspace: workspace.name, root: source.path, ...(source.real === undefined ? {} : { real: source.real }), patterns }));
}

function unreadOf(workspace: FolderWorkspace): UnreadLists[] {
  const marks = workspace.piaUnreadable === true;
  const neverRead = workspace.denyUnreadable === true || new DenyList(workspace.deny ?? []).problems.length > 0;
  if (!marks && !neverRead) {
    return [];
  }
  const { id, name, listsProblem } = workspace;
  return [{ id, name, ...(listsProblem === undefined ? {} : { reason: listsProblem }), marks, neverRead, folders: [...new Set(placedOf(workspace).flatMap((source) => [source.path, ...(source.real === undefined ? [] : [source.real]), ...Object.values(source.inner ?? {})]))] }];
}

/** Whether a folder of `workspace` is *Private*, or a rule nobody could read may have said so (as `vaultAccessOf` takes it). */
const mayHoldPrivate = ({ pia, piaUnreadable, marksLastSent }: FolderWorkspace): boolean => isPrivateRule(pia ?? PIA_ACCESS_INITIAL) || (piaUnreadable === true && marksLastSent !== true);

/**
 * Whose rule closes the records of `workspace`. One that may hold a *Private* folder closes them all. One that only
 * cannot be checked now, because its drive is away, is judged by its last lists; without a *Private* folder in them it
 * closes its own records, not those of the others.
 */
function recordsClosedBy(workspace: FolderWorkspace, privateIn: string | undefined): string | undefined {
  return mayHoldPrivate(workspace) || (privateIn === undefined && workspace.piaUnreadable === true) ? workspace.name : privateIn;
}

/** What `reader` may read of the folders of every workspace, the lists of all added up. Without workspaces nothing is closed. */
export function folderAccessOf(workspaces: readonly FolderWorkspace[], reader: FolderReader): FolderAccess {
  const agent = reader === 'agent';
  const privateIn = agent ? workspaces.find(mayHoldPrivate)?.name : undefined;
  const records = (workspace: FolderWorkspace): RuledFolder[] => {
    const because = agent ? recordsClosedBy(workspace, privateIn) : undefined;
    return because === undefined ? [] : recordsOf(workspace, because);
  };
  return {
    closed: workspaces.flatMap((workspace) => [...closedOf(workspace, reader), ...records(workspace)]),
    marked: workspaces.flatMap(markedOf),
    neverRead: workspaces.flatMap(neverReadIn),
    unread: workspaces.flatMap(unreadOf),
    ...(privateIn === undefined ? {} : { privateIn }),
  };
}
