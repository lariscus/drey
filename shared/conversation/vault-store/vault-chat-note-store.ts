/**
 * The chat-note store (ADR-0048, ADR-0133, req-877): the `ChatNoteStore` over a vault's chats folder. Moved
 * from the Assistant (`plugins/assistant/main/chat-store.ts`) into the base, format and behaviour unchanged.
 * Pure over its ports — the base binds the one instance to the vault manager (`electron/conversation/`), a
 * spec to an in-memory vault.
 *
 * Every write goes through the announced write: a chat note is a first-class vault file, so the Files tree,
 * the tag index and any clean open tab of it must see the change immediately.
 */
import { newChatNoteText, patchChatFrontmatter, type ChatFrontmatterPatch } from './chat-note-frontmatter-patch';
import {
  CHAT_KIND,
  DEFAULT_CHATS_DIR,
  appendEditOutcome as appendEditOutcomeText,
  appendTurn as appendTurnText,
  chatNotePathFor,
  isChatNotePath,
  parseChatNote,
  readChatNoteFrontmatter,
  setCard as setCardText,
  setMemory as setMemoryText,
  settleReport as settleReportText,
  slugifyChatTitle,
  truncateFrom as truncateFromText,
  uniqueChatPath,
  type ChatNoteTurn,
  type ChatNoteView,
  type ChatCardEntry,
  type ChatMemoryEntry,
  type ReportAt,
  type ReportOutcome,
} from '../chat-note';
import { attachmentPath } from '../attachments';
import {
  CHAT_NOTE_STORE_ID,
  holdsShown,
  type ChatCut,
  type ChatEditOutcome,
  type ChatNoteConversation,
  type ChatNotePatch,
  type ChatNoteStore,
  type NewChatNote,
} from '../chat-note-store';
import type { ConversationMeta } from '../conversation';
import type { SetTitleOptions } from '../conversation-store';
import { NotInChatsFolderError } from '../chat-note-errors';
import { withForeignSources } from '../../vault-tools';

export interface ChatNoteVaultPorts {
  /** The active vault's chats folder (req-599): where new chats go and what the list holds. Absent: `chats`. */
  chatsDir?(): Promise<string>;
  read(path: string): Promise<string>;
  writeAnnounced(path: string, content: string): Promise<unknown>;
  /**
   * One change of a note that is there: `change` gets its text and answers the new one (null: leave it). The write is
   * held to the text that was read: another writer in between means the fresh text and `change` again, and after a few
   * rounds a rejection, never a write over text nobody read. Absent only where the store is the one writer (specs).
   */
  rewrite?(path: string, change: (raw: string) => string | null): Promise<void>;
  /** Takes a note away, recoverable where the system can. Absent: a new chat without an answer stays, empty. */
  remove?(path: string): Promise<void>;
  /** Flat, forward-slash, `.md`-only vault paths; `under` lists one folder's notes only (SDK 1.136, D-161). */
  listMarkdownFiles(under?: string): Promise<readonly string[]>;
  /** Where a chat file that drops from the list (vanished or unreadable) is reported. */
  log?(message: string, level?: 'info' | 'warn' | 'error'): void;
  /** The assistant's name in force, which heads the answers written from now on. Absent: "Assistant". */
  speaker?(): string | undefined;
  /** The clock of `created:` / `updated:`; absent: the system clock. */
  now?(): Date;
}

export class ChatNoteMissingError extends Error {
  constructor(path: string) {
    super(`Chat note not found: ${path}`);
    this.name = 'ChatNoteMissingError';
  }
}

/** D-154: the file sits in the chats folder but is the owner's note (no `kind: chat`); no turn is ever written into it. */
export class NotAChatNoteError extends Error {
  constructor(path: string) {
    super(`Not a chat note (no "kind: chat"): ${path}`);
    this.name = 'NotAChatNoteError';
  }
}

export { NOT_IN_CHATS_FOLDER, NotInChatsFolderError, isNotInChatsFolder } from '../chat-note-errors';

export class VaultChatNoteStore implements ChatNoteStore {
  readonly id = CHAT_NOTE_STORE_ID;
  /** Per-note write serialization (57e): a late title write must never revert a turn that landed meanwhile. */
  private readonly queues = new Map<string, Promise<unknown>>();

  /** The notes created here that hold no answer yet, with their text as this store last wrote it. */
  private readonly unanswered = new Map<string, string>();

  constructor(private readonly ports: ChatNoteVaultPorts) {}

  /** A new chat: date + slug of the first question, uniqued against its siblings, written at once. */
  async create(init: NewChatNote): Promise<string> {
    const now = this.now();
    const path = await this.freePath(toDateStr(now), init.text);
    const content = newChatNoteText({
      provider: init.provider,
      model: init.model ?? null,
      title: firstTitle(init.text),
      note: init.document ?? null,
      about: init.about ?? null,
      stamp: toTimestamp(now),
    });
    await this.ports.writeAnnounced(path, content);
    this.unanswered.set(path, content);
    return path;
  }

