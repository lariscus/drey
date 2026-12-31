/**
 * `ctx.vault.judgeRead` (SDK 1.189, ADR-0141): the one read point's verdict on reading one vault file, for a reader
 * with or without the *Private* flag — what a plugin asks before it hands a file it reads itself to a model (a
 * replayed attachment, a template, an image for OCR). Judged as `ToolScope` judges a read of the vault tools:
 *
 * - the path as given, then where it really lies, every link followed — a link out of the vault, a missing file and a
 *   path that is no vault path are refused; a missing file in a closed folder is refused for the folder, like one there;
 * - the read deny list's keys and credentials, by name and by target (not its binary rule: an image is read as one);
 * - the workspace's *Never read* list, by name and by target;
 * - the workspaces' lists for that reader (`ReadPoint.access`; lists that cannot be read close the workspace), by
 *   name and by target;
 * - a conversation's own record while any rule is *Private*: closed to a reader without the flag, unless `judgeChat` finds that
 *   this one chat read nothing private (ADR-0226).
 *
 * `of`: what is held is no text of the file. `'name'`: its name, so the lists alone count, also for a file that is gone.
 * `'folder'`: something of the files below, and it is not known of which, so one closed folder in it closes all.
 * `'guess'`: a word that may be a path: closed when a list closes it and the file is there.
 *
 * A skill of a folder the owner connected (ADR-0204) lies in no vault; `packagedSkill` answers for it.
 *
 * `private`: what is read lies in a *Private* folder where it really lies, or is such a record — a read of it binds
 * the caller's conversation. `foreign`: it lies in a folder with text from others, named so (ADR-0152). Never rejects: anything that fails to answer refuses.
 */
import type { MainPluginContext } from '../../shared/plugin-api';
import { attachmentPath } from '../../shared/conversation';
import { deniedPath } from '../../shared/read-deny';
import { DEFAULT_CHATS_DIR, isChatNotePath } from '../../shared/structural-folders';
import {
  accessRefusal,
  CONVERSATION_RECORD_REFUSAL,
  decideAccess,
  foreignFolderOf,
  foreignLabel,
  fromPrivate,
  gatedPlace,
  gateFolder,
  hasPrivateRule,
  isClosed,
  isConversationRecord,
  judgedBelow,
  nearestRealPlace,
  neverReadBy,
  neverReadRefusal,
  placeUnreadable,
  OWN_TABS_SOURCE,
  recordsForeign,
  recordsOwnTabs,
  type VaultAccess,
} from '../../shared/vault-tools';
import { entryExistsIn } from '../mcp';
import type { PluginHostDeps } from './plugin-host';

export type JudgeReadDeps = Pick<PluginHostDeps, 'readPoint' | 'packagedSkill'> & {
  readonly judgeChat?: PluginHostDeps['judgeChat'];
  readonly vaultManager: Pick<PluginHostDeps['vaultManager'], 'resolveVaultId' | 'realPath' | 'readFile' | 'listAllVaults' | 'listVaults' | 'getActiveVaultId'>;
};
type Asked = Parameters<MainPluginContext['vault']['judgeRead']>[1];
type Verdict = Awaited<ReturnType<NonNullable<MainPluginContext['vault']['judgeRead']>>>;

const closedBy = (closed: string): Verdict => ({ closed, private: false });
const notAFile = (path: string): Verdict => closedBy(`Error: ${path} is not a file of this vault and is not read.`);
const UNJUDGED = 'Error: the access lists of this workspace could not be read, so no file is read.';

export async function judgeRead(deps: JudgeReadDeps, raw: string, opts: Asked): Promise<Verdict> {
  try {
    return (await deps.packagedSkill?.({ vaultId: opts.vaultId, path: raw }, { mayReadPrivate: opts.mayReadPrivate === true })) ?? (await judge(deps, raw, opts));
  } catch {
    return closedBy(UNJUDGED);
  }
}

