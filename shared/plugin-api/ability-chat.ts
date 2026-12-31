/**
 * The other side of abilities (SDK 1.267, ADR-0204): what the plugin that holds the conversation with the owner needs to
 * offer them. Drey holds the rules. The conversation keeps the cards and the marks of its chat, and hands over his click.
 */
import type { AbilityArgs, AbilityEffect, AbilityFile, AbilityNews, AbilityNewsUnknown, AbilityOpener, AbilityOutside, AbilityRequest, AbilityThing, PluginAbility } from './abilities';
import type { Unsubscribe } from './main-plugin-api';

/** A call that waits for the owner's click: what its card shows, and all that the click needs. The chat keeps it as it is. */
export interface AbilityAsk {
  readonly id: string;
  readonly ability: string;
  /** The ability's name, as the owner reads it. */
  readonly source: string;
  readonly tool: string;
  readonly args: AbilityArgs;
  readonly title: string;
  readonly text?: string;
  /** Absent: the plugin made no card of its own, and the conversation names the button. */
  readonly button?: string;
  readonly does: AbilityEffect;
  readonly outside?: AbilityOutside;
  /** The workspace the click runs in; null: none was open. */
  readonly workspaceId: string | null;
  /** The sources of text from others the chat had read when the model wrote the input. */
  readonly foreign: readonly string[];
}

/** What a call that ran leaves in the chat's record. */
export interface AbilityDone {
  readonly ability: string;
  /** The owner's words for the call. */
  readonly title: string;
  readonly brief?: string;
  readonly shows?: readonly string[];
  /** SDK 1.277: the things that bring him an answer later (`AbilityAnswer.reports`). */
  readonly reports?: readonly string[];
  /** SDK 1.285: the picture the model was shown with the answer. `vaultId` is `ability` where it lies in no file. */
  readonly picture?: { readonly vaultId: string; readonly path: string; readonly hash: string };
  /** The files its answer holds something of: they are judged again when the answer is sent again. */
  readonly files: readonly AbilityFile[];
}

/** `MainChatOptions.abilities`: the call is a turn of a chat the owner sees, and takes the abilities. */
export interface AbilityConversation {
  /** The guides the model read in earlier answers of the chat, by their ids. */
  readonly guidesRead: readonly string[];
  /** The owner pointed at an element of a web page in this chat: then nothing is prepared without his click either. */
  readonly pointed: boolean;
  /** A call waits for his click. The model is told so and goes on. */
  onAsk(ask: AbilityAsk): void;
  /** The tool call that runs now has answered. */
  onDone(done: AbilityDone): void;
}

/** The owner's click on a card. */
export interface AbilityPress {
  readonly ask: AbilityAsk;
  /** The reader of the chat, and whether it read something private by now. */
  readonly mayReadPrivate: boolean;
  readonly private: boolean;
  /** SDK 1.276: he pressed it on a page outside Drey. */
  readonly away?: true;
  /** His Stop. */
  readonly signal: AbortSignal;
  /** Called when all is checked, right before the tool runs. A rejection keeps it from running, and `press` rejects then, and at a Stop before the tool runs. */
  readonly starting: () => Promise<void>;
}

/**
 * Nothing ran. `gone`: the plugin or the tool is not there. `workspace`: the card's workspace is not there. `private`: the
 * chat read something private since. `input`: the tool takes another input by now. `said`: the plugin says why, in `text`.
 * `desk` (SDK 1.276): the card can only be pressed in a window of Drey.
 */
export interface AbilityRefused {
  readonly kind: 'refused';
  readonly why: 'gone' | 'workspace' | 'private' | 'input' | 'said' | 'desk';
  readonly text?: string;
}

export type AbilityPressed =
  /** It ran. `text` is what the model may read of the answer. */
  | { readonly kind: 'done'; readonly text: string; readonly failed: boolean; readonly private: boolean; readonly foreign: readonly string[]; readonly done: AbilityDone }
  /** Nothing ran: the card would say something else by now. The marks are of the new card's words. */
  | { readonly kind: 'changed'; readonly ask: AbilityAsk; readonly private: boolean; readonly foreign: readonly string[] }
  | AbilityRefused
  /** It was stopped, or the plugin went, while it ran: it may have been done. */
  | { readonly kind: 'unsure' };

/** A line on how things stand, judged for the reader of the message. */
export interface AbilityState {
  readonly ability: string;
  /** For the model; null: the reading failed. Of a thing whose text is held back: why. */
  readonly text: string | null;
  readonly private: boolean;
  readonly foreign: readonly string[];
  /** SDK 1.268: the text of a thing is held back from this reader, or could not be read to judge it, so the thing is not named to it either. */
  readonly closed?: true;
}

