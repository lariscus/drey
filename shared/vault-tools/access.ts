/**
 * The one read point (ADR-0141, owner 2026-12-21; before it req-817, ADR-0130, ADR-0138): who may
 * read a folder of a workspace, decided by two rules and nothing else.
 *
 * 1. A folder on the *Private* list is read only by a connection the owner marked *May read private folders* —
 *    which connection that is comes from the running request ({@link readsPrivate}), never from Settings.
 * 2. A folder on the *Deny* list (and a secret file, the read deny list's `shared/read-deny`) is read by nobody.
 *
 * Everything else is read. The *On request* level and its ask card are gone: a folder on no list, and a rule
 * written `ask` before, reads as {@link UNLISTED_READS_AS}. Every reader builds its {@link VaultAccess} here
 * ({@link vaultAccessOf}); `ToolScope` enforces it for the vault and repository tools, and the other doors —
 * attachments, OCR, her journal, crew runs, Drey's MCP server, the phone's notes — ask {@link decideAccess}.
 *
 * No workspace, no gate (the owner's decision 7 of req-814). Once there are workspaces every vault of the device is a
 * source of one, so an id none of them names is a stale one, of a folder that may be closed: nobody reads by it.
 */
import {
  PIA_ACCESS_INITIAL,
  PIA_MAIN_SOURCE,
  isPrivateRule,
  piaAccessOf,
  piaFolderPath,
  type PiaAccess,
  type PiaAccessState,
} from '../../packages/workspace/src/pia-access';
import { piaThrough, type PlacedSource } from '../../packages/workspace/src/pia-places';
import { shutFoldersOf, piaAround, placedSources, ruleKeyOf } from './shut-folders';
import { CLOUD_MODEL_ID } from '../config/local-endpoint';
import { foreignRightsOf } from './foreign';
import { neverReadOf, type NeverRead } from './never-read';
import { strictestInNotes } from './notes-region';

/**
 * What the read point answers for one path: `open` read, `none` refused for good (*Deny*), `local` refused for good
 * for this reader — a *Private* folder and a connection without the owner's flag.
 */
export type AccessDecision = 'open' | 'none' | 'local';

/**
 * ADR-0141: what a folder on no list — and a rule a workspace file still writes `ask` (the
 * former *On request*) — reads as, for every reader.
 */
export const UNLISTED_READS_AS: AccessDecision = 'open';

/** A decision that is refused: *Deny*, and *Private* for a reader without the flag. */
export function isClosed(decision: AccessDecision | null): boolean {
  return decision === 'none' || decision === 'local';
}

/** The right one vault answers to: the key its source has in `pia:` (`main` for the main folder) and its workspace's right. */
export interface VaultRight {
  readonly source: string;
  readonly pia: PiaAccess;
}

/** What one call carries of the right (`VaultCallOptions.access`). */
export interface VaultAccess {
  /** Per vault id: the right as this reader reads it. */
  readonly vaults: Readonly<Record<string, VaultRight>>;
  /**
   * The rights as the owner set them, present only while a rule is *Private* or lists cannot be read: where a read that was let through
   * came from a *Private* folder ({@link fromPrivate}), and where a link leads into one ({@link linkIntoPrivate}).
   */
  readonly privateRights?: Readonly<Record<string, VaultRight>>;
  /** Per vault id the folders that hold text from others (`foreign.ts`): they close nothing, a read there is remembered. Absent = none. */
  readonly foreign?: Readonly<Record<string, VaultRight>>;
  /** Rule 1's reader: the running request's connection may read *Private* ({@link readsPrivate}). */
  readonly readsPrivate?: true;
  /** The *Never read* patterns per vault id (`never-read.ts`); absent = no workspace adds one. */
  readonly neverRead?: NeverRead;
  /** Per vault id: folders with a rule of their own in a program that cannot write the lists (a crew worker's), so none moves there. */
  readonly unmovable?: Readonly<Record<string, readonly string[]>>;
  /** The right of every vault not named in `vaults`: closed. Absent = such a vault is not gated. */
  readonly unnamed?: VaultRight;
}

