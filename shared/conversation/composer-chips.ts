/**
 * The composer's chips (SDK 1.169, req-944, ADR-0133): what the base draws above and beside every composer's
 * input — the queued message, the note, the selection, the attachments — and what a
 * plugin adds to it: a chip of its own (the Assistant's Web) and a source of the `@` completion (the vault's files).
 * DOM-free: the row itself is the base's (`src/app/conversation/host/composer-chips.ts`).
 */
import type { TurnAttachment } from './attachments';
import type { ComposerContext } from './composer';

/** How a plugin's chip stands in one conversation. */
export interface ComposerChipState {
  readonly on: boolean;
  /** The button's words (`title` and accessible name), from the plugin's catalog: what on and off mean. */
  readonly title: string;
}

/**
 * A plugin's own chip in the composer's tool row (the Assistant's Web): an icon button that toggles. Its id is
 * `<plugin id>.<name>`; one outside the plugin's namespace, or a taken one, is refused and logged. It stands where its
 * plugin's responder is on screen (an id equal to the plugin id or under `<plugin id>.`); a plugin never puts a chip into
 * another's conversation. `state` returning null leaves it out here.
 */
export interface ComposerChip {
  readonly id: string;
  /** An icon name of the host's set (`api.ui.icon`). */
  readonly icon: string;
  /** Its state here; null = not offered here (an opt-in that Settings has off, ADR-0063). Throwing = not offered. */
  state(context: ComposerContext): ComposerChipState | null;
  toggle(context: ComposerContext): void;
  /** Called by the plugin when its state changed by itself; the composers draw the chip again. */
  onChange?(listener: () => void): () => void;
}

/** One row of the `@` completion: a pick removes the `@word` and attaches `attachment` to the message. */
export interface MentionItem {
  readonly label: string;
  /** A quieter second part (the folder). */
  readonly detail?: string;
  readonly attachment: TurnAttachment;
}

/**
 * A source of the composer's `@` completion (the Assistant's vault files). Its id is `<plugin id>.<name>`, refused and
 * logged otherwise; it lists rows where a chip stands (its plugin's conversations). Its
 * rows are read, not trusted: an attachment that is malformed is left out, and main admits a picked file before it
 * rides (`TurnRequest.attachments`).
 */
export interface MentionSource {
  readonly id: string;
  /** The rows for the word after `@` (possibly empty); the source filters and caps itself. */
  items(query: string, context: ComposerContext): readonly MentionItem[] | Promise<readonly MentionItem[]>;
}

/** The selection riding the next message, as its chip shows it. */
export interface ComposerSelection {
  readonly text: string;
}
