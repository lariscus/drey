/**
 * Abilities (SDK 1.267, ADR-0204): what a plugin adds to Pia in one registration, `ctx.abilities.register`. Every part
 * but the id and the name is optional. The guide goes into the registry behind `ctx.guides`. The tools run on a way of
 * their own, which holds the rule of each: they never come with the tool groups of `ctx.tools`. The registry is Drey's:
 * with Pia switched off an ability stays registered, nothing of it is called, and its tools marked `mcp` go on answering
 * connected programs.
 *
 * ```ts
 * ctx.abilities.register({
 *   id: 'bookmarks',
 *   name: 'Bookmarks',
 *   tools: [{
 *     name: 'bookmark_find',
 *     title: 'Find bookmarks',
 *     description: 'Finds saved bookmarks by words of their title.',
 *     parameters: { type: 'object', properties: { words: { type: 'string' } }, required: ['words'] },
 *     does: 'reads',
 *     run: async ({ words }) => (await find(String(words))).join('\n'),
 *   }],
 * });
 * ```
 */
import type { ToolParameters } from '../llm';
import type { PluginGuide } from './guides';
import type { Unsubscribe } from './main-plugin-api';

/**
 * What a call leaves behind. Drey derives from it whether the owner is asked first; a plugin can only ask more often.
 * - `reads`: nothing. The same call can be made again.
 * - `prepares`: something that has no effect before the owner confirms it: a draft, a plan, a question to somebody who
 *   only looks.
 * - `changes`: something is different afterwards, or goes on by itself from here: a value, a schedule, started work.
 * - `deletes`: something is gone.
 *
 * A word this Drey does not know counts as `deletes`.
 */
export type AbilityEffect = 'reads' | 'prepares' | 'changes' | 'deletes';

/**
 * What of a call leaves this computer. Both are closed in a chat that read something private.
 * - `model`: words go to a model other than the chat's, or are kept where other models read them later.
 * - `world`: they reach the internet or a service outside. Such a call needs the Web button, and one that runs without a
 *   card is asked about until the owner chose *Always allow* for this tool.
 *
 * A word this Drey does not know counts as `world`.
 */
export type AbilityOutside = 'model' | 'world';

/** A tool's arguments, checked against its `parameters` before the plugin sees them. */
export type AbilityArgs = Readonly<Record<string, unknown>>;

/**
 * A file whose text stands in a text for the model. `of: 'name'`: its name alone. `of: 'folder'`: something of the files
 * below that folder, and it is not known of which.
 */
export interface AbilityFile {
  readonly vaultId: string;
  /** Vault-relative. */
  readonly path: string;
  readonly of?: 'name' | 'folder';
}

/**
 * A text for the model with where it comes from. Drey judges it before the model gets it: a file in a closed folder
 * holds the whole text back, one in a *Private* folder makes the chat private, one in a folder of text from others
 * marks the chat. Say what is in the text; do not judge it yourself.
 */
export interface AbilityText {
  readonly text: string;
  /** The files it holds something of; `[]`: none. */
  readonly files: readonly AbilityFile[];
  /** It holds something private that lies in no file of a vault. */
  readonly private?: true;
  /**
   * Who wrote text of others in it, by the names the owner reads. Absent: nobody, but for a call that reaches the
   * `world`, whose answer then counts as text from others under the ability's name. `[]` says that every word is the
   * plugin's or the owner's own.
   */
  readonly foreign?: readonly string[];
}

/** SDK 1.286: a picture for the model. Drey draws it anew, so nothing but what is seen goes out. */
export interface AbilityPicture {
  /** A PNG, JPEG, WebP or GIF. */
  readonly bytes: Uint8Array;
  /** What the owner and the model read as its name: `Viewport`. */
  readonly name: string;
  /** The file it lies in. Without one the owner sees it in the chat only until Drey quits. */
  readonly file?: Pick<AbilityFile, 'vaultId' | 'path'>;
}

export interface AbilityAnswer extends AbilityText {
  /**
   * SDK 1.286 (ADR-0228): the model sees it with this answer, and the owner under its step. It is judged with the text. A model
   * without sight, and a call that no model waits for, get a sentence in its place, which Drey adds to `text`.
   */
  readonly picture?: AbilityPicture;
  /** The call failed; `text` says how to correct it. */
  readonly isError?: true;
  /** Things of the ability ({@link AbilityThings}) shown under the answer, each a row with its title and its state now. */
  readonly shows?: readonly string[];
  /**
   * SDK 1.277: things that bring the owner an answer later, because he asked for it with this call. Once your `news` lists
   * one as `done`, Pia says it in the chat the call ran in. SDK 1.285: and she answers him with their `outcome`.
   */
  readonly reports?: readonly string[];
  /** SDK 1.272: what this call did, in place of the tool's title in the step's row: `Read the changes`. */
  readonly title?: string;
  /** A few words at the end of the step's row, for the owner: `3 files`. */
  readonly brief?: string;
}