/** The slice of a workspace the builder reads — `WorkspaceView` (Drey's main process) and `RegisteredWorkspace` (the engine) both fit. */
export interface AccessWorkspace {
  readonly active: boolean;
  /** Its main folder is the notes folder: there every workspace's lists count (`notes-region.ts`). */
  readonly notes?: 'only' | 'also';
  readonly pia?: PiaAccess;
  /** `path`: the folder on this device (`real`, `inner`: where links lead); with it, a rule also holds where its folder is read through another source. */
  readonly sources: readonly ({ readonly name: string; readonly kind: string; readonly vaultId: string } & Partial<Omit<PlacedSource, 'key'>>)[];
  /** The workspace's `pia:` lists hold an entry that cannot be read (`piaUnreadable`): read by nobody. */
  readonly piaUnreadable?: true;
  /** The workspace's *Never read* list (`deny:`). */
  readonly deny?: readonly string[];
  /** That list holds an entry that cannot be read (`denyUnreadable`): what it was to keep back is unknown, so nobody reads. */
  readonly denyUnreadable?: true;
  /** The sources and folders that hold text from others (`foreign:`, ADR-0152), by their keys. */
  readonly foreign?: readonly string[];
  /** That list cannot be read whole: every folder of the workspace counts as marked. */
  readonly foreignUnreadable?: true;
}

/**
 * Lists that cannot be read close the workspace for every reader (ADR-0141): with *On request* gone, a rule left out
 * would otherwise fall to an open folder — a misspelt *Private* rule read by a hosted model.
 */
const CLOSED: PiaAccess = { default: 'none' };
const unreadable = (workspace: AccessWorkspace): boolean => workspace.piaUnreadable === true || workspace.denyUnreadable === true;
const judged = (workspaces: readonly AccessWorkspace[]): readonly AccessWorkspace[] =>
  workspaces.map((workspace) => (unreadable(workspace) ? { ...workspace, pia: CLOSED } : workspace));

const own = (record: Readonly<Record<string, VaultRight>>, key: string): VaultRight | undefined =>
  Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;

/** The right of `vaultId`; undefined = not gated. */
export function rightOf(access: VaultAccess | undefined, vaultId: string): VaultRight | undefined {
  return access === undefined ? undefined : (own(access.vaults, vaultId) ?? access.unnamed);
}

/** Whether a workspace names `vaultId`: only such a vault comes into a call's reach by its right. */
export const namesVault = (access: VaultAccess | undefined, vaultId: string): boolean => access !== undefined && own(access.vaults, vaultId) !== undefined;

/**
 * Whether the reader may read anything of `vaultId`: its source, or a folder inside it. What is said about a
 * vault as a whole (its name) is said only then. A vault without a right is not gated.
 */
export function mayReadVault(access: VaultAccess | undefined, vaultId: string): boolean {
  const right = rightOf(access, vaultId);
  if (right === undefined) {
    return true;
  }
  return ['', ...foldersOf(right)].some((folder) => !isClosed(decideAccess(access, vaultId, `${folder}/any.md`)));
}

/** A state as the reader reads it: `ask` (no longer offered) as {@link UNLISTED_READS_AS}. */
function stateFor(state: PiaAccessState, mayReadPrivate: boolean): AccessDecision {
  if (state === 'ask') {
    return UNLISTED_READS_AS;
  }
  return state === 'local' && mayReadPrivate ? 'open' : state;
}

/**
 * The decision for `path` (vault-relative) in `vaultId`: the rule on the deepest folder of it, then its source's,
 * then the default (`piaAccessOf`). Null: no right is known for this vault, so it is not gated.
 */
export function decideAccess(access: VaultAccess | undefined, vaultId: string, path: string): AccessDecision | null {
  const right = rightOf(access, vaultId);
  return right === undefined ? null : stateFor(piaAccessOf(right.pia, right.source, path), false);
}

/**
 * Whether `path` of `vaultId` is closed to the reader, and whether it is *Private* by the owner's rule; with `below`
 * also whether any folder in it is, for what speaks of a folder's files without saying of which.
 */
export function judgedBelow(access: VaultAccess | undefined, vaultId: string, path: string, below: boolean): { readonly closed: boolean; readonly private: boolean } {
  const right = below ? rightOf(access, vaultId) : undefined;
  const base = piaFolderPath(path).toLowerCase();
  const inside = right === undefined ? [] : foldersOf(right).filter((folder) => base === '' || folder.toLowerCase().startsWith(`${base}/`));
  const places = [path, ...inside];
  return { closed: places.some((place) => isClosed(decideAccess(access, vaultId, place))), private: places.some((place) => fromPrivate(access, vaultId, place)) };
}

/** The folders of a source that have a rule of their own. */
function foldersOf({ source, pia }: VaultRight): readonly string[] {
  const under = `${source}/`.toLowerCase();
  return Object.keys(pia.folders ?? {})
    .filter((key) => key.toLowerCase().startsWith(under))
    .map((key) => key.slice(under.length));
}

/**
 * The folder a refusal or a listing names for a gated `path`: the outermost folder from which the path's
 * decision holds without a break, but at least its top folder. '' = the path lies at the top of its vault.
 */