  async read(id: string): Promise<ChatNoteConversation> {
    await this.hold(id);
    const view = parseChatNote(await this.ports.read(id));
    return { ...view, meta: metaOf(id, view) };
  }

  async append(id: string, turn: ChatNoteTurn, patch: ChatNotePatch = {}): Promise<void> {
    if (turn.role === 'assistant') {
      this.unanswered.delete(id);
    }
    await this.rewrite(id, (raw) => appendTurnText(raw, turn, this.ports.speaker?.()), patch);
  }

  async appendEditOutcome(id: string, outcome: ChatEditOutcome): Promise<void> {
    await this.rewrite(id, (raw) => appendEditOutcomeText(raw, outcome, this.ports.speaker?.()), {});
  }

  /** D-313: `shown` is compared inside the note's write queue, against the note as it stands — a write meanwhile wins. */
  truncateFrom(id: string, turnIndex: number, shown?: readonly string[]): Promise<ChatCut> {
    return this.enqueue(id, async () => {
      await this.hold(id);
      let cut: ChatCut = 'moved';
      await this.change(id, (raw) => {
        cut = shown === undefined || holdsShown(parseChatNote(raw).turns, turnIndex, shown) ? 'cut' : 'moved';
        return cut === 'moved' ? null : patchChatFrontmatter(raw, truncateFromText(raw, turnIndex), { session: null, updated: toTimestamp(this.now()) });
      });
      return cut;
    });
  }

  discardNew(id: string): Promise<boolean> {
    return this.enqueue(id, async () => {
      const own = this.unanswered.get(id);
      if (own === undefined || this.ports.remove === undefined || (await this.readRaw(id)) !== own) {
        return false;
      }
      this.unanswered.delete(id);
      await this.ports.remove(id);
      return true;
    });
  }

  markPrivate(id: string): Promise<boolean> {
    return this.enqueue(id, async () => {
      await this.hold(id);
      let marked = false;
      await this.change(id, (raw) => {
        const already = readChatNoteFrontmatter(raw).readPrivate === true;
        const next = already ? raw : patchChatFrontmatter(raw, raw, { readPrivate: true });
        marked = readChatNoteFrontmatter(next).readPrivate === true;
        return already || !marked ? null : next;
      });
      return marked;
    });
  }

  markForeign(id: string, sources: readonly string[]): Promise<boolean> {
    return this.enqueue(id, async () => {
      await this.hold(id);
      let marked = false;
      await this.change(id, (raw) => {
        const before = readChatNoteFrontmatter(raw).readForeign ?? [];
        const all = withForeignSources(before, sources);
        const next = all === before ? raw : patchChatFrontmatter(raw, raw, { readForeign: all });
        marked = all === before || readChatNoteFrontmatter(next).readForeign?.length === all.length;
        return all === before || !marked ? null : next;
      });
      return marked;
    });
  }

  settleReport(id: string, at: ReportAt, outcome: ReportOutcome): Promise<boolean> {
    return this.enqueue(id, async () => {
      await this.hold(id);
      let settled = false;
      await this.change(id, (raw) => {
        const next = settleReportText(raw, at, outcome);
        settled = next !== null;
        return next === null ? null : patchChatFrontmatter(raw, next, { updated: toTimestamp(this.now()) });
      });
      return settled;
    });
  }

  setCard(id: string, card: ChatCardEntry, from: ChatCardEntry['state']): Promise<boolean> {
    return this.setEntry(id, (raw) => setCardText(raw, card, from));
  }

  setMemory(id: string, entry: ChatMemoryEntry, from: ChatMemoryEntry['state']): Promise<boolean> {
    return this.setEntry(id, (raw) => setMemoryText(raw, entry, from));
  }

  /** False where `next` finds nothing to set. */
  private setEntry(id: string, next: (raw: string) => string | null): Promise<boolean> {
    return this.enqueue(id, async () => {
      await this.hold(id);
      let set = false;
      await this.change(id, (raw) => {
        const text = next(raw);
        set = text !== null;
        return text === null ? null : patchChatFrontmatter(raw, text, { updated: toTimestamp(this.now()) });
      });
      return set;
    });
  }

  /** req-874: with `ifTitle`, the title is compared inside the note's write queue — a rename meanwhile wins. */
  setTitle(id: string, title: string, options: SetTitleOptions = {}): Promise<boolean> {
    return this.enqueue(id, async () => {
      await this.hold(id);
      let renamed = false;
      await this.change(id, (raw) => {
        renamed = options.ifTitle === undefined || (readChatNoteFrontmatter(raw).title ?? id) === options.ifTitle;
        return renamed ? patchChatFrontmatter(raw, raw, { title, updated: toTimestamp(this.now()) }) : null;
      });
      return renamed;
    });
  }

