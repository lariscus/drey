/** What the base host's panel, composer and thread read of the conversation on screen, and what they ask of it (`targets.ts` keeps it). */
import type {
  ConversationCard,
  ConversationCommand,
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
  /** What a chat without an id is about: the target's topic, or what a new chat is bound to. */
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
   * `topic` (req-396): one of the target's topics; absent = its day topic (SDK 1.97), else its current one.
   * `fresh` (req-585): a work arriving opens on its newest chat — the topic is turned to even when it is the
   * one on screen, so a chat opened from the history earlier does not stay.
   */
  select(id: string, topic?: string, fresh?: boolean): void;
  /** Like `select`, but an id not registered yet is taken when it appears (for a moment only). */
  request(id: string, topic?: string, fresh?: boolean): void;
  /** req-396: the active target's topic now; null for the model or a target without topics. */
  topic(): string | null;
  /** req-585 (SDK 1.97): the registered target that keeps the day's chats; else the general chat (SDK 1.174); null = none. */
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
  /** SDK 1.174: the composer parts of the conversation on screen — its own, or a guest's it takes; null = none. */
  side(): ConversationComposer | null;
  /** An open answer card (the last message's `choices`), or null. */
  choices(): ConversationCard | null;
  /**
   * The owner's message, as typed. SDK 1.169 (req-944): `chips`, the composer's chips that are on (the note, the
   * selection, a plugin's — their providers gather); `attachments`, what he attached. Absent: none.
   */
  send(text: string, options?: TargetSendOptions): Promise<boolean>;
  /** A card's button. Of a conversation with a `responder` it rejects when the target refused it (an answer not sent). */
  act(cardId: string, actionId: string, text?: string): Promise<void>;
  /**
   * D-153: a plain line's open (SDK 1.108) — `act(id, 'open')` on the active target, also while it works: it opens a view
   * and decides nothing, so it neither waits for a turn nor marks the target working, and the thread it returns is not taken.
   */
  openLine(id: string): Promise<void>;
  /** A new chat; nothing while a general chat (SDK 1.174, `responder`) runs a turn. */
  newThread(): Promise<void>;
  /**
   * A new chat of target `id` (SDK 1.174), on `topic` (absent: its current one). It goes on with the new chats of its
   * work left without a message in this run, and with their drafts.
   */
  openNew(id: string, topic?: string): Promise<void>;
  /** The chat on screen. */
  chat(): ChatAt;
  /** D-293: the chat the move `no` led to, on screen or not; null = no move of this run. */
  opened(no: number): ChatAt | null;
  /** req-784 (SDK 1.134): the active target's commands now; none for the model, a target without any, or while it works. */
  commands(): readonly ConversationCommand[];
  /** req-784: runs one of the active target's commands, as `act` runs a card's button (one at a time, the thread taken). */
  runCommand(id: string): Promise<void>;
  history(): Promise<readonly ConversationThreadMeta[]>;
  openThread(id: string): Promise<void>;
  /** req-693: a chat of target `id` — on `topic`, the session `threadId` (null = the topic's newest). */
  openChat(id: string, topic: string | undefined, threadId: string | null): Promise<void>;
  /** req-693: every chat of every target that lists its chats (SDK 1.123 `chats`) — the one chat list. A target that fails lists none. */
  chats(): Promise<readonly ListedChats[]>;
  subscribe(listener: () => void): () => void;
  destroy(): void;
}
