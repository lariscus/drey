/**
 * Abilities (ADR-0204): what a plugin adds to Pia in one registration, `ctx.abilities.register`. Every part but the id
 * and the name is optional. Tools and guide go into the registries behind `ctx.tools` and `ctx.guides`, so a name is
 * taken once for all of them. The registry is Drey's: with Pia switched off an ability stays registered, nothing of it
 * is called, and its tools marked `mcp` go on answering connected programs.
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

/** A tool's arguments, checked against its `parameters` before the plugin sees them. */
export type AbilityArgs = Readonly<Record<string, unknown>>;

/** A file whose text, or with `of: 'name'` whose name alone, stands in a text for the model. */
export interface AbilityFile {
  readonly vaultId: string;
  /** Vault-relative. */
  readonly path: string;
  readonly of?: 'name';
}

/**
 * A text for the model with where it comes from. Drey judges it before the model gets it: a file in a closed folder
 * holds the whole text back, one in a *Private* folder makes the chat private, one in a folder of text from others
 * marks the chat. Say what is in the text; do not judge it yourself.
 */
export interface AbilityText {
  readonly text: string;
  /** The files it holds something of; `[]`: none. Absent: Drey takes whatever in it looks like a path. */
  readonly files?: readonly AbilityFile[];
  /** It holds something private that lies in no file of a vault. */
  readonly private?: true;
  /**
   * Who wrote text of others in it, by the names the owner reads. Absent: nobody, but for a tool that reaches
   * `outside`, whose answer then counts as text from others under the ability's name. `[]` says that every word is the
   * plugin's or the owner's own.
   */
  readonly foreign?: readonly string[];
}

export interface AbilityAnswer extends AbilityText {
  /** The call failed; `text` says how to correct it. */
  readonly isError?: true;
  /** Things of the ability ({@link AbilityThings}) shown below the step, each a row with its title and its state now. */
  readonly shows?: readonly string[];
  /** A few words at the end of the step's row, for the owner: `3 files`. */
  readonly brief?: string;
}

/** What a reading for a message knows of it. */
export interface AbilityRequest {
  /** The vaults the chat reaches; empty: none. */
  readonly vaultIds: readonly string[];
  /** Whether the model may read *Private* folders. Drey judges the answer in any case. */
  readonly mayReadPrivate: boolean;
  readonly signal: AbortSignal;
}

export interface AbilityCall extends AbilityRequest {
  /** The same for a second attempt at the same call: what was done under it already is not done again. */
  readonly id: string;
  /** `chat`: the model called. `click`: the owner pressed the card, maybe days later: check that it still fits. `program`: a program connected over MCP. */
  readonly from: 'chat' | 'click' | 'program';
  /** The sources of text from others the chat had read. Keep them with what you store or hand on. */
  readonly foreign: readonly string[];
  /** The thing the chat belongs to, when it is one of this ability. */
  readonly thing?: string;
}

/** The card for a call that needs a click. Drey adds the button, the sources of text from others and the whole input. */
export interface AbilityCard {
  readonly title: string;
  readonly text?: string;
  /** The button's label: what the click does. */
  readonly button: string;
  /** Drawn by a renderer of the plugin's own (`api.conversations.registerCardRenderer`), above Drey's button. */
  readonly render?: { readonly renderer: string; readonly data: unknown };
}

export interface AbilityTool {
  /** Letters, digits, `_`, at most 64. Prefix it with your plugin: a name another tool has is refused and logged. */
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
  /** Something of the call leaves this computer, also to a model other than the chat's. Closed in a chat that read something private. */
  readonly outside?: true;
  /** The owner is asked before every call, also where Drey would not ask. */
  readonly asks?: true;
  /** There before the guide is read: for the few tools a request cannot wait for. Without a guide all are. */
  readonly first?: true;
  /** Also on Drey's MCP server. */
  readonly mcp?: true;
  /**
   * Does the work, after the owner's click where one is needed. No time limit: his Stop aborts `signal`, and the chat
   * goes on without waiting for the answer. A throw reaches the model as `Error: <message>`.
   */
  run(args: AbilityArgs, call: AbilityCall): Promise<string | AbilityAnswer>;
  /** The card's words, or a text that tells the model why the call cannot be made. Absent: the title and the input. */
  card?(args: AbilityArgs, call: AbilityCall): Promise<AbilityCard | string>;
}

/** A thing of the plugin's as the owner sees it. */
export interface AbilityThing {
  readonly title: string;
  /** How it stands: `1 of 3 done`. */
  readonly state?: string;
  /** A name of the app's icon set. */
  readonly icon?: string;
}

/**
 * What the ability is about, one by one, each with a stable id. A thing can stand as a row in a chat, as what the owner
 * has open above the message field, and as what a chat belongs to.
 */
export interface AbilityThings {
  /** As it is now; null: it is gone. */
  read(id: string): Promise<AbilityThing | null>;
  /** What the model gets when the thing goes along with a message: open, or the chat belongs to it. */
  about?(id: string, request: AbilityRequest): Promise<AbilityText | null>;
  /** The thing a tab of the plugin's shows, by the kind and key it was opened with; null: none. */
  ofTab?(tab: { readonly kind: string; readonly key: string }): string | null;
  /** The owner pressed a row: show the thing in that window. */
  open?(id: string, windowId: number): void;
}

/** Something that goes no further without the owner: the only reason Pia speaks by herself. News is none. */
export interface AbilityWait {
  /** The same as long as the same thing waits, also after a restart: it is told once. */
  readonly key: string;
  /** `decide`: something is ready for his yes or no. `answer`: somebody asked him. `stuck`: it failed, and only he can help. */
  readonly because: 'decide' | 'answer' | 'stuck';
  /** One sentence for the owner, in the plugin's own words: nothing private and nothing others wrote. */
  readonly say: string;
  readonly thing?: string;
}

export interface PluginAbility {
  /** `<plugin id>` or `<plugin id>.<name>`; another one, or a taken one, is refused and logged. */
  readonly id: string;
  /** What the owner reads as the source of a tool. */
  readonly name: string;
  readonly tools?: readonly AbilityTool[];
  /**
   * When and how to use the tools, understood without Pia like their descriptions. The tools without `first` come into
   * a chat with its reading, or with a thing of the ability, and stay. No rule may stand only here: a model can skip it.
   */
  readonly guide?: PluginGuide;
  /**
   * One line on how things stand, for every message, in the plugin's own words: nothing private and nothing others
   * wrote. Null: nothing to say. Drey records how much room it takes.
   */
  state?(request: AbilityRequest): Promise<string | null>;
  readonly things?: AbilityThings;
  /** All that waits for the owner now. Drey finds out what is new by the keys; a throw means unknown, not nothing. */
  waiting?(): Promise<readonly AbilityWait[]>;
  /** Tell Drey that things or what waits changed, so it reads them again. */
  onChange?(changed: () => void): Unsubscribe;
}

/** `ctx.abilities`. */
export interface PluginAbilities {
  /**
   * Never throws: a part that cannot be taken is left out and logged. The ability goes with the plugin. Once the plugin
   * is switched off, nothing of it is called any more, also in an answer that is being written.
   */
  register(ability: PluginAbility): Unsubscribe;
}

/** `api.abilities`, in the window. */
export interface WindowAbilities {
  /** The newest chat that belongs to the thing, or a new one, in Pia's panel. False: Pia is switched off, so show no such button. */
  openChat(ability: string, thing: string): boolean;
}
