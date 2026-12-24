/**
 * D-274: where a change would really land. A path is judged where it lies once every link is followed — the
 * file itself, or, for one that does not exist yet, its nearest existing folder with the rest of the path
 * appended (the reasoning of milestone 858's `parentRefusal` for a note, `electron/conversation/attachment-gate.ts`,
 * which walks with this function too). Resolving a link needs the file system: the caller hands in the vault's
 * `realPath` and whether anything stands at a path; this file
 * only walks and judges.
 */
import { deniedPath } from '../read-deny';
import { cleanPath } from './paths';
import { NO_VAULT, type ToolVault } from './types';
import { isWorkspaceFile, workspaceFileRefusal } from './workspace-file';

/** Where a vault-relative path really lies, as far as the vault can tell. */
export type RealPlace =
  /** Vault-relative, every link followed; the part that does not exist yet appended as named. */
  | { readonly kind: 'at'; readonly path: string }
  /** A link on the way leads out of the vault. */
  | { readonly kind: 'outside' }
  /** A folder on the way could not be resolved: a lock, the rights, or a link whose target is gone. */
  | { readonly kind: 'failed'; readonly error: unknown }
  /** Not one folder of the path exists yet. */
  | { readonly kind: 'none' };

/** The vault's `realPath` for one vault: null outside it, rejects when nothing is there. */
export type RealPathOf = (relativePath: string) => Promise<string | null>;

/** Whether anything stands at a vault-relative path, a link that leads nowhere included (an `lstat`); rejects when that cannot be told. */
export type PresentAt = (relativePath: string) => Promise<boolean>;

/** Whether a rejection of `realPath` only says that nothing is there. */
export function isMissing(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === undefined || code === 'ENOENT' || code === 'ENOTDIR';
}

/** How the walk runs: from the path's folder (the caller knows the path is not there), and whether a link leading nowhere can be told. */
export interface WalkOptions {
  readonly fromParent?: boolean;
  readonly present?: PresentAt;
}

/** Why the walk may not go on to the folder above `at`, which `realPath` misses; null: nothing stands there. */
async function standsAt(present: PresentAt | undefined, at: string): Promise<unknown> {
  try {
    return present !== undefined && (await present(at)) ? new Error(`${at} is a link whose target is gone`) : null;
  } catch (error) {
    return error;
  }
}

/**
 * Where `path` really lies: the path itself, else the nearest of its folders that exists. An entry `realPath`
 * misses but `present` finds is a link that leads nowhere: its place cannot be told. The vault root is not asked.
 */
export async function nearestRealPlace(path: string, realPathOf: RealPathOf, options: WalkOptions = {}): Promise<RealPlace> {
  const parts = path.split('/');
  for (let depth = options.fromParent === true ? parts.length - 1 : parts.length; depth > 0; depth--) {
    const at = parts.slice(0, depth).join('/');
    let real: string | null;
    try {
      real = await realPathOf(at);
    } catch (error) {
      if (!isMissing(error)) {
        return { kind: 'failed', error };
      }
      const stands = await standsAt(options.present, at);
      if (stands !== null) {
        return { kind: 'failed', error: stands };
      }
      continue;
    }
    if (real === null) {
      return { kind: 'outside' };
    }
    return { kind: 'at', path: [real, ...parts.slice(depth)].filter((part) => part !== '').join('/') };
  }
  return { kind: 'none' };
}

/** The reason a change through a link that leaves the vault is refused (no `Error:` prefix: main throws it). */
export function linkOutsideReason(path: string): string {
  return `${path} lies behind a link that leads outside the vault — nothing was changed`;
}

/** The reason a change is refused when where it would land cannot be told. */
export function placeUnknownReason(path: string): string {
  return `where ${path} really lies could not be checked — nothing was changed`;
}

/**
 * The reason a path no change may take is refused before it is resolved: one that climbs with `..`, or one with a
 * `:` in it (a Windows alternate data stream — no vault file has one); null for any other.
 */
export function pathFormReason(path: string): string | null {
  if (path.split('/').includes('..')) {
    return `${path} climbs out of its folder with ".." — pass the path inside the vault, nothing was changed`;
  }
  return path.includes(':') ? `${path} has a ":" in it, which no vault path has — nothing was changed` : null;
}

