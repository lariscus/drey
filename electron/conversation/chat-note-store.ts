/**
 * The base's chat-note store (ADR-0048, ADR-0133, req-877): the one `VaultChatNoteStore` of the app, bound to
 * the active vault's chats folder through the vault manager. One instance, so every writer of a chat note —
 * today the Assistant, with req-874 the base's title service — shares its per-note write queue. A plugin reaches
 * it through `ctx.conversations.chatNotes`.
 */
import { i18n } from '../../shared/i18n';
import { VaultChatNoteStore } from '../../shared/conversation/vault-store';
import type { TurnProject } from './turn-project';
import type { VaultManager } from '../vault-manager';
import type { VaultChangeAnnouncer } from '../vault-change-announcer';
import { perfTrace } from '../perf-trace';

/**
 * The history origin of a chat-note write: the Assistant wrote these notes before req-877, and the history list
 * keeps naming the version *Before an assistant edit*.
 */
export const CHAT_NOTE_WRITE_ORIGIN = 'assistant';

export interface ChatNoteStoreDeps {
  readonly vaultManager: Pick<VaultManager, 'chatsDirOf' | 'resolveVaultId' | 'readFile' | 'writeFile' | 'writeGuarded' | 'listMarkdownFiles' | 'deleteEntry'>;
  /** Whose chat notes these are; absent: the vault in front. */
  readonly project?: Pick<TurnProject, 'activeVaultId'>;
  readonly vaultAnnouncer: () => Pick<VaultChangeAnnouncer, 'announceExternal'> | null;
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
}

/** How often a change starts over from the text another writer put in between: an open tab saves itself, seldom twice in a row. */
const REWRITE_ATTEMPTS = 5;

/** The vault of the turn that asks, outside one the vault in front; undefined while none is open. */
const homeOf = ({ project }: ChatNoteStoreDeps): string | undefined => project?.activeVaultId() ?? undefined;

/**
 * Changes a chat note over the text it was read with: a save that lands between (the note's open tab saves itself) is
 * a conflict of the guarded write, and the change is made again over that text. No version is kept of a chat note, so
 * after the last round it fails instead of overwriting.
 */
async function rewriteNote(deps: ChatNoteStoreDeps, path: string, change: (raw: string) => string | null): Promise<void> {
  const { vaultManager } = deps;
  const vaultId = vaultManager.resolveVaultId(homeOf(deps));
  let { content: raw, modifiedMs } = await perfTrace.trace('conversation', 'chatNotes.read', () => vaultManager.readFile(path, vaultId));
  for (let attempt = 0; attempt < REWRITE_ATTEMPTS; attempt++) {
    const next = change(raw);
    if (next === null) {
      return;
    }
    const outcome = await vaultManager.writeGuarded(path, next, vaultId, { origin: CHAT_NOTE_WRITE_ORIGIN, baseModifiedMs: modifiedMs, mustExist: true });
    if (outcome.kind === 'written') {
      deps.vaultAnnouncer()?.announceExternal({ vaultId, changedPaths: [path], deletedPaths: [] });
      return;
    }
    if (outcome.kind !== 'conflict') {
      break;
    }
    raw = outcome.text;
    modifiedMs = outcome.mtimeMs;
  }
  throw new Error(`The chat note could not be written, it is gone or another program keeps changing it: ${path}`);
}

export function createChatNoteStore(deps: ChatNoteStoreDeps): VaultChatNoteStore {
  const { vaultManager } = deps;
  const home = (): string | undefined => homeOf(deps);
  return new VaultChatNoteStore({
    // req-599: that vault's chats folder (its workspace's `chats:`), also when another project is in front.
    chatsDir: () => Promise.resolve(vaultManager.chatsDirOf(home())),
    read: (path) => perfTrace.trace('conversation', 'chatNotes.read', () => vaultManager.readFile(path, home())).then((file) => file.content),
    // A chat note is a first-class vault file: the tree, the tag index and a clean open tab see the write at once.
    writeAnnounced: async (path, content) => {
      const vaultId = vaultManager.resolveVaultId(home());
      const modifiedMs = await vaultManager.writeFile(path, content, vaultId, { origin: CHAT_NOTE_WRITE_ORIGIN });
      deps.vaultAnnouncer()?.announceExternal({ vaultId, changedPaths: [path], deletedPaths: [] });
      return modifiedMs;
    },
    speaker: () => i18n.names()['pia'],
    rewrite: (path, change) => rewriteNote(deps, path, change),
    remove: async (path) => {
      const vaultId = vaultManager.resolveVaultId(home());
      await vaultManager.deleteEntry(path, vaultId);
      deps.vaultAnnouncer()?.announceExternal({ vaultId, changedPaths: [], deletedPaths: [path] });
    },
    listMarkdownFiles: (under) =>
      perfTrace.trace('conversation', 'chatNotes.list', () => vaultManager.listMarkdownFiles(home(), under)),
    log: (message, level) => deps.log(`conversation: ${message}`, level ?? 'info'),
  });
}
