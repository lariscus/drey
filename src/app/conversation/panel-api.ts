/**
 * What only the base's conversation panel calls (ADR-0133): the plugin interface it is started with, plus the reading
 * side of the conversations it draws. No plugin gets these: they register targets, renderers, chips and sources
 * (`api.conversations`), and the panel alone reads them. The composer's chip row is the panel's own, so its shapes are
 * here too. Filled by `src/app/plugin-host/panel-wiring.service.ts`; beside `ConversationHostParts`.
 */
import type {
  ComposerChip,
  ComposerChipState,
  ComposerContext,
  ComposerSelection,
  ContextBlock,
  ContextChipId,
  ContextDraft,
  ConversationCardRenderer,
  ConversationModels,
  ConversationRef,
  ConversationTarget,
  DreyPluginApi,
  HandOverCard,
  MentionItem,
  ModelChoice,
  SlashSection,
  TurnAttachment,
  Unsubscribe,
} from '../../../shared/plugin-api/renderer';

/** The panel's calls beside `api.conversations`. */
export interface PanelConversations {
  /** Every registered conversation, whole, in registration order. */
  targets(): readonly ConversationTarget[];
  /** Fires when the list of targets changes. */
  onTargetsChange(listener: () => void): Unsubscribe;
  /** The ear for `conversations.select`: called with each requested target, and at once with a kept one. */
  onSelect(listener: (targetId: string, topic?: string, chat?: string | null) => void): Unsubscribe;
  /**
   * The model and effort menu of `responderId` for a conversation: its `models`, or a target's `models()` through its
   * adapter; null = no menu. `fresh` reads the lists anew (the menu opening), else what the responder keeps may answer.
   */
  models(responderId: string, conversation: ConversationRef, options?: { readonly fresh?: boolean }): Promise<ConversationModels | null>;
  /** The owner picked in that menu. Rejects with the reason it was refused; nothing changed then. */
  choose(responderId: string, conversation: ConversationRef, choice: ModelChoice): Promise<void>;
  /**
   * The blocks of the providers the draft switches on, in its order. No time limit: `draft.signal` (the send's Stop)
   * ends the wait and rejects with an `AbortError`; a provider that fails stands as a missing block.
   */
  gatherContext(draft: ContextDraft): Promise<readonly ContextBlock[]>;
  /**
   * The renderer of this id for a card of target `targetId`; null = none registered, or one that does not draw that
   * target's cards: its plugin did not register the target and the renderer does not name it (the card's text stands).
   */
  cardRenderer(id: string, targetId: string): ConversationCardRenderer | null;
  /** Called after a renderer is registered or goes, so a view draws its cards again. */
  onCardRenderers(listener: () => void): Unsubscribe;
  /**
   * The `/` menu for the word after `/`: the sources that list rows, by `order`; one that fails lists none. Resolves
   * once every source answered or after a short wait (150 ms) with those that did; `onLate` gets the whole list again
   * when a later one answers.
   */
  slash(query: string, context: ComposerContext, onLate?: (sections: readonly SlashSection[]) => void): Promise<readonly SlashSection[]>;
  /** The plugins' chips that stand in this conversation, with their state. */
  composerChips(context: ComposerContext): readonly { readonly chip: ComposerChip; readonly state: ComposerChipState }[];
  /** Called after a chip is registered, goes, or its plugin says it changed. */
  onComposerChips(listener: () => void): Unsubscribe;
  /** The `@` rows for the word after `@`, from the sources that stand in this conversation. */
  mentions(query: string, context: ComposerContext): Promise<readonly MentionItem[]>;
}

/** The panel's calls beside `api.editor`. */
export interface PanelEditor {
  /** Opens what a hand-over's outcome names (`ref`); nothing when no provider can. */
  openHandOver(ref: string): void;
  /** The card of what a hand-over's `ref` started (the proposal card); null when no provider draws one. */
  handOverCard(ref: string, note?: string): HandOverCard | null;
}

/** The plugin interface as the base's conversation panel has it. */
export type ConversationPanelApi = DreyPluginApi & { readonly conversations: PanelConversations; readonly editor: PanelEditor };

/** A chip the composer adds before the base's own: a target's loaded item, a *Revise* reference. */
export interface ComposerLeadChip {
  readonly label: string;
  /** The class of the chip's look (`target-attached`, `reference`). */
  readonly look: string;
  /** Present: the chip has a ×, with these words. */
  readonly drop?: { readonly title: string; run(): void };
}

/**
 * What the composer hands the base's chip row: where it is typing and what the chips stand for. Every getter is read
 * on `render`; every × calls back here, the composer keeps the state.
 */
export interface ComposerChipsHost {
  context(): ComposerContext;
  /** Rows of the `@` completion the conversation's own parts bring, after the registered sources'. */
  mentions?(query: string): Promise<readonly MentionItem[]>;
  /** The note chip: the document the message is about, or null (none, or left out). */
  note(): string | null;
  dropNote(): void;
  selection(): ComposerSelection | null;
  dropSelection(): void;
  attachments(): readonly TurnAttachment[];
  /** An `@` pick; the composer refuses one it cannot take (a cap) and words why itself. */
  attach(attachment: TurnAttachment): void;
  detach(attachment: TurnAttachment): void;
  /** The message waiting for the running turn, or null. */
  queued(): string | null;
  dropQueued(): void;
  /**
   * Why main left the note out of the last turn (a catalog sentence), or null. The
   * note chip then says so: its title is the sentence, and it is marked.
   */
  noteRefused?(): string | null;
  /** Chips drawn before the base's own. */
  lead?(): readonly ComposerLeadChip[];
  /** Whether the plugins' chips show. */
  tools?(): boolean;
  /** The box a hover card stays inside (the selection's start); absent = the window. */
  area?(): { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
}

/** The base's chip row for one composer. */
export interface ComposerChipsHandle {
  /** The chips above the input. */
  readonly row: HTMLElement;
  /** The tool buttons: the plugins' chips; mount it in the composer's tool row. */
  readonly tools: HTMLElement;
  /** Draws the chips and the tools from the host again. */
  render(): void;
  /** The chips a turn carries for the context providers (`ContextDraft.chips`): note, selection and plugins' that are on. */
  chips(): readonly ContextChipId[];
  /** The `@` completion over the mention sources, for the composer's CodeMirror `autocompletion` override. */
  readonly mentions: (context: import('@codemirror/autocomplete').CompletionContext) => Promise<import('@codemirror/autocomplete').CompletionResult | null>;
  destroy(): void;
}
