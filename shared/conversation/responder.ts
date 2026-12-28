/**
 * Responders (ADR-0133, req-878): who answers a conversation's turn. A responder's turn runs in the main
 * process (`ctx.conversations.registerResponder`), its name and icon live in the renderer
 * (`api.conversations.registerResponder`); the base starts the turn, hands it a sink for what streams in and an
 * `AbortSignal` that is Stop — for every responder, the old conversation targets included (their adapter).
 */

import type { RefusedAttachment, TurnAttachment } from './attachments';
import type { ContextBlock } from './context';
import type { TurnNote } from './turn-note';
import type { WebPictureQuestion } from '../plugin-api/web-pictures';
import type { WebTabPage } from '../plugin-api/web-tabs';
import type { TurnProfileRequest } from '../plugin-api/profiles';

/** The conversation a turn belongs to: the store's id of it (null = the turn starts a new one) and the store. */
export interface ConversationRef {
  readonly id: string | null;
  /** The store that keeps it; absent = the base's chat-note store. */
  readonly store?: string;
  /** SDK 1.174: beside `id: null`, which new chat it is — the token its target gave with the thread (`newChat`). */
  readonly newChat?: string;
}

/** One owner turn as the base hands it to a responder. */
export interface TurnRequest {
  /** Minted by the caller, unique: the handle Stop names. */
  readonly turnId: string;
  readonly conversation: ConversationRef;
  /** The owner's words. */
  readonly text: string;
  /**
   * SDK 1.270: which of them he typed or dictated himself. `true`: all; a text: those, with U+FFFC in place of each
   * passage he pasted or dropped in; absent: nobody can say.
   */
  readonly typed?: true | string;
  /**
   * Reference text gathered for the turn (attached files and chips) — never the owner's words.
   * @deprecated SDK 1.163 (req-883): `blocks`; a responder reads both while callers move.
   */
  readonly context?: string;
  /** SDK 1.163 (req-883): the turn's reference as blocks, from the context providers and the caller. */
  readonly blocks?: readonly ContextBlock[];
  /** The turn's vaults as ids (every vault of the workspace in front); empty = none; absent = the responder keeps its own. */
  readonly vaults?: readonly string[];
  /** The Web chip. */
  readonly web?: boolean;
  /**
   * SDK 1.169 (req-944): what the owner attached to this message, read through `turnAttachments`
   * (`shared/conversation/attachments`). Main admits each before a responder sees it and reads a file's text itself
   * (the path, the deny list, the excluded folders); a file it did not admit is neither read nor named.
   */
  readonly attachments?: readonly TurnAttachment[];
  /**
   * SDK 1.171 (req-945, review of 95f3e3f18): the open note the note chip names (`turn-note.ts`). Main admits it as it
   * admits an attachment — the vault of the registry, the path, the deny list, the closed folders — and the text a
   * responder reads is main's or the editor's the base bound to it; a refused note is left out with its reason in
   * `TurnResult.refused`. A remote turn carries none.
   */
  readonly note?: TurnNote;
  /**
   * SDK 1.169: the turn came from the phone or Mission Control (D-253). Main alone sets it (a main-side relay); a
   * window's turn never carries it. A responder reads its turn through `scopedTurn` (`remote-turn.ts`), the one rule.
   */
  readonly remote?: true;
  /** The model chosen for the turn; absent or null = the responder's default. */
  readonly model?: string | null;
  // SDK 1.171 (req-945): no `extra` — what only a responder reads rides as its own blocks (`blocks`, its namespace).
}

/** One step of a running turn (a tool call), as the transcript draws it. */
export interface TurnStep {
  /** SDK 1.246: `page`, between the two, whenever something becomes of the page the call reads in a tab. */
  /** SDK 1.258: `picture`, a picture of the web that waits for the owner, and once more without it when he answered. */
  readonly phase: 'start' | 'page' | 'picture' | 'end';
  /** The call's id, the same on its start and its end. */
  readonly id: string;
  readonly name: string;
  readonly argsJson: string;
  /** On `end`: whether the call succeeded. */
  readonly ok?: boolean;
  /** On `page`. */
  readonly page?: WebTabPage;
  /** On `picture`. */
  readonly picture?: WaitingPicture;
}

/** A question about a picture, with the id its answer names. */
export interface WaitingPicture extends WebPictureQuestion {
  readonly id: string;
}

