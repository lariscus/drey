import type { ConversationRef } from './responder';

/**
 * A source of the `/` menu: what a plugin adds to the composer of any conversation without owning it
 * (ADR-0133).
 */

/**
 * Where the owner is typing: the conversation's responder and the conversation itself. A source reads
 * what it needs from here (and from what it keeps itself), never from "the composer last used".
 */
export interface ComposerContext {
  readonly responderId: string;
  readonly conversation: ConversationRef;
}

/** One row of the `/` menu: a command runs (`run`), a text fills the composer (`insert`); neither = a quiet row. */
export interface SlashItem {
  readonly label: string;
  readonly description?: string;
  /** Fills the composer in place of the `/word`; nothing is sent. */
  readonly insert?: string;
  /** Runs at once; the `/word` goes and nothing is inserted. */
  run?(): void;
}

/** A source of the `/` menu: its rows for the typed word, under one head. */
export interface SlashSource {
  /** Namespaced by the plugin (`assistant.prompts`); a taken id is refused and logged, the earlier one stays. */
  readonly id: string;
  /** The group head, shown while more than one source lists rows. */
  readonly label: string;
  /** The group's place: lower first (a responder's commands 10, the prompts 50); absent = 100. */
  readonly order?: number;
  /** The rows for `query` (the word after `/`, possibly empty); the source filters itself. */
  items(query: string, context: ComposerContext): readonly SlashItem[] | Promise<readonly SlashItem[]>;
}

/** The `/` menu for one word: the sources that list rows, in their order. */
export interface SlashSection {
  readonly source: string;
  readonly label: string;
  readonly items: readonly SlashItem[];
}
