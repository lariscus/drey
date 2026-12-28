/**
 * What a conversation over the base's chat notes (SDK 1.175, req-962, ADR-0133) is made of: a message about to
 * go out, the running turn's stream, an answer. The conversation itself is `ModelConversation` in `plugin-api.ts`,
 * beside the cards and messages it hands out, which this DOM-free folder cannot name.
 */
// eslint-disable-next-line drey/module-barrel -- the SDK names types only; through the barrel they would lead to Drey's inside (scripts/packages/guards.mjs)
import type { ChatNoteTurn } from './chat-note/types';
import type { WebTabPage } from '../plugin-api/web-tabs';
import type { TurnRequest, WaitingPicture } from './responder';

/** The responder every chat note belongs to (no note names another): the Assistant's, the default one of ADR-0133. */
export const DEFAULT_RESPONDER_ID = 'assistant';

/** What a responder adds to the words of a turn. `vaults` is asked of every turn: none is sent without saying which it opens. */
export type ModelTurnParts = Pick<TurnRequest, 'note' | 'attachments' | 'blocks' | 'web'> & { readonly vaults: readonly string[] };

/** One message about to go out, as `prepare` gets it. */
export interface ModelAsk {
  readonly text: string;
  /** The document (doc key) a new chat binds to; null = none. */
  readonly document: string | null;
  /** SDK 1.268: the thing a new chat belongs to; absent: none. */
  readonly about?: string;
  /** The turn the base host handed over whole; absent = the conversation asks by itself (a Retry, an opening). */
  readonly turn?: TurnRequest;
  /** What the caller of `ask` gave for the responder alone. */
  readonly data?: unknown;
  /** Stop, also while this is prepared. */
  readonly signal: AbortSignal;
}

/** An answer of this conversation's open chat, as `cards` gets it. */
export interface ModelTurn {
  /** The id its message has; the id of each of its cards begins with it and a dot. */
  readonly id: string;
  readonly chat: string;
  readonly turn: Readonly<ChatNoteTurn>;
  /** What follows it in the chat (the owner's next message); absent = it is the last. */
  readonly next?: Readonly<ChatNoteTurn>;
}

/** The buttons of the base's messages (`ConversationTarget.actOnMessage`); `copy` is the host's. */
export const MODEL_ACTION = { replay: 'replay', retry: 'retry', insert: 'insert', copy: 'copy' } as const;

/** A tool call of the running turn. */
export interface RunningTool {
  readonly id: string;
  readonly name: string;
  readonly argsJson: string;
  readonly state: 'running' | 'done' | 'failed';
  /** The page it reads in a tab. */
  readonly page?: WebTabPage;
  /** The picture it waits for the owner with. */
  readonly picture?: WaitingPicture;
}

/** SDK 1.246: the running turn as the responder makes its live cards of it. */
export interface ModelRunningTurn {
  /** The id its message has; the id of each of its cards begins with it and a dot. */
  readonly id: string;
  readonly tools: readonly RunningTool[];
}

/** The running turn's stream. */
export interface StreamingTurn {
  readonly taskId: string;
  readonly text: string;
  /** The model's reasoning as it streams in (req-371), '' when there is none yet. */
  readonly reasoning: string;
  readonly tools: readonly RunningTool[];
}

/** What a chat is placed on: a document or a thing of an ability (its chats; a new one binds to it), or a day (the chats begun then, unbound). */
export type ModelChatPlace = { readonly document: string } | { readonly about: string } | { readonly day: string };

export interface ModelAskOptions {
  /** The base host's whole turn: its parts ride instead of the responder's own. */
  readonly turn?: TurnRequest;
  /** Handed to `prepare` as it is. */
  readonly data?: unknown;
  readonly signal?: AbortSignal;
  /** It answers something drawn in the chat: not taken while the next chat is still being read. */
  readonly onScreen?: boolean;
}