/** What a reading for a message knows of it. */
export interface AbilityRequest {
  /** The workspace the chat's message was sent from; a click on a card runs in the one of its card. Null: none is open. */
  readonly workspaceId: string | null;
  /** The vaults the chat reaches; empty: none. */
  readonly vaultIds: readonly string[];
  /** Whether the model may read *Private* folders. Drey judges the answer in any case. */
  readonly mayReadPrivate: boolean;
  /** SDK 1.278: the id of the profile that answers; absent: nobody answers with one, as in a click or a call over MCP. */
  readonly profile?: string;
  /**
   * SDK 1.276 (ADR-0215): the message, or the click, comes from a page outside Drey, where Drey's own tools
   * for his notes and code are closed. What your tool answers there is your rule: what should stay on the computer, leave
   * out and say so. The marks of the files in the answer hold as in every call.
   */
  readonly away?: true;
  readonly signal: AbortSignal;
}

export interface AbilityCall extends AbilityRequest {
  /** One id for each call. The card of a call and the click on it have the same. */
  readonly id: string;
  /** `chat`: the model called. `click`: the owner pressed the card, maybe days later: check that it still fits. `program`: a program connected over MCP. */
  readonly from: 'chat' | 'click' | 'program';
  /** The sources of text from others the chat had read. Keep them with what you store or hand on. */
  readonly foreign: readonly string[];
  /** SDK 1.286: the chat had read something private. What the model wrote may hold words of it. */
  readonly private?: true;
}

/**
 * The card for a call that needs a click. Drey adds the button, the sources of text from others and the whole input. It is
 * made again at the click: where anything of it differs, the new card is shown and nothing runs.
 */
export interface AbilityCard {
  readonly title: string;
  readonly text?: string;
  /** The button's label: what the click does. */
  readonly button: string;
}

export interface AbilityTool {
  /**
   * Letters, digits, `_`, at most 64. Prefix it with your plugin: a name another tool has is refused and logged. With the
   * ability's id it is what the owner's *Always allow* is kept by, so another name is asked about again.
   */
  readonly name: string;
  /** The owner's words for a call, from the plugin's catalog: `Read the changes`. */
  readonly title: string;
  /**
   * For the model: what the tool does and answers. It is all a connected program gets, so it has to be understood
   * without Pia, her chat and her cards.
   */
  readonly description: string;
  readonly parameters: ToolParameters;
  /** The function is for one tool with several kinds of work, and is asked for each call. If it throws, the call counts as `deletes`. */
  readonly does: AbilityEffect | ((args: AbilityArgs) => AbilityEffect);
  /** Absent: nothing of a call leaves this computer. The function is asked for each call; if it throws, the call counts as `world`. */
  readonly outside?: AbilityOutside | ((args: AbilityArgs) => AbilityOutside | null);
  /** The owner is asked before every call, also where Drey would not ask. */
  readonly asks?: true;
  /**
   * SDK 1.286 (ADR-0228): `run` itself asks the owner, inside the answer, before it changes anything he has not allowed, and
   * the model goes on with what came of it. A call that `changes` then gets no card. Only for work the model has to see the result
   * of before it can go on. It counts for nothing where the tool deletes, `asks`, or the message comes from outside
   * Drey, where nobody sits before a question: then the card stands as ever.
   */
  readonly asksItself?: true;
  /** There before the guide is read: for the few tools a request cannot wait for. Without a guide all are. */
  readonly first?: true;
  /** Also on Drey's MCP server. */
  readonly mcp?: true;
  /**
   * SDK 1.276 (ADR-0215): the owner may press the card of such a call on a page outside Drey too. Absent, or where the
   * function throws: only in a window of Drey, and the page can put the card away.
   */
  readonly away?: true | ((args: AbilityArgs) => boolean);
  /**
   * Does the work, after the owner's click where one is needed. No time limit: his Stop aborts `signal`, and the chat
   * goes on without waiting for the answer. A throw reaches the model as `Error: <message>`. A plain string says that it
   * holds nothing of any file. Drey never runs a call again by itself.
   */
  run(args: AbilityArgs, call: AbilityCall): Promise<string | AbilityAnswer>;
  /** The card's words, or a text that says why the call cannot be made. Changes nothing. Absent: the title and the input. */
  card?(args: AbilityArgs, call: AbilityCall): Promise<AbilityCard | string>;
}

/** A thing of the plugin's as the owner sees it. */
export interface AbilityThing {
  readonly title: string;
  /** How it stands: `1 of 3 done`. */
  readonly state?: string;
}

/**
 * What the ability is about, one by one, each with a stable id. A thing stands as a row in a chat, and a chat can belong
 * to one: `ctx.abilities.openChat` opens it.
 */
