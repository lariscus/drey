/**
 * The owner's chats with Pia on a page a plugin serves (SDK 1.276, ADR-0215): a plugin that shows a page of its own, on a
 * paired phone for instance, reads the chats here and passes on what he writes there. The Assistant holds them and
 * answers. A message from such a page is *away*: Drey's own tools for his notes and code, and what a window of Drey has
 * to ask him for, stay on the computer, whatever the plugin says. What the tool of a plugin answers follows its own rule
 * and marks.
 */
// eslint-disable-next-line drey/module-barrel -- the barrel leads inside Drey, which the types of the SDK must not
import type { ThingRef } from '../conversation/thing-key';
import type { DecisionDraft } from '../cards';
import type { Unsubscribe } from './main-plugin-api';

/**
 * `models-off`: language models are switched off in Drey. `off`: the Assistant is. `model`: what the owner reads for the
 * model that answers.
 * `profiles`: who can answer a new chat; absent: there is nothing to choose.
 */
export type OwnerChatsState = { readonly kind: 'on'; readonly model?: string; readonly profiles?: OwnerChatProfiles } | { readonly kind: 'models-off' } | { readonly kind: 'off' };

/** SDK 1.278: the profiles of Pia for a picker. His pick goes along as {@link OwnerChatMessage.profile}. */
export interface OwnerChatProfiles {
  /** In the order they were made. */
  readonly options: readonly { readonly id: string; readonly name: string }[];
  /** The one that answers the next message; none of `options` where it was deleted. */
  readonly selected: string;
}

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
  /** SDK 1.278: the profile that answered, where it was not the default one. */
  readonly profile?: string;
  readonly text: string;
  /** How many pictures went along with it. */
  readonly pictures?: number;
  /**
   * SDK 1.293: the files that stand in an answer and are there now, and the PDFs that came with a message from a page.
   * {@link OwnerChats.file} gives one. An answer to a message from a page brings none that no answer at the desk named.
   */
  readonly files?: readonly OwnerChatFileRef[];
  readonly rows: readonly OwnerChatRow[];
  readonly cards: readonly OwnerChatCard[];
  /** What the last answer asks, until he writes. */
  readonly questions?: readonly OwnerChatQuestion[];
  /** Something under it waits for him that only a window of Drey can show. */
  readonly atDesk?: true;
  /** The answer ended early. */
  readonly brokeOff?: true;
}

/** SDK 1.293. `picture`: it stands in the text as a picture. `file`: a picture, a PDF, a document or a calendar file to open. */
export interface OwnerChatFileRef {
  /** Names the file in this chat. It is no path. */
  readonly id: string;
  /** The name of the file. */
  readonly name: string;
  readonly kind: 'picture' | 'file';
  /** What stands for it in {@link OwnerChatTurn.text}: the target of a link or a picture as it is written there. */
  readonly refs: readonly string[];
}

/** SDK 1.293. `large`: it is over `IMAGE_DATA_TOTAL_BYTES`. */
export type OwnerChatFile = { readonly kind: 'file'; readonly name: string; readonly mime: string; /** Base64. */ readonly data: string } | { readonly kind: 'large' };

export interface OwnerChatView {
  readonly chat: OwnerChat;
  /** SDK 1.278: who answers the next message, as the owner reads it: the model, with the profile where the chat has another than the default. */
  readonly model?: string;
  /** SDK 1.278. Absent: there is nothing to choose. */
  readonly profiles?: OwnerChatProfiles;
  /** SDK 1.278: why the next message is not answered until he picks another profile, in the owner's words. */
  readonly refused?: string;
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
  /**
   * SDK 1.278: the id of the profile he picked, on the first message after the pick. It answers with its own model, and the
   * chat keeps it. Absent: the one the chat has, for a new chat the default one.
   */
  readonly profile?: string;
  /** What a new chat belongs to: a thing of your ability. */
  readonly about?: ThingRef;
  /** Things of your ability that go along with this message, as the mark above the field shows them. */
  readonly things?: readonly ThingRef[];
  /** What he picked of the questions of the last answer. `text` may be empty then. */
  readonly answers?: readonly OwnerChatAnswer[];
  /**
   * Pictures for Pia, at most `IMAGE_DATA_MAX_COUNT` of `IMAGE_DATA_MAX_BYTES` each. Drey keeps them beside the chat as
   * those of a window. One that did not reach the model is named in {@link OwnerChatSent}. SDK 1.293: a PDF too
   * (`application/pdf`); all of them together have `IMAGE_DATA_TOTAL_BYTES`.
   */
  readonly pictures?: readonly OwnerChatPicture[];
}