/** Where a responder reports what streams in while its turn runs. Every call is optional for the responder. */
export interface TurnSink {
  /** A piece of the answer's text. */
  delta(text: string): void;
  /** A piece of the model's reasoning. */
  reasoning(text: string): void;
  step(step: TurnStep): void;
}

/** How a turn ended. A failure is `error`, never a rejection; a stopped turn ends `cancelled`. */
export interface TurnResult {
  /** The answer's text; empty when the turn wrote none. */
  readonly text: string;
  readonly error?: string;
  /** The turn ended because Stop was pressed. */
  readonly cancelled?: boolean;
  /** SDK 1.170 (milestone 857's later change): the attachments main or the responder left out, each with its reason; absent = none. */
  readonly refused?: readonly RefusedAttachment[];
  /** SDK 1.175 (req-962): the chat note the turn was written into, a new one's too; absent = none was. */
  readonly conversationId?: string;
  /**
   * What only the caller of this responder reads back, as plain JSON (the Assistant's outcome and chat path, an
   * adapted target's thread) until the conversation host moves to the base (req-882).
   */
  readonly detail?: unknown;
  /**
   * SDK 1.181 (D-312): why the base did not start the turn at all, beside `error`: `foreign-conversation` — the
   * responder is another plugin's, the turn names one of its existing conversations, and the responder does not
   * name the caller among its `guests`. Absent = the turn was started.
   */
  readonly declined?: TurnDeclined;
  /**
   * SDK 1.181 (D-314): the turn is written into its conversation (`conversationId`), but what the responder does
   * after the write failed (the Assistant: its manifest, an edit's outcome, what it saw of the document), each step
   * with its reason. The turn stands: it is neither an `error` nor `cancelled`; the window says this beside the
   * answer, each step in the catalog's words.
   */
  readonly afterWrite?: readonly AfterWriteFailure[];
}

/** SDK 1.181 (D-312): why the base declined to start a turn. */
export type TurnDeclined = 'foreign-conversation';

/**
 * SDK 1.181 (D-314): a step after the write that failed — `manifest`, `edit-outcome`, `seen-document` (the
 * Assistant's), `detail` (what the responder handed back could not reach the window), `other` (anything else; also a
 * responder's `error` that came with a `conversationId`). The window words the step from the catalog.
 */
export type AfterWriteStep = 'manifest' | 'edit-outcome' | 'seen-document' | 'detail' | 'other';

/** SDK 1.181 (D-314): one failed step after the write, and why (the error's own message; absent when the step says it all). */
export interface AfterWriteFailure {
  readonly step: AfterWriteStep;
  readonly reason?: string;
}

/** The main half of a responder: its turn. */
export interface ResponderImpl {
  /** Stable, namespaced id: `assistant`, `tickets.pia`. */
  readonly id: string;
  /**
   * Runs one turn. `signal` aborts when the owner presses Stop: the responder ends the turn as soon as it can and
   * resolves (`cancelled`). Should not reject; a rejection reaches the caller as the turn's `error`.
   * SDK 1.181 (D-314): once the turn is in its conversation, resolve with `conversationId` and put what fails later
   * into `afterWrite` — never reject or end `cancelled` then. A result naming its `conversationId` is never made
   * `cancelled` by a Stop that came after it was written.
   */
  respond(turn: TurnRequest, sink: TurnSink, signal: AbortSignal): Promise<TurnResult>;
  /**
   * SDK 1.181 (D-312): the plugins, besides this responder's own, that may start a turn in an existing conversation
   * of it (`api.conversations.startTurn` with a conversation id). The base refuses every other plugin's such turn
   * (`TurnResult.declined`); a turn that starts a new conversation (`conversation.id` null) and the base's own are
   * always taken. Absent = none. Name each plugin id narrowly; there is no wildcard.
   */
  readonly guests?: readonly string[];
  /**
   * SDK 1.170 (milestone 857's later change): this responder takes a turn from the phone or Mission Control, reduced
   * by `scopedTurn` (D-253). Absent or false: a relay's turn to it is refused. Declare it only when such a turn reads
   * nothing of the vault the reduction does not already drop, except the chat's own note.
   */
  readonly servesRemote?: boolean;
  /** SDK 1.278 (ADR-0204): the profile a turn runs with. What the turn carries is judged for its model, and its rights hold until the turn is over. */
  profileOf?(turn: TurnRequest): Promise<TurnProfileRequest>;
  /**
   * SDK 1.171 (req-945): what this responder adds to the base's read of one of its chat notes — data it keeps apart
   * from the note (`ChatAnnotations`: the Assistant's turn manifests). Asked after the read, only for a conversation
   * of this responder; the base takes what parses and draws the chat without it until then, or when it throws.
   */
  annotations?(conversation: ConversationRef): Promise<unknown>;
}