export interface AbilityThings {
  /** As it is now; null: it is gone. */
  read(id: string): Promise<AbilityThing | null>;
  /** The owner pressed a row: show the thing in that window. */
  open?(id: string, windowId: number): void;
  /**
   * SDK 1.268: the thing a tab shows, by the key your plugin opened it with (`documents.addDoc`); null: none of yours.
   * While he looks at it, the thing goes along with his message, as a mark he can take off, and a chat he begins there
   * belongs to it.
   *
   * SDK 1.272: asked of a file open as text too, with its path as `key` and its vault. Where you name a thing, the page
   * goes along as that thing and not as a note.
   */
  ofTab?(key: string, vaultId?: string): string | null;
  /**
   * SDK 1.268: what the model should know of the thing, read anew for each message that carries it and never kept in the
   * chat. Judged like the answer of a tool. A plain string, and the five seconds, are as for `state`.
   */
  tell?(id: string, request: AbilityRequest): Promise<string | AbilityText | null>;
  /**
   * SDK 1.268: the ids of all things in whose chats something waits for the owner: a card, a report without a place, a
   * question. The whole list, for the workspace in front, at the start and whenever it changes. Lead there with
   * `openChat`.
   */
  waiting?(ids: readonly string[]): void;
  /**
   * SDK 1.275: all that waits for the owner now, is broken, or is the answer he asked for, in the workspace of `request`. Pia says each of it once by
   * herself, in the chat of the thing or in the one of the day; nothing else makes her speak. Read at the start and
   * whenever `onChange` tells, so nothing is lost while Drey is closed. `[]`: nothing waits. Null: you do not know yet.
   * SDK 1.276: an {@link AbilityNewsUnknown} in the list says it of one thing. The five seconds are as for `state`.
   */
  news?(request: AbilityRequest): Promise<readonly (AbilityNews | AbilityNewsUnknown)[] | null>;
  /**
   * SDK 1.285 (ADR-0227): what came of a thing the owner ordered in a chat (`AbilityAnswer.reports`), whole, for the
   * answer Pia then gives by herself: its report, why it failed or stopped, or what it waits for. Null: it is still at
   * work, or you do not know yet. Read again whenever `onChange` tells. Once every thing he ordered with one message has
   * an outcome, she answers, once. Judged like the answer of a tool; a plain string, and the five seconds, are as for
   * `state`. Absent: nothing comes of it that she could read.
   */
  outcome?(id: string, request: AbilityRequest): Promise<string | AbilityText | null>;
}

/** SDK 1.276: you do not know yet what waits at this thing. What was said of it stays said, and nothing new is said of it. */
export interface AbilityNewsUnknown {
  /** The thing. */
  readonly id: string;
  readonly unknown: true;
}

/** SDK 1.275: something about a thing that the owner should know without asking. */
export interface AbilityNews {
  /** The thing. */
  readonly id: string;
  /**
   * `waits`: it goes on once he did something. `broken`: it stopped and does not go on by itself. `done` (SDK 1.277): the
   * answer he asked for is there. It is said only of a thing a call named in `reports`, in the chat of that call.
   */
  readonly why: 'waits' | 'broken' | 'done';
  /**
   * The occasion: `plan-2`. It is said once for as long as it stands on the list, whatever becomes of its text, and once
   * more when it comes back after it was gone.
   */
  readonly key: string;
  /**
   * What Pia says, a sentence or two for the owner, in your catalog's words. It is written as it stands, no model is asked,
   * and line breaks become spaces. Judged like the answer of a tool: where the model of the chat may not have it, the chat
   * says only that something waits, broke or is there.
   */
  readonly text: string | AbilityText;
}

/** SDK 1.282 (ADR-0224): something of the plugin's that Pia opens at once when the owner asks to see it: "Show me bed 4". */
export interface AbilityOpener {
  /** One word for the model, small letters and `-`: `bed`. One that Drey or another ability has is refused and logged. */
  readonly kind: string;
  /** For the model: what to give as its name: `a bed of the garden, by its number`. */
  readonly names: string;
  /**
   * Shows it in that window and changes nothing else. Called only in answer to a message of the owner's from there. The
   * answer is what the grey line in the chat names, after *Opened*: `Bed 4`. A throw reaches the model as
   * `Error: <message>`, so say why it cannot be shown.
   */
  open(name: string, windowId: number, request: AbilityRequest): Promise<string>;
}

export interface PluginAbility {
  /** `<plugin id>` or `<plugin id>.<name>`; another one, or a taken one, is refused and logged. */
  readonly id: string;
  /** What the owner reads as the source of a tool, in the words of the plugin's catalog. */
  readonly name: string;
  readonly tools?: readonly AbilityTool[];
  /**
   * When and how to use the tools, understood without Pia like their descriptions. The tools without `first` come into
   * a chat with its reading and stay. No rule may stand only here: a model can skip it.
   */
  readonly guide?: PluginGuide;
  /**
   * One line on how things stand, for every message; null: nothing to say. A plain string is in the plugin's own words
   * and holds nothing of any file. One that takes longer than five seconds or throws is left out, and the model is told.
   */
  state?(request: AbilityRequest): Promise<string | AbilityText | null>;
  readonly things?: AbilityThings;
  /** SDK 1.282: what of the plugin Pia opens by name. */
  readonly opens?: readonly AbilityOpener[];
  /** Tell Drey that things changed, so it reads the rows again. */
  onChange?(changed: () => void): Unsubscribe;
}