export function gateFolder(access: VaultAccess | undefined, vaultId: string, path: string): string {
  const dirs = piaFolderPath(path).split('/').filter((part) => part !== '').slice(0, -1);
  const state = decideAccess(access, vaultId, path);
  let depth = dirs.length;
  while (depth > 1 && decideAccess(access, vaultId, dirs.slice(0, depth - 1).join('/')) === state) {
    depth -= 1;
  }
  return dirs.slice(0, depth).join('/');
}

/** The right as one reader reads it: *Private* open for a reader with the flag, `ask` as {@link UNLISTED_READS_AS}. */
export function piaForReader(pia: PiaAccess, mayReadPrivate: boolean): PiaAccess {
  const turn = (state: PiaAccessState): PiaAccessState => stateFor(state, mayReadPrivate);
  const turned = (rules: Readonly<Record<string, PiaAccessState>> | undefined): Record<string, PiaAccessState> | undefined =>
    rules === undefined ? undefined : Object.fromEntries(Object.entries(rules).map(([key, state]) => [key, turn(state)]));
  const sources = turned(pia.sources);
  const folders = turned(pia.folders);
  return {
    default: turn(pia.default),
    ...(sources === undefined ? {} : { sources }),
    ...(folders === undefined ? {} : { folders }),
  };
}

/**
 * req-1007 (owner, 2026-12-17/20): what a model connection carries of the owner's trust — the switch
 * *May read private folders* of the connection the request runs on, and the model id the request picked on it.
 */
export interface PrivateReach {
  /** The connection's flag; anything but `true` (absent, unread) is off. */
  readonly mayReadPrivate?: boolean | null;
  /** The model the request runs on — a pick for one turn or a persona's pin, else the connection's own. */
  readonly model?: string | null;
}

/**
 * Rule 1's reader: whether the running request's connection may read a *Private* folder. Only a connection the
 * owner switched on; a model picked on it inherits the flag, except a model id ending in `:cloud` / `-cloud` (a
 * hosted model served through a local daemon). Fails closed: no connection, no flag. Crew runs and programs on
 * Drey's MCP server are readers without the flag.
 */
export function readsPrivate(connection: PrivateReach | null | undefined): boolean {
  return connection?.mayReadPrivate === true && !CLOUD_MODEL_ID.test(connection.model ?? '');
}

/**
 * A turn through a CLI harness (Claude Code, OpenCode): the route it runs on and the route the owner switched to
 * *May read private folders*, both as `<model>/<account>/<harness>` (null = unknown yet, or none flagged).
 */
export interface HarnessRouteReach {
  readonly served: string | null;
  readonly flagged: string | null;
}

/** The model part of a route key `<model>/<account>/<harness>`, read from its end (a model id may hold `/`); null when it is not one. */
function routeModelOf(key: string): string | null {
  const last = key.lastIndexOf('/');
  const middle = last < 0 ? -1 : key.lastIndexOf('/', last - 1);
  const parts = [key.slice(0, middle), key.slice(middle + 1, last), key.slice(last + 1)].map((part) => part.trim());
  return middle > 0 && parts.every((part) => part !== '') ? parts[0]! : null;
}

/**
 * Rule 1's reader of a harness turn (owner, 2026-12-22): the route's own flag decides, never the Assistant's
 * connection. Only while the turn runs on exactly the flagged route, with the model's own rule ({@link readsPrivate})
 * judged on the model the route key names.
 */
export function routeReadsPrivate(route: HarnessRouteReach): boolean {
  const model = route.served === null ? null : routeModelOf(route.served);
  return model !== null && readsPrivate({ mayReadPrivate: route.served === route.flagged, model });
}

/**
 * The access of one reader from the workspaces a host knows (a folder two workspaces share follows the active
 * workspace's right, so the active one is asked first; in the notes folder every workspace counts). `mayReadPrivate` is {@link readsPrivate} of the running
 * request. Undefined without workspaces: there is no gate; with them, a vault none of them names is closed.
 */
export function vaultAccessOf(listed: readonly AccessWorkspace[], mayReadPrivate: boolean): VaultAccess | undefined {
  const workspaces = judged(listed);
  if (workspaces.length === 0) {
    return undefined;
  }
  const access = { ...accessOf(workspaces, (pia) => piaForReader(pia, mayReadPrivate)), unnamed: { source: PIA_MAIN_SOURCE, pia: CLOSED } };
  const owned = accessOf(workspaces, (pia) => pia);
  const neverRead = neverReadOf(listed);
  const foreign = foreignRightsOf(listed);
  const reader = { ...access, ...(foreign === undefined ? {} : { foreign }), ...(mayReadPrivate ? { readsPrivate: true as const } : {}), ...(neverRead === undefined ? {} : { neverRead }) };
  // Lists that cannot be read may hold a *Private* rule: what conversations read under them is taken for private.
  const mayHoldPrivate = listed.some(unreadable) || Object.values(owned.vaults).some(({ pia }) => isPrivateRule(pia));
  return mayHoldPrivate ? { ...reader, privateRights: owned.vaults } : reader;
}

