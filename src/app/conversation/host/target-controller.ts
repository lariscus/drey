/** What the base host's panel, composer and thread read of the conversation on screen, and what they ask of it (`targets.ts` keeps it). */
import type {
  ConversationComposer,
  ConversationTarget,
  ConversationThread,
  ConversationThreadMeta,
} from '../../../../shared/plugin-api/renderer';
import type { TargetSendOptions } from './send-parts';

/** A target's chats for the one list; `failed`: they could not be listed. */
export interface ListedChats {
  readonly target: ConversationTarget;
  readonly chats: readonly ConversationThreadMeta[];
  readonly failed?: boolean;
}

/** Which chat a target shows (D-293), by the move that led there (`openings.ts`). */
export interface ChatAt {
  /** The number of the move, unique in this run and above those of earlier ones. */
  readonly no: number;
  /** The chat; null = a new one, or one nobody could name yet. A chat asked for by name has it from the click on. */
  readonly id: string | null;
  /** What a chat without an id is about: what a new chat is bound to. */
  readonly work: string;
  /** It was read, and is a new chat. */
  readonly isNew: boolean;
  /** It is a new chat no turn went out in, so its draft may be written. */
  readonly mayStay: boolean;
  /** A turn that ended without naming a chat went out in it: nobody can say what it read, also once a later one names it. */
  readonly unclear: boolean;
}

export interface TargetController {
  /** `model` or a registered target's id. */
  activeId(): string;
  /** The active target; null for the model. */
  active(): ConversationTarget | null;
  /**
   * The target on its open chat, else on its newest.
   */
  select(id: string): void;
  /** Like `select`, but an id not registered yet is taken when it appears (for a moment only). */
  request(id: string): void;
  /** The general chat (SDK 1.174), which the panel starts on; null = none. */
  dayHolder(): string | null;
  /** SDK 1.67: true while any target has said something the owner has not looked at (the panel's dock icon, panel closed). */
  anyAttention(): boolean;
  /** SDK 1.67: the panel shows the active target's loaded thread -- the target takes what it said so far as seen. */
  lookedAt(): void;
  /** The active target's thread (with the owner's pending words appended); null for the model or while loading. */
  thread(): ConversationThread | null;
  /** True while the active target works on a message. */
  busy(): boolean;
  /** D-293: true while the target `id` works on a message, on screen or not. */
  busyOn(id: string): boolean;
  /** req-941: when the active target's work began (ms since the epoch), for the working line's clock; null while idle. */
  busySince(): number | null;
  /**
   * req-941 (SDK 1.166): the active target takes its thread's notice away; null when it cannot or while it works — a
   * dismiss that resolved after a send would put back the thread the send replaced (review of req-941).
   */
  noticeDismiss(): (() => void) | null;
  /** req-941 (SDK 1.166): the active target can take a message's own buttons (`actOnMessage`). */
  messageActions(): boolean;
  /** req-941: one of a message's own buttons, as `act` runs a card's (one at a time, the thread taken). */
  actMessage(messageId: string, actionId: string): Promise<void>;
  /** req-878: the active target's message can be stopped now (it works on one, and it stops — SDK 1.160). */
  stoppable(): boolean;
  /** req-878: Stop for the active target's message — the base aborts its turn. */
  stop(): void;
  /** SDK 1.174: the composer parts of the conversation on screen — null = none. */
  side(): ConversationComposer | null;
  /**
   * The owner's message, as typed. SDK 1.169 (req-944): `chips`, the composer's chips that are on (the note, the
   * selection, a plugin's — their providers gather); `attachments`, what he attached. Absent: none.
   */
  send(text: string, options?: TargetSendOptions): Promise<boolean>;
  /** A card's button. Of a conversation with a `responder` it rejects when the target refused it (an answer not sent). */
  act(cardId: string, actionId: string, text?: string): Promise<void>;
  /** A new chat; nothing while a general chat (SDK 1.174, `responder`) runs a turn. */
  newThread(): Promise<void>;
  /**
   * A new chat of target `id` (SDK 1.174). It goes on with the new chats of its work left without a message in this
   * run, and with their drafts.
   */
  openNew(id: string): Promise<void>;
  /** The chat on screen. */
  chat(): ChatAt;
  /** D-293: the chat the move `no` led to, on screen or not; null = no move of this run. */
  opened(no: number): ChatAt | null;
  history(): Promise<readonly ConversationThreadMeta[]>;
  openThread(id: string): Promise<void>;
  /** The chat `threadId` of target `id`. */
  openChat(id: string, threadId: string): Promise<void>;
  /** req-693: every chat of every target that lists its chats (SDK 1.123 `chats`) — the one chat list. A target that fails lists none. */
  chats(): Promise<readonly ListedChats[]>;
  subscribe(listener: () => void): () => void;
  destroy(): void;
}