  /** Every chat note of the chats folder, most recently updated first; an owner's note there is no chat (D-154). */
  async list(): Promise<ConversationMeta[]> {
    const chatsDir = await this.chatsDir();
    const paths = (await this.ports.listMarkdownFiles(chatsDir)).filter((p) => p !== chatsDir && isChatNotePath(p, chatsDir));
    const metas: ConversationMeta[] = [];
    for (const path of paths) {
      try {
        const view = parseChatNote(await this.ports.read(path));
        if (view.frontmatter.kind === CHAT_KIND) {
          metas.push(metaOf(path, view));
        }
      } catch (err) {
        // A vanished or unreadable file drops from the list — and the drop lands in the field log.
        this.ports.log?.(`chat:list skips ${path}: ${err instanceof Error ? err.message : String(err)}`, 'warn');
      }
    }
    return metas.sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''));
  }

  // -- internals -----------------------------------------------------------

  /** One serialized read-change-write of a chat note, `updated:` bumped. */
  private rewrite(path: string, edit: (raw: string) => string, patch: Omit<ChatFrontmatterPatch, 'updated'>): Promise<void> {
    return this.enqueue(path, async () => {
      await this.hold(path);
      await this.change(path, (raw) => patchChatFrontmatter(raw, edit(raw), { ...patch, updated: toTimestamp(this.now()) }));
    });
  }

  /** The one way a note that is there is changed; `edit` may run more than once, each time over the text as it stands. */
  private async change(path: string, edit: (raw: string) => string | null): Promise<void> {
    if (this.ports.rewrite === undefined) {
      const next = this.edited(path, await this.readRaw(path), edit);
      if (next !== null) {
        await this.ports.writeAnnounced(path, next);
      }
      return;
    }
    let read = false;
    try {
      await this.ports.rewrite(path, (raw) => {
        read = true;
        return this.edited(path, raw, edit);
      });
    } catch (error) {
      throw read ? error : new ChatNoteMissingError(path);
    }
  }

  /** A change over the text as it stands; a new note somebody else wrote into is no longer only this store's. */
  private edited(path: string, raw: string, edit: (raw: string) => string | null): string | null {
    const next = edit(this.asChat(path, raw));
    if (this.unanswered.get(path) !== raw) {
      this.unanswered.delete(path);
    } else if (next !== null) {
      this.unanswered.set(path, next);
    }
    return next;
  }

  private enqueue<T>(path: string, op: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(path) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(op);
    this.queues.set(path, next);
    const settle = (): void => {
      if (this.queues.get(path) === next) {
        this.queues.delete(path);
      }
    };
    // Both branches: a `finally` would re-raise a failed op as an unhandled rejection; the caller gets it from `next`.
    void next.then(settle, settle);
    return next;
  }

  private now(): Date {
    return this.ports.now?.() ?? new Date();
  }

  /** Every caller's id is held to the chats folder before the note is read or written (review of req-944). */
  private async hold(id: string): Promise<void> {
    if (!(await this.holds(id))) {
      throw new NotInChatsFolderError(id);
    }
  }

  /** Whether `id` names a chat note inside the chats folder — the check every read and write passes (req-945). */
  async holds(id: string): Promise<boolean> {
    const path = attachmentPath(id);
    return path !== null && path === id && id.toLowerCase().endsWith('.md') && isChatNotePath(id, await this.chatsDir());
  }

  private async chatsDir(): Promise<string> {
    return (await this.ports.chatsDir?.()) ?? DEFAULT_CHATS_DIR;
  }

  private async readRaw(path: string): Promise<string> {
    try {
      return await this.ports.read(path);
    } catch {
      throw new ChatNoteMissingError(path);
    }
  }

  private asChat(path: string, raw: string): string {
    if (readChatNoteFrontmatter(raw).kind !== CHAT_KIND) {
      throw new NotAChatNoteError(path);
    }
    return raw;
  }

  private async freePath(dateStr: string, firstQuestion: string): Promise<string> {
    const chatsDir = await this.chatsDir();
    const existing = new Set(await this.ports.listMarkdownFiles(chatsDir));
    return uniqueChatPath(chatNotePathFor(dateStr, slugifyChatTitle(firstQuestion), chatsDir), existing);
  }
}

function metaOf(path: string, view: ChatNoteView): ConversationMeta {
  return {
    id: path,
    title: view.frontmatter.title ?? path,
    updated: view.frontmatter.updated,
    ...(view.frontmatter.note !== null ? { document: view.frontmatter.note } : {}),
    ...(view.frontmatter.about === undefined ? {} : { about: view.frontmatter.about }),
  };
}

/** First free-form line of the first question becomes the note title. */
function firstTitle(question: string): string {
  const line = (question ?? '').split('\n').map((l) => l.trim()).find((l) => l !== '');
  return line ?? 'Chat';
}

function toDateStr(now: Date): string {
  const pad = (v: number): string => String(v).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function toTimestamp(now: Date): string {
  const pad = (v: number): string => String(v).padStart(2, '0');
  return `${toDateStr(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}
