/**
 * What `AttachmentGate` judges a turn's files by, besides their names: the reader's rights, a conversation's own
 * record, and whether what is admitted came from a *Private* folder (ADR-0141, review of the one read point).
 *
 * - M2: a chat note or one of Pia's session files holds answers in plain text, a *Private* one among them. While any
 *   rule is *Private* it is closed to a reader without the flag — as the vault tools and Drey's MCP server close it
 *   (`ToolScope.isClosedRecord`) — and for a reader with the flag a read of it binds the conversation.
 * - H3: whether an admitted file came from a *Private* folder is judged where it really lies, every link followed.
 */
import type { AttachmentRefusal } from '../../shared/conversation';
import { deniedPath } from '../../shared/read-deny';
import { isLinkedFileRefusal } from '../../packages/workspace/src/deny/linked-file';
import { DEFAULT_CHATS_DIR } from '../../shared/structural-folders';
import { decideAccess, fromPrivate, hasPrivateRule, isClosed, isConversationRecord, neverReadBy, type VaultAccess } from '../../shared/vault-tools';

/** The reader one admission judges for, in one vault; `seen` records that something of a *Private* folder was admitted. */
export interface Judge {
  readonly vaultId: string;
  readonly access: VaultAccess | undefined;
  readonly chatsDir: string;
  readonly seen: { private: boolean };
  /** Describes a PDF, a Word or an Excel file of the vault for a reader that can open one; null: it is a binary file to him. */
  readonly fileLine: ((path: string) => Promise<string>) | null;
}

/** A path that may be named: as given, where it really lies (what is read), and whether that lies in *Private*. */
export interface Place {
  readonly path: string;
  readonly real: string;
  readonly private: boolean;
}

export function judgeIn(vaultId: string, access: VaultAccess | undefined, chatsDir: string | undefined, fileLine: Judge['fileLine'] = null): Judge {
  return { vaultId, access, chatsDir: chatsDir ?? DEFAULT_CHATS_DIR, seen: { private: false }, fileLine };
}

/** Whether the folder rules or the *Never read* list close `path` for the judge's reader. */
export function closedFor(judge: Judge, path: string): boolean {
  return judge.access !== undefined && (isClosed(decideAccess(judge.access, judge.vaultId, path)) || neverReadBy(judge.access, judge.vaultId, path));
}

function isRecord(judge: Judge, names: readonly string[]): boolean {
  return hasPrivateRule(judge.access) && names.some((name) => isConversationRecord(name, judge.chatsDir));
}

/** M2: a conversation's own record, by its name or where it really lies, closed to a reader without the flag. */
export function recordClosed(judge: Judge, path: string, real: string | null): boolean {
  return judge.access?.readsPrivate !== true && isRecord(judge, real === null ? [path] : [path, real]);
}

/** H3: whether what `real` holds came from a *Private* folder — or is a conversation's record while a rule is *Private*. */
export function fromPrivatePlace(judge: Judge, path: string, real: string): boolean {
  return fromPrivate(judge.access, judge.vaultId, real) || isRecord(judge, [path, real]);
}

/** Records that the admission let something of a *Private* folder through; returns `value` for chaining. */
export function marked<T>(judge: Judge, isPrivate: boolean, value: T): T {
  if (isPrivate) {
    judge.seen.private = true;
  }
  return value;
}

/**
 * Why a path could not be read: a second name on disk, gone, a folder, or anything else (a lock, the rights of the file
 * system). `linked` (D-337) comes last, at the read of a vault file, after every path check; a route's
 * read-only file outside the vault (`readOnlyExternal`, SDK 1.179) is refused before that, as `outside`, and never read.
 */
export function failure(error: unknown): AttachmentRefusal {
  if (isLinkedFileRefusal(error)) {
    return 'linked';
  }
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'EISDIR') {
    return 'folder';
  }
  return code === undefined || code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'unreadable';
}

/** An image is binary by kind: a link out of the vault, or a key or credential by its name or its target's, refuses it. */
export function imageRefusal(path: string, real: string | null): AttachmentRefusal | undefined {
  if (real === null) {
    return 'outside';
  }
  return deniedPath(path)?.reason === 'secret' || deniedPath(real)?.reason === 'secret' ? 'secret' : undefined;
}