/** What a change is judged by besides the place: the deny list of a call that carries it, the gate of Pia's access. */
export interface WriteJudge {
  readonly denyList: boolean;
  /** The refusal of the real, vault-relative place: the read point's, or one of the app's own files. */
  readonly gate: ((path: string) => string | null) | null;
  /** The refusal of a path on a *Never read* list; absent = the caller carries none. */
  readonly neverRead?: (path: string) => string | null;
}

/**
 * The refusal of changing `path` that lands at `place`: the deny list by
 * its name and by where it lands, the *Never read* list likewise, a link out of the vault, a place that cannot be told, and the gate where it
 * lands. Null: the place lets it through.
 */
export function writePlaceRefusal(path: string, place: RealPlace, judge: WriteJudge): string | null {
  if (judge.denyList && deniedPath(path) !== null) {
    return `Error: ${path} is on the deny list (keys, credentials, binary files) and cannot be changed with a tool — nothing was changed.`;
  }
  const never = judge.neverRead?.(path) ?? null;
  if (never !== null) {
    return never;
  }
  if (place.kind === 'none') {
    return null;
  }
  if (place.kind === 'outside') {
    return `Error: ${linkOutsideReason(path)}.`;
  }
  if (place.kind === 'failed') {
    return `Error: ${placeUnknownReason(path)}.`;
  }
  if (place.path.toLowerCase() === path.toLowerCase()) {
    return null;
  }
  if (judge.denyList && deniedPath(place.path) !== null) {
    return `Error: ${path} leads through a link to ${place.path}, which is on the deny list — nothing was changed.`;
  }
  return judge.neverRead?.(place.path) ?? judge.gate?.(place.path) ?? null;
}

/** {@link nearestRealPlace} over a vault. */
function placeIn(vault: Pick<ToolVault, 'realPath' | 'entryExists'>, vaultId: string, path: string): Promise<RealPlace> {
  return nearestRealPlace(path, (rel) => vault.realPath(rel, vaultId), { present: (rel) => vault.entryExists(rel, vaultId) });
}

/** One change to judge: where, and by what. */
export interface WriteCase extends WriteJudge {
  readonly vaultId: string;
  readonly path: string;
}

/**
 * `ToolScope.writeRefusal` (a write, an edit, both ends of a move, a delete, a comment's sidecar): the path's form,
 * the workspace file, then where it would land (outside the vault for every caller, the deny list for a call that carries it, the gate
 * where it lands), then the gate by its name (`named`). Main refuses a link out of the vault once more where it
 * writes (`electron/mcp/link-guarded-vault.ts`).
 */
export async function judgeWrite(vault: ToolVault, change: WriteCase, named: () => string | null): Promise<string | null> {
  if (change.vaultId === NO_VAULT) {
    return null;
  }
  const path = cleanPath(change.path);
  const form = pathFormReason(path);
  if (form !== null) {
    return `Error: ${form}.`;
  }
  if (isWorkspaceFile(path)) {
    return workspaceFileRefusal(path);
  }
  const place = await placeIn(vault, change.vaultId, path);
  if (place.kind === 'at' && isWorkspaceFile(place.path)) {
    return workspaceFileRefusal(path);
  }
  return writePlaceRefusal(path, place, change) ?? named();
}

/** Why {@link landingOf} rejects for a file with a second name on disk: its other names lie anywhere on the volume. */
export const LINKED_LANDING = 'the file has more than one name on disk (a hard link), so where a change to it lands cannot be told';

/**
 * Where a change at `path` in `vaultId` really lands (a link's target, for a new file its nearest existing folder's
 * target), for ADR-0141 rule 3 (`ToolScope.writeAsks`); its own name when that cannot be told. Rejects with
 * {@link LINKED_LANDING} for a file with a second name on disk (`ToolVault.linked`): the caller asks.
 */
export async function landingOf(vault: Pick<ToolVault, 'realPath' | 'entryExists' | 'linked'>, vaultId: string, path: string): Promise<string> {
  const clean = cleanPath(path);
  if (vaultId !== NO_VAULT && vault.linked !== undefined && (await vault.linked(clean, vaultId).catch(() => false))) {
    throw new Error(LINKED_LANDING);
  }
  if (vaultId === NO_VAULT) {
    return clean;
  }
  const place = await placeIn(vault, vaultId, clean).catch(() => undefined);
  return place !== undefined && place.kind === 'at' ? place.path : clean;
}
