/**
 * The chat-note store's contract (ADR-0048, ADR-0133, req-877): the store port plus what only a chat note can do
 * — the provider session and the model in its frontmatter, an edit's outcome on the last answer, "restart from
 * here", and its title. The base keeps the one instance over the chats folder; a plugin reaches it through
 * `ctx.conversations.chatNotes` (SDK 1.153).
 */
import type { ConversationStore, SetTitleOptions } from './conversation-store';
import type { NewConversation, StoredConversation } from './conversation';
// eslint-disable-next-line drey/module-barrel -- the SDK names types only; through the barrel they would lead to Drey's inside (scripts/packages/guards.mjs)
import type { ChatCardEntry, ChatMemoryEntry, ChatNoteTurn, ChatNoteView } from './chat-note/types';
// eslint-disable-next-line drey/module-barrel -- as above
import type { ReportAt, ReportOutcome } from './chat-note/report';
import type { ChosenModel } from '../plugin-api/profiles';

/** The id of the base's chat-note store. */
export const CHAT_NOTE_STORE_ID = 'chat-notes';

/** A new chat note: the first question, and the provider and model its frontmatter names. */
export interface NewChatNote extends NewConversation {
  readonly provider: string;
}

/** A chat note read back: the parsed note (frontmatter and turns) and what lists show of it. */
export type ChatNoteConversation = ChatNoteView & StoredConversation<ChatNoteTurn>;

/** Frontmatter fields a turn append may bump besides `updated:`. */
export interface ChatNotePatch {
  readonly model?: string;
  /** SDK 1.202: the provider that answered; `session` is one of its own. */
  readonly provider?: string;
  /** The provider-side session; `null` removes the key. */
  readonly session?: string | null;
  /** SDK 1.241: the effort level the owner picked for the chat; `null` removes the key. */
  readonly effort?: string | null;
  /** SDK 1.278: the id of the profile that answers from here on. */
  readonly profile?: string;
  /** SDK 1.278: the model the owner picked for the chat; `null` removes it. */
  readonly pickedModel?: ChosenModel | null;
}

/** The owner's decision on a proposed edit, recorded on the last answer. */
export interface ChatEditOutcome {
  readonly path: string;
  readonly applied: boolean;
  /** The document as it stands after an applied edit. */
  readonly after?: string;
}

/**
 * SDK 1.181 (D-313): what a restart did to a chat note — `cut`, or `moved`: the note from that place on is no longer
 * what the window showed (it was written elsewhere), so nothing was cut.
 */
export type ChatCut = 'cut' | 'moved';

const sameWords = (a: string, b: string): boolean => a.replace(/\r\n/g, '\n').trim() === b.replace(/\r\n/g, '\n').trim();

/**
 * D-313 (and its review): the note from `turnIndex` to its end is exactly what was shown — the owner's message first,
 * then every turn after it, as many and with the same words. A turn put before it moves the index; one put after it
 * lengthens the tail; either way nothing is cut.
 */
export function holdsShown(turns: readonly ChatNoteTurn[], turnIndex: number, shown: readonly string[]): boolean {
  const tail = turns.slice(turnIndex);
  return turns[turnIndex]?.role === 'user' && tail.length === shown.length && tail.every((turn, at) => sameWords(turn.text, shown[at]!));
}

export interface ChatNoteStore extends ConversationStore<ChatNoteTurn, NewChatNote> {
  read(id: string): Promise<ChatNoteConversation>;
  /** Appends a turn and bumps `updated:` (plus the given fields). */
  append(id: string, turn: ChatNoteTurn, patch?: ChatNotePatch): Promise<void>;
  /** Adds the edit's outcome to the last answer's ```drey-tool fence and bumps `updated:`. */
  appendEditOutcome(id: string, outcome: ChatEditOutcome): Promise<void>;
  /**
   * Drops every turn from `turnIndex` on and clears the provider session (the next turn full-replays). SDK 1.181
   * (D-313): with `shown` — the words (`text`) of every turn from `turnIndex` to the end, as the caller saw them — only
   * while the note's tail is exactly that, the owner's message first; else nothing is cut and it answers `moved`.
   */
  truncateFrom(id: string, turnIndex: number, shown?: readonly string[]): Promise<ChatCut>;
  /**
   * SDK 1.202: takes back a note this store created (to the recycle bin) whose first turn failed: only while no answer
   * was ever written into it and it still holds, byte for byte, what the store wrote. Answers whether it went.
   */
  discardNew(id: string): Promise<boolean>;
  /**
   * D-293 (SDK 1.199): records in the note that a turn of the chat read a *Private* folder (`readPrivate: true`), at once
   * and for good: the turn may fail, and what it wrote be cut. False when the note cannot carry it.
   */
  markPrivate(id: string): Promise<boolean>;
  /**
   * SDK 1.226 (ADR-0152): adds to the note what the chat read of text from others (`readForeign:`), at once and for good:
   * the text, or what was made of it, stays in the conversation. False when the note cannot carry it.
   */
  markForeign(id: string, sources: readonly string[]): Promise<boolean>;
  /**
   * SDK 1.248: records what became of a report of the chat (`shared/conversation/chat-note/report.ts`): it became a note,
   * and the chat lets go of its text, or it stays in the answer. False when it is settled already or gone.
   */
  settleReport(id: string, at: ReportAt, outcome: ReportOutcome): Promise<boolean>;
  /**
   * SDK 1.267 (ADR-0204): puts `card` in place of the chat's card with its id, while that one is still `from`. False
   * where it is not: another click came first, or the card is gone.
   */
  setCard(id: string, card: ChatCardEntry, from: ChatCardEntry['state']): Promise<boolean>;
  /** The same for a line of the memory (ADR-0208). */
  setMemory(id: string, entry: ChatMemoryEntry, from: ChatMemoryEntry['state']): Promise<boolean>;
  /** Renames the chat and bumps `updated:`, so lists re-sort; `ifTitle` as the port says (req-874). */
  setTitle(id: string, title: string, options?: SetTitleOptions): Promise<boolean>;
}
