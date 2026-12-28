/**
 * The owner's chats with Pia on a page a plugin serves (SDK 1.276, ADR-0215): a plugin that shows a page of its own, on a
 * paired phone for instance, reads the chats here and passes on what he writes there. The Assistant holds them and
 * answers. A message from such a page is *away*: his notes, the code of his projects and what a window of Drey has to
 * ask him for stay on the computer, whatever the plugin says.
 */
// eslint-disable-next-line drey/module-barrel -- the barrel leads inside Drey, which the types of the SDK must not
import type { ThingRef } from '../conversation/thing-key';
import type { Unsubscribe } from './main-plugin-api';

/**
 * `models-off`: language models are switched off in Drey. `off`: the Assistant is. `model`: what the owner reads for the
 * model that answers.
 */
export type OwnerChatsState = { readonly kind: 'on'; readonly model?: string } | { readonly kind: 'models-off' } | { readonly kind: 'off' };

export interface OwnerChat {
  readonly id: string;
  readonly title: string;
  /** Local time, `2026-12-28T14:32:00`; null: unknown. */
  readonly updated: string | null;
  /** The thing of an ability it belongs to. */
  readonly about?: ThingRef;
  /** It belongs to a note he has. */
  readonly ofNote?: true;
  /** Pia said something in it by herself that he has not seen. */
  readonly unread: boolean;
  /** An answer is being written. */
  readonly running: boolean;
}

/** A row under an answer: what an ability did, or a thing as it is now. A step of another tool has none: it may name a note. */
export type OwnerChatRow =
  | { readonly kind: 'step'; readonly title: string; readonly brief?: string }
  | { readonly kind: 'thing'; readonly thing: ThingRef; readonly title: string; readonly state?: string };

/** A call that waits for his click, or did. */
export interface OwnerChatCard {
  readonly id: string;
  readonly title: string;
  readonly text?: string;
  /** Absent: the page names the button. */
  readonly button?: string;
  readonly state: 'open' | 'running' | 'done' | 'failed' | 'unsure' | 'declined';
  /** It may be pressed on a page. Otherwise it can only be put away there. */
  readonly press: boolean;
  /** Hand it back with his click: it says what the card showed. */
  readonly seen: string;
}

export interface OwnerChatQuestion {
  readonly text: string;
  readonly options: readonly string[];
}

export interface OwnerChatTurn {
  /** `said`: Pia by herself, in words that are no Markdown. */
  readonly by: 'owner' | 'assistant' | 'said';
  readonly at: string | null;
  readonly text: string;
  readonly rows: readonly OwnerChatRow[];
  readonly cards: readonly OwnerChatCard[];
  /** What the last answer asks, until he writes. */
  readonly questions?: readonly OwnerChatQuestion[];
  /** Something under it waits for him that only a window of Drey can show. */
  readonly atDesk?: true;
  /** The answer ended early. */
  readonly brokeOff?: true;
}

export interface OwnerChatView {
  readonly chat: OwnerChat;
  readonly turns: readonly OwnerChatTurn[];
}

export interface OwnerChatMessage {
  /**
   * Made once for the message and the same for each try to send it. A message Drey took before is not taken again: the
   * answer is that of the first.
   */
  readonly key: string;
  /** Null: a new chat. */
  readonly chat: string | null;
  /** His own words. Hand over nothing else as his. */
  readonly text: string;
  /** What a new chat belongs to: a thing of your ability. */
  readonly about?: ThingRef;
  /** Things of your ability that go along with this message, as the mark above the field shows them. */
  readonly things?: readonly ThingRef[];
  /** What he picked of the questions of the last answer. `text` may be empty then. */
  readonly answers?: readonly OwnerChatAnswer[];
}

export interface OwnerChatAnswer {
  /** {@link OwnerChatQuestion.text}. */
  readonly question: string;
  /** The places of the options he picked. */
  readonly picked: readonly number[];
  /** His own words to it. */
  readonly own?: string;
}

export type OwnerChatSent =
  /** The turn is over and stands in the chat. */
  | { readonly kind: 'answered'; readonly chat: string }
  /** Nothing of it is in a chat: his words belong back into the field. `text` says why, in the owner's words. */
  | { readonly kind: 'refused'; readonly why: 'off' | 'models-off' | 'stopped' | 'failed'; readonly text: string }
  /**
   * Drey ended while it worked on this message, and does not begin it again. `chat`: it stands there without an answer;
   * null: nobody can say whether it stands in a chat.
   */
  | { readonly kind: 'cut'; readonly chat: string | null };

export interface OwnerChatClick {
  readonly chat: string;
  readonly card: string;
  /** {@link OwnerChatCard.seen}. */
  readonly seen: string;
  readonly does: 'press' | 'discard';
}

/**
 * What came of a click. `settled`: the chat says it. `changed`: nothing ran, and the card says something else by now.
 * `gone`: it waits no more. `desk`: it can only be pressed in a window of Drey. `refused`: nothing ran.
 */
export type OwnerChatClicked = { readonly kind: 'settled' | 'changed' | 'gone' | 'desk' } | { readonly kind: 'refused'; readonly text?: string };

export type OwnerChatEvent =
  /** The list, or what `state` answers, may be another. */
  | { readonly kind: 'chats' }
  /** The chat has to be read again. */
  | { readonly kind: 'chat'; readonly chat: string }
  /** A turn runs, his words stand in the chat. `key`: of a message that came through `send`. */
  | { readonly kind: 'began'; readonly chat: string; readonly key?: string }
  /** A piece of the answer, of a turn that came through `send`. */
  | { readonly kind: 'words'; readonly chat: string; readonly text: string }
  | { readonly kind: 'ended'; readonly chat: string };

/** What the Assistant hands over with `ctx.chats.hold`, and what the page's plugin calls. */
export interface OwnerChats {
  state(): Promise<OwnerChatsState>;
  /** Those of the workspace in front, the newest first. */
  list(): Promise<readonly OwnerChat[]>;
  /** Null: it is not there. */
  read(chat: string): Promise<OwnerChatView | null>;
  /** Resolves when the turn is over; a window and a page on one chat wait for each other. */
  send(message: OwnerChatMessage): Promise<OwnerChatSent>;
  /** Ends the turns of the chat that came through `send`. False: none runs. */
  stop(chat: string): Promise<boolean>;
  /** He sees the chat. */
  seen(chat: string): Promise<void>;
  click(click: OwnerChatClick): Promise<OwnerChatClicked>;
  onChange(listener: (event: OwnerChatEvent) => void): Unsubscribe;
}

/** `ctx.chats`. */
export interface PluginOwnerChats extends OwnerChats {
  /** Hands over the chats. Refused and logged for every plugin but `assistant`. */
  hold(chats: OwnerChats): Unsubscribe;
}