/** SDK 1.275: what an ability has to say by itself, judged for the reader. */
export interface AbilityNewsList {
  readonly ability: string;
  /** Null: the plugin does not know yet, or could not be asked. */
  readonly news: readonly (AbilityNewsSaid | AbilityNewsUnknown)[] | null;
}

export interface AbilityNewsSaid extends Pick<AbilityNews, 'id' | 'why' | 'key'> {
  /** In one line; null: held back from this reader. */
  readonly text: string | null;
  readonly private: boolean;
  readonly foreign: readonly string[];
}

/** SDK 1.284: what came of a thing he ordered, judged for the reader. */
export interface AbilityOutcome {
  /** Null: held back from this reader, or the plugin has nothing to read. */
  readonly text: string | null;
  readonly private: boolean;
  readonly foreign: readonly string[];
  readonly files: readonly AbilityFile[];
}

/** SDK 1.268: the chats that belong to things, from the plugin that keeps the chats. */
export interface AbilityChats {
  /** Shows the newest chat of the thing in that window, or a new one that belongs to it. */
  open(ability: string, id: string, windowId: number): void;
  /** SDK 1.277: shows the newest general chat of today in that window, or a new one. */
  openDay(windowId: number): void;
  /** The things of the ability in whose chats something waits for the owner. */
  waiting(ability: string): Promise<readonly string[]>;
  /** Told when `waiting` may answer otherwise. */
  onWaiting(changed: () => void): Unsubscribe;
}

/** SDK 1.282: what the owner asked to see, and where. */
export interface AbilityOpenRequest extends AbilityRequest {
  readonly kind: string;
  readonly name: string;
  /** The window he wrote in. */
  readonly windowId: number;
}

/** SDK 1.282: `title` is what stands open. `why`: nothing opened, for the model. */
export type AbilityOpened = { readonly ability: string; readonly title: string } | { readonly why: string };

/** `ctx.abilities`. All but `register`, `openChat` and `openDay` is for the plugin that holds the conversation. */
export interface PluginAbilities {
  /**
   * Never throws: a part that cannot be taken is left out and logged. The ability goes with the plugin. Once the plugin
   * is switched off, nothing of it is called any more, also in an answer that is being written.
   */
  register(ability: PluginAbility): Unsubscribe;
  /**
   * SDK 1.268: shows the chat of a thing of your ability in that window: its newest one, or a new one that belongs to it.
   * False: the owner has no assistant switched on, or the ability is not yours.
   */
  openChat(ability: string, id: string, windowId: number): boolean;
  /** SDK 1.277: shows the newest general chat of today in that window, or a new one. False: no assistant is switched on. */
  openDay(windowId: number): boolean;
  /** SDK 1.276: whether the card of this call may be pressed on a page outside Drey. */
  pressedAway(ask: AbilityAsk): boolean;
  /** The lines of all abilities for one message. */
  states(request: AbilityRequest): Promise<readonly AbilityState[]>;
  /** SDK 1.275: what waits or is broken by now, of every ability that says so. */
  news(request: AbilityRequest): Promise<readonly AbilityNewsList[]>;
  /** SDK 1.284: what came of a thing. Null: it is still at work, or nobody can say now. */
  outcome(ability: string, id: string, request: AbilityRequest): Promise<AbilityOutcome | null>;
  press(press: AbilityPress): Promise<AbilityPressed>;
  /** A thing as it is now; null: it is gone, or its plugin is. */
  thing(ability: string, id: string): Promise<AbilityThing | null>;
  openThing(ability: string, id: string, windowId: number): void;
  /** SDK 1.282: what the abilities of this turn let Pia open by name. */
  openers(): readonly Pick<AbilityOpener, 'kind' | 'names'>[];
  /** SDK 1.282: opens one in that window. Only in answer to the owner's own message. Rejects at a Stop. */
  openNamed(request: AbilityOpenRequest): Promise<AbilityOpened>;
  /** SDK 1.268: the thing a tab shows; null: none. */
  thingOfTab(key: string, vaultId?: string): { readonly ability: string; readonly id: string } | null;
  /** SDK 1.268: what the plugin says of a thing for one message, `text` empty where it says nothing. Null: the ability is gone. */
  told(ability: string, id: string, request: AbilityRequest): Promise<AbilityState | null>;
  /** SDK 1.268: hands over the chats that belong to things. Refused and logged for every plugin but `assistant`. */
  holdChats(chats: AbilityChats): Unsubscribe;
  /** Whether a tool is there that reaches the internet, or may: then the Web button has something to open. */
  reachesWorld(): boolean;
  /** Called when things changed or an ability came or went. */
  onChange(listener: () => void): Unsubscribe;
}