export interface OwnerChatPicture {
  /** What the owner knows it by. */
  readonly name: string;
  /** One of `IMAGE_DATA_TYPES`, or `application/pdf`. */
  readonly mime: string;
  /** Base64, without a `data:` prefix. */
  readonly data: string;
}

export interface OwnerChatAnswer {
  /** {@link OwnerChatQuestion.text}. */
  readonly question: string;
  /** The places of the options he picked. */
  readonly picked: readonly number[];
  /** His own words to it. */
  readonly own?: string;
}

/** SDK 1.283: a question of Pia's that waits for him in a chat, in the form of every question to the owner. */
export interface OwnerChatWaiting {
  readonly chat: string;
  /** What the chat is called. */
  readonly title: string;
  /** When she asked. With `chat` it names the answer that asks; what he picks in one answer goes back together. */
  readonly at: string;
  /** `ask.question` names the question in {@link OwnerChatAnswer}. */
  readonly ask: DecisionDraft & { readonly title: string; readonly question: string };
  /** She left something out and was asked this often to complete it. */
  readonly returns?: number;
}

/** SDK 1.283: his answers to the questions of one answer of Pia's, given beside the chat. */
export interface OwnerChatAnswering {
  /** As {@link OwnerChatMessage.key}. */
  readonly key: string;
  readonly chat: string;
  /** {@link OwnerChatWaiting.at}. */
  readonly at: string;
  /** All he answers of them: his message closes the others, as in the chat. */
  readonly answers: readonly OwnerChatAnswer[];
  /**
   * He pressed Send in a window of Drey. Then a window runs the turn, with all that a message from there may do.
   * Absent: he answered on a page of yours, and the turn is one of {@link OwnerChats.send}.
   */
  readonly desk?: true;
}

/** `over`: the questions no longer wait there, and nothing was sent. */
export type OwnerChatAnswered = OwnerChatSent | { readonly kind: 'over' };

export type OwnerChatSent =
  /** The turn is over and stands in the chat. `left`: which pictures Pia did not get and why, in the owner's words. */
  | { readonly kind: 'answered'; readonly chat: string; readonly left?: string }
  /** Nothing of it is in a chat: his words belong back into the field. `text` says why, in the owner's words. */
  | { readonly kind: 'refused'; readonly why: 'off' | 'models-off' | 'stopped' | 'failed'; readonly text: string }
  /**
   * Drey has the message, there is no answer, and it is not begun again: Drey ended while it worked on it, or it could
   * not be taken out of the chat. `chat`: it stands there; null: nobody can say whether it stands in a chat.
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
  /** The list, or what `state` answers, may be another. SDK 1.278: the profiles too, so read the chat in front again. */
  | { readonly kind: 'chats' }
  /** The chat has to be read again. */
  | { readonly kind: 'chat'; readonly chat: string }
  /** A turn runs, his words stand in the chat, or she answers by herself (ADR-0227). `key`: of a message that came through `send`. */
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
  /**
   * SDK 1.293: a file of {@link OwnerChatTurn.files} by its id. The chat and the place of the file are judged again. Null:
   * no file of that id stands in the chat, or it may not be read any more.
   */
  file(chat: string, id: string): Promise<OwnerChatFile | null>;
  /** Resolves when the turn is over; a window and a page on one chat wait for each other. */
  send(message: OwnerChatMessage): Promise<OwnerChatSent>;
  /**
   * SDK 1.283: the questions of Pia's that wait in the chats of {@link list}. One is over when he wrote in the chat after
   * it, or the chat is gone. `chats` of {@link onChange} says that there may be others.
   */
  waiting(): Promise<readonly OwnerChatWaiting[]>;
  /** SDK 1.283: sends his answers into the chat as one message, once. Resolves when Pia's answer to it is over. */
  answer(answering: OwnerChatAnswering): Promise<OwnerChatAnswered>;
  /** Ends what runs in the chat, a turn of a window too. False: nothing does. */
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