/** One model of the menu. */
export interface ModelOption {
  readonly id: string;
  readonly label: string;
  /** SDK 1.273: a quiet word beside the label, such as the account it runs on; absent: the id, where the label is another. */
  readonly detail?: string;
  /** SDK 1.273: what it cannot do and why, a line each. */
  readonly lacks?: readonly string[];
  /** SDK 1.273: why it cannot be picked now: greyed, with these words. */
  readonly unavailable?: string;
}

/**
 * The model and effort menu of a conversation (SDK 1.77, req-400; one menu for every responder since SDK 1.161,
 * req-880): the responder's own model (the first row, when it has one), the models the owner may pick, the one picked,
 * and the effort the picked model takes. The host attaches no meaning to the ids.
 */
export interface ConversationModels {
  /**
   * The responder's own model — the menu's first row; `label` names the model, the host words the row. SDK 1.161:
   * absent = no such row (the Assistant: its one model is the pick itself).
   */
  readonly default?: { readonly label: string };
  readonly options: readonly ModelOption[];
  /** The option picked; null = the default (or, without one, nothing set). */
  readonly selected: string | null;
  /**
   * SDK 1.150 (req-873): the effort the picked model takes — the menu's second section, its rows in the responder's
   * order, `label` already worded; the host adds a *Default* row. Absent = no effort section (the model
   * or the way it is reached takes none).
   */
  readonly effort?: {
    /** SDK 1.273: an option with `unavailable` is greyed. */
    readonly options: readonly { readonly id: string; readonly label: string; readonly unavailable?: string }[];
    /** SDK 1.273: why the picked model takes none: the whole section is greyed under these words. */
    readonly unavailable?: string;
    /** The option picked; null = the default. */
    readonly selected: string | null;
    /** SDK 1.241: the level the default stands for now, in words, shown on the *Default* row; absent = none is sent. */
    readonly default?: string;
  };
  /** SDK 1.278: the profiles, a section above the models; `selected` is the one of the conversation. Absent: there is nothing to choose. */
  readonly profiles?: { readonly options: readonly { readonly id: string; readonly label: string; /** Why it cannot answer, such as a deleted one the conversation still has: greyed. */ readonly unavailable?: string }[]; readonly selected: string; readonly default: string };
  /** SDK 1.161: a model id may be typed by hand (a provider that lists none, or not the one wanted): a filter and a field. */
  readonly typed?: boolean;
  /** SDK 1.161: the menu's head — where the list comes from (the provider's name); absent = the plain *Model*. */
  readonly source?: string;
  /** SDK 1.161: a line above the rows — why the list is short or empty (the provider's listing failed). */
  readonly note?: string;
}

/** One pick in the model and effort menu (SDK 1.161): a model or an effort; null = back to the default. */
/** SDK 1.278: or a profile. */
export type ModelChoice = { readonly profile: string } | { readonly model: string | null } | { readonly effort: string | null };

/** The renderer half of a responder: how it is named and drawn, and its model menu. */
export interface ConversationResponder {
  readonly id: string;
  readonly label: string;
  /** An icon name of the host's set (as for `ui.icon`); absent = a generic one. */
  readonly icon?: string;
  /**
   * SDK 1.161 (req-880): the model menu for a conversation; null or absent = none. `fresh` asks for the lists to be
   * read anew (the menu opening); without it what the responder keeps may answer (the button's label).
   */
  models?(conversation: ConversationRef, options?: { readonly fresh?: boolean }): Promise<ConversationModels | null>;
  /** SDK 1.161: applies a pick of that menu; rejects with the reason it was refused. */
  choose?(conversation: ConversationRef, choice: ModelChoice): Promise<void>;
}

/** One event of a running turn, as it crosses from main to the renderer. */
export type TurnSinkEvent =
  | { readonly turnId: string; readonly kind: 'delta'; readonly text: string }
  | { readonly turnId: string; readonly kind: 'reasoning'; readonly text: string }
  | { readonly turnId: string; readonly kind: 'step'; readonly step: TurnStep };

/** A turn the renderer started: its end, and Stop. */
export interface TurnHandle {
  readonly result: Promise<TurnResult>;
  /** Stop: aborts the turn's signal. Safe before the turn reached its responder and after it ended. */
  cancel(): void;
}
