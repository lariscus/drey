/**
 * The task list under the gate (req-817; review round 3 of milestone 937, H1): a task names
 * its note and quotes its line, so the task index is read like the notes it comes from — a task of a folder the gate
 * does not release (*Deny*, *Private* for a reader without the flag) is left out, and so is one of a
 * note the call holds back by its name ({@link heldTask}). A vault without a right is not gated (decision 7). One gate
 * for every caller: the Assistant's `tasks_list`, the vault tool set's (Pia's, a program on Drey's MCP server).
 */
import { neverReadBy } from './never-read';
import type { SdkTaskRecord, TaskQueryProvider, UnreadPlace } from '../plugin-api';
import { deniedPath } from '../read-deny';
import { isChatNotePath, isDraftPath } from '../structural-folders';
import { decideAccess, mayReadVault, type VaultAccess } from './access';
import { hasPrivateRule, type VaultAccess as Access } from './access';
import { isConversationRecord } from './conversation-record';
import type { VaultCallOptions } from './types';

/** Whether the task of a note is held back by the note's name, under the right the query read. */
export type TaskDenied = (vaultId: string, path: string, right: VaultAccess | undefined) => boolean;

/** What a caller holds back by name beside its access: the rules of its vault calls, and where each vault keeps its chats. */
export interface TaskHold extends Pick<VaultCallOptions, 'denyList' | 'protectAppFolders'> {
  readonly chatsDirOf: (vaultId: string) => string;
}

/**
 * Review round 4 (low): the one rule of what a task list holds back by name, for every caller — the read deny list
 * (`denyList`), the workspaces' *Never read* lists the right carries, a conversation's own record while the right carries a
 * *Local only* rule (a model outside this computer), and the app's own folders (`protectAppFolders`: chats, drafts).
 */
export function heldTask(hold: TaskHold): TaskDenied {
  return (vaultId, path, right) => {
    if ((hold.denyList === true && deniedPath(path) !== null) || neverReadBy(right, vaultId, path)) {
      return true;
    }
    const chatsDir = hold.chatsDirOf(vaultId);
    if (closesRecords(right) && isConversationRecord(path, chatsDir)) {
      return true;
    }
    return hold.protectAppFolders === true && (isChatNotePath(path, chatsDir) || isDraftPath(path));
  };
}

/** While a rule is *Private*, a conversation's record reads as *Private*: closed to a reader without the flag. */
function closesRecords(right: Access | undefined): boolean {
  return hasPrivateRule(right) && right?.readsPrivate !== true;
}

/** Whether `record` may be shown under `right` and `denied`. */
function released(record: Pick<SdkTaskRecord, 'vaultId' | 'path'>, right: VaultAccess | undefined, denied: TaskDenied | undefined): boolean {
  if (denied?.(record.vaultId, record.path, right) === true) {
    return false;
  }
  const decision = right === undefined ? null : decideAccess(right, record.vaultId, record.path);
  return decision === null || decision === 'open';
}

/** The vaults a caller's task list covers; `whenIndexed` waits for no other and names no other. */
export type TaskVaults = () => readonly string[] | Promise<readonly string[]>;

/**
 * The index as the gate lets the caller see it; the access is read per query (a folder released mid-turn counts).
 * An access that cannot be read shows no task (point 11 of the access review: fail closed).
 */
export function gatedTasks(index: TaskQueryProvider, access: () => Promise<VaultAccess | undefined>, vaults: TaskVaults, denied?: TaskDenied): TaskQueryProvider {
  const UNREADABLE = Symbol('unreadable');
  const readable = async (vaultId: string | undefined): Promise<string[]> => {
    const right = await access().catch(() => UNREADABLE);
    return right === UNREADABLE
      ? []
      : (await vaults()).filter((id) => (vaultId === undefined || id === vaultId) && mayReadVault(right as VaultAccess | undefined, id));
  };
  return {
    query: async (opts) => {
      const [records, right, mine] = await Promise.all([index.query(opts), access().catch(() => UNREADABLE), vaults()]);
      return right === UNREADABLE ? [] : records.filter((record) => mine.includes(record.vaultId) && released(record, right as VaultAccess | undefined, denied));
    },
    setDone: (task, done) => index.setDone(task, done),
    // One vault at a time: a vault the caller cannot read is neither waited for nor named.
    whenIndexed: async (vaultId) => (await Promise.all((await readable(vaultId)).map(async (id) => (await index.whenIndexed?.(id)) ?? []))).flat(),
    // A folder or note closed to the caller is not counted either.
    unread: async (vaultId) => {
      const [places, right] = await Promise.all([index.unread?.(vaultId) ?? [], access().catch(() => UNREADABLE)]);
      const mine = new Set(await vaults());
      const open = ({ vaultId: id, path }: UnreadPlace): boolean =>
        path === ''
          ? mayReadVault(right as VaultAccess | undefined, id)
          : [path, `${path}/any.md`].every((at) => released({ vaultId: id, path: at }, right as VaultAccess | undefined, denied));
      return right === UNREADABLE ? [] : places.filter((place) => mine.has(place.vaultId) && open(place));
    },
  };
}