/** Whether any rule of the access is *Private* (the default, a source or a folder), or may be: lists that cannot be read. */
export function hasPrivateRule(access: VaultAccess | undefined): boolean {
  return access?.privateRights !== undefined;
}

/**
 * Whether `path` of `vaultId` lies in a *Private* folder, by the rights as the owner set them — what binds a
 * conversation once such a read was let through.
 */
export function fromPrivate(access: VaultAccess | undefined, vaultId: string, path: string): boolean {
  const right = access?.privateRights === undefined ? undefined : own(access.privateRights, vaultId);
  return right !== undefined && piaAccessOf(right.pia, right.source, path) === 'local';
}

/**
 * Rule 3 of the one read point (owner 2026-12-21, "Nachfragen"): a conversation that read a *Private* folder (`bound`)
 * asks the owner before it changes anything that does not land in a *Private* folder — what it read there must not
 * reach an *Allow* note unseen. `landing` is where the change really lands (a link's target). The one place this is
 * decided; the vault toolset (`ToolScope.writeAsks`) and the Assistant's template tools ask it.
 */
export function writeAsks(access: VaultAccess | undefined, vaultId: string, landing: string, bound: boolean): boolean {
  return bound && !fromPrivate(access, vaultId, landing);
}

/**
 * The owner's ruling on moves (2026-12-21, "Immer nachfragen"): a move whose source lies in a *Private* folder and whose
 * target does not is always asked — whatever the write rule and whether or not the conversation read *Private*. Both
 * are where they really land. A move into or within *Private* is not asked by this rule.
 */
export function moveAsks(access: VaultAccess | undefined, vaultId: string, source: string, target: string, targetVaultId = vaultId): boolean {
  return fromPrivate(access, vaultId, source) && !fromPrivate(access, targetVaultId, target);
}

/** Whether `real` — where the link `path` really leads — lies in a *Private* folder while the link's own name does not. */
export function linkIntoPrivate(access: VaultAccess | undefined, vaultId: string, path: string, real: string): boolean {
  return fromPrivate(access, vaultId, real) && !fromPrivate(access, vaultId, path);
}

function accessOf(workspaces: readonly AccessWorkspace[], turn: (pia: PiaAccess) => PiaAccess): Pick<VaultAccess, 'vaults'> {
  const ordered = [...workspaces.filter((ws) => ws.active), ...workspaces.filter((ws) => !ws.active)];
  const vaults: Record<string, VaultRight> = {};
  const shut = shutFoldersOf(workspaces);
  for (const workspace of ordered) {
    const pia = workspace.pia ?? PIA_ACCESS_INITIAL;
    const placed = placedSources(workspace.sources);
    for (const source of workspace.sources) {
      if (source.vaultId !== '' && own(vaults, source.vaultId) === undefined) {
        const key = ruleKeyOf(source);
        const place = placed.find((one) => one.key === key);
        const own = place === undefined ? pia : piaThrough(pia, placed, place);
        const around = piaAround(own, { place, vaultId: source.vaultId }, shut);
        vaults[source.vaultId] = { source: key, pia: turn(strictestInNotes(around, { place, of: workspace }, workspaces)) };
      }
    }
  }
  return { vaults };
}

/** Her reach in two groups, by name — what the standing block *Your reach* shows (names only, no files). */
export interface AccessReach {
  readonly released: readonly string[];
  readonly excluded: readonly string[];
}

/**
 * Her reach: each source by its display name, and each folder rule under it as `<name>/<folder>/`. `names` maps a
 * vault id to the name she sees for it (the registry's).
 */
export function accessReach(access: VaultAccess | undefined, names: ReadonlyMap<string, string>): AccessReach {
  const released: string[] = [];
  const excluded: string[] = [];
  for (const [vaultId, right] of Object.entries(access?.vaults ?? {})) {
    const name = names.get(vaultId);
    if (name === undefined) {
      continue;
    }
    (isClosed(decideAccess(access, vaultId, '')) ? excluded : released).push(name);
    const prefix = `${right.source}/`.toLowerCase();
    for (const [key, state] of Object.entries(right.pia.folders ?? {})) {
      if (key.toLowerCase().startsWith(prefix)) {
        (isClosed(stateFor(state, false)) ? excluded : released).push(`${name}/${key.slice(prefix.length)}/`);
      }
    }
  }
  const sorted = (list: string[]): string[] => [...new Set(list)].sort((a, b) => a.localeCompare(b));
  return { released: sorted(released), excluded: sorted(excluded) };
}