async function judge(deps: JudgeReadDeps, raw: string, opts: Asked): Promise<Verdict> {
  const path = opts.of === 'folder' && raw === '' ? '' : attachmentPath(raw);
  if (path === null) {
    return notAFile(raw);
  }
  const { vaultManager } = deps;
  let vaultId: string;
  try {
    vaultId = vaultManager.resolveVaultId(opts.vaultId);
  } catch {
    return notAFile(path);
  }
  const access = deps.readPoint.access(opts.mayReadPrivate === true);
  const vault = vaultManager.listAllVaults().find((entry) => entry.id === vaultId);
  const judged: Judged = { access, vaultId, name: vault?.name ?? vaultId, chatsDir: vault?.chatsDir ?? DEFAULT_CHATS_DIR, ...(deps.judgeChat === undefined ? {} : { judgeChat: deps.judgeChat }) };
  const named = await refusalAt(judged, path, path, opts.of);
  const isThere = (): Promise<boolean> => vaultManager.realPath(path, vaultId).then(() => true, () => false);
  if (opts.of === 'guess' && !(await isThere())) {
    return { closed: null, private: false };
  }
  if (named !== null) {
    return closedBy(named);
  }
  const place = path === '' ? { kind: 'none' as const } : await nearestRealPlace(path, (rel) => vaultManager.realPath(rel, vaultId), { present: (rel) => entryExistsIn(vaultManager, rel, vaultId) });
  if (place.kind === 'outside' && opts.of === undefined) {
    return closedBy(`Error: ${path} links to a place outside its folder and is never read.`);
  }
  if (place.kind === 'failed') {
    return closedBy(placeUnreadable(path));
  }
  const real = place.kind === 'at' ? place.path : path;
  const refused = await refusalAt(judged, path, real, opts.of);
  if (refused !== null) {
    return closedBy(refused);
  }
  const below = opts.of === 'folder' ? [path, real].map((one) => judgedBelow(access, vaultId, one, true)) : [];
  if (below.some(({ closed }) => closed)) {
    return closedBy(accessRefusal('none', gatedPlace(judged.name, path)) ?? UNJUDGED);
  }
  if (opts.of === undefined && !(await isThere())) {
    return closedBy(`Error: ${path} does not exist.`);
  }
  const foreign = await foreignSourceOf(deps, judged, { path, real, named: opts.of !== undefined });
  return { closed: null, private: (await isRecord(judged, path)) || (await isRecord(judged, real)) || fromPrivate(access, vaultId, real) || below.some((one) => one.private), ...(foreign === null ? {} : { foreign }) };
}

/** The folder with text from others the file lies in, by its name or where it really lies, or the record of a conversation that read some. A record that cannot be read just now counts as one, and one that read the owner's own tabs is named so, whatever else is true of it. */
async function foreignSourceOf({ vaultManager }: JudgeReadDeps, { access, vaultId, name, chatsDir }: Judged, { path, real, named }: { readonly path: string; readonly real: string; readonly named: boolean }): Promise<string | null> {
  const record = !named && isConversationRecord(real, chatsDir) ? await vaultManager.readFile(path, vaultId).then(({ content }) => content, () => null) : '';
  if (record === null || recordsOwnTabs(record)) {
    return OWN_TABS_SOURCE;
  }
  const folder = foreignFolderOf(access, vaultId, path) ?? foreignFolderOf(access, vaultId, real);
  if (folder !== null) {
    return foreignLabel(name, folder);
  }
  return recordsForeign(record) ? foreignLabel(name, real) : null;
}

/** What one file is judged by: the reader's lists and the vault it lies in. */
interface Judged {
  readonly access: VaultAccess | undefined;
  readonly vaultId: string;
  readonly name: string;
  readonly chatsDir: string;
  readonly judgeChat?: PluginHostDeps['judgeChat'];
}

/** The refusal of `path` by one of its two places, its name or where it really lies; null: this place lets it through. */
async function refusalAt(judged: Judged, path: string, place: string, of: Asked['of']): Promise<string | null> {
  const { access, vaultId } = judged;
  const secret = of === undefined ? secretRefusal(path, place) : null;
  if (secret !== null) {
    return secret;
  }
  if (neverReadBy(access, vaultId, place)) {
    return neverReadRefusal(path);
  }
  const decision = decideAccess(access, vaultId, place);
  if (decision !== null && isClosed(decision)) {
    return accessRefusal(decision, gatedPlace(judged.name, gateFolder(access, vaultId, place))) ?? UNJUDGED;
  }
  return access?.readsPrivate !== true && (await isRecord(judged, place)) ? CONVERSATION_RECORD_REFUSAL : null;
}

/** The read deny list's refusal of a key or credential, by its name or where its link leads; its binary rule is not judged. */
function secretRefusal(path: string, real: string): string | null {
  const own = deniedPath(path);
  if (own !== null && own.reason !== 'binary') {
    return own.message;
  }
  const target = deniedPath(real);
  return target === null || target.reason === 'binary' ? null : `Error: ${path} links to ${real}, which is on the read deny list, and is never read.`;
}

/** Whether a place is a conversation's own record that counts as *Private* (`ToolScope.isPrivateRecord`). */
async function isRecord({ access, vaultId, chatsDir, judgeChat }: Judged, place: string): Promise<boolean> {
  if (!isConversationRecord(place, chatsDir)) {
    return false;
  }
  const state = judgeChat !== undefined && isChatNotePath(place, chatsDir) ? await judgeChat(vaultId, place) : 'unknown';
  return state === 'private' || (state !== 'open' && hasPrivateRule(access));
}
