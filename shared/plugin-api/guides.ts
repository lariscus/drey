/**
 * Guides (SDK 1.243, ADR-0175): what a model should know of a plugin and its files before it works with them, such as
 * how the owner writes his tags. A model call that asks for guides (`MainChatOptions.guides`) gets one tool,
 * `guide_read`, and its caller puts the list of the guides (`ctx.guides.list`) into the prompt: a line for each, with
 * the text only when the model reads it. Drey's MCP server offers the same list and tool to the programs connected to it.
 */

/** What one reading asks for. */
export interface GuideRequest {
  /** The vaults the model call reaches: name nothing of another one. Empty: it reaches none. */
  readonly vaultIds: readonly string[];
  /** For a guide with chapters: the one asked for, as the model wrote it. A guide without chapters ignores it. */
  readonly chapter?: string;
  /** Aborted when the call is cancelled or the time for the text is over. */
  readonly signal: AbortSignal;
}

/** One guide, as a plugin registers it with `ctx.guides.register`. */
export interface PluginGuide {
  /**
   * What the model reads it by: small letters, digits and `-`, a letter first, at most 32 characters; `list` is taken.
   * An id registered already is refused and logged, the earlier guide stays.
   */
  readonly id: string;
  /** One line for the list: for which task to read it. It rides every question, so it is short: cut at 120 characters. */
  readonly when: string;
  /**
   * The instructions, in English, for the model. Made at every reading, so they say what the settings say now. They
   * reach every model the owner uses and every connected program: name nothing from a *Private* folder, and put what
   * the owner typed, or names from his notes, into `untrustedBlock('vault', …)` of `shared/llm`. Five seconds at most,
   * and cut at 12,000 characters: stay below it, a block that is cut loses its end. A throw is answered as an error; its message goes to the log, not to the model.
   */
  text(request: GuideRequest): string | Promise<string>;
}

/** SDK 1.263: one call of `guide_read` in a tool loop a plugin runs itself. */
export interface GuideCall {
  /** The arguments as the model wrote them. */
  readonly argsJson: string;
  /** The vaults the conversation reaches. Empty: none. */
  readonly vaultIds: readonly string[];
  /** Cancels the reading; the promise then rejects. */
  readonly signal?: AbortSignal;
}

/** A guide as the list shows it. */
export interface GuideEntry {
  readonly id: string;
  readonly when: string;
}
