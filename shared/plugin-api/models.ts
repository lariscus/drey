/**
 * Models a plugin brings for Pia (SDK 1.273, ADR-0211): `ctx.models.register`. The plugin starts a program or asks a
 * service that runs a model with a tool loop of its own, and hands back a stream. Everything else is Drey's: the prompt,
 * the tools with their rules and questions, the chat and what may be read. Drey knows nothing of accounts and quotas,
 * and the plugin sees of the notes only what stands in the request it passes on.
 *
 * What a request asks of the plugin, in this order:
 *
 * 1. Start with `system`, `prompt` and `attachments`. The history is in the prompt each time: keep no session, and keep
 *    nothing of the request after the answer, for it can hold private text.
 * 2. Give the program the tool server of the request ({@link ModelTools}) and no tool of its own. Set its limit for one
 *    call to `callTimeoutMs`: a call can wait for the user's click.
 * 3. Hand back what the program says as {@link ModelEvent}s, and `end` last.
 * 4. When `signal` aborts, ask the program to stop, and end its process only if it does not. The user pressed Stop, the
 *    answer is over for another reason, or Drey ends; nobody reads the stream any more.
 *
 * ```ts
 * ctx.models.register({
 *   id: 'my-plugin',
 *   name: 'My program',
 *   leavesComputer: true,
 *   models: () => [{ id: 'large', name: 'Large 2', account: 'me@example.com', tools: true, pictures: true, pdfs: ctx.i18n.t('my.no_pdf'), efforts: ['low', 'high'] }],
 *   answer: async function* (request) {
 *     for await (const line of startProgram(request)) {
 *       yield* eventsOf(line);
 *     }
 *   },
 * });
 * ```
 */
import type { ChatAttachment, EffortLevel, LlmUsage } from '../llm';
import type { Unsubscribe } from './main-plugin-api';

/** Something a model can do: true, or in the user's language why it cannot. */
export type ModelCan = true | string;

export interface SourceModel {
  /** Yours; `answer` gets it back. */
  readonly id: string;
  /** What the user reads: `Sonnet 5.5`. */
  readonly name: string;
  /** One line about the account it runs on. Drey shows it and draws no conclusion from it. */
  readonly account?: string;
  /** It can use the tool server of a request. */
  readonly tools: ModelCan;
  readonly pictures: ModelCan;
  /** It takes a PDF as a file. */
  readonly pdfs: ModelCan;
  /** The levels it takes, or why none. */
  readonly efforts: readonly EffortLevel[] | string;
  /** Its context window. Drey fits the history into it; absent: a careful guess. */
  readonly contextTokens?: number;
  /** Why it cannot be used now: `Not signed in`. It stays in the list, greyed. */
  readonly unavailable?: string;
}

export interface ModelSource {
  /** The id of your plugin, or that with a dot and a name. The user's choice and his *May read private folders* are kept by it. */
  readonly id: string;
  /** What stands behind the name of each model: `Claude Code`. */
  readonly name: string;
  /** The words of a request leave this computer. */
  readonly leavesComputer: boolean;
  /** The models as they are now. Drey asks often: answer from what you know. */
  models(): readonly SourceModel[];
  /** Calls `changed` when `models` would answer something else. */
  onChange?(changed: () => void): Unsubscribe;
  /** One answer. Several can run at once, each with its own request. A throw ends the answer with its message. */
  answer(request: ModelRequest): AsyncIterable<ModelEvent>;
}

export interface ModelRequest {
  /** {@link SourceModel.id}. */
  readonly model: string;
  /** One of the model's `efforts`; absent: its own default. */
  readonly effort?: EffortLevel;
  /** Drey's system prompt. It takes the place of the program's own. */
  readonly system: string;
  /** The conversation as text, the user's new message last. */
  readonly prompt: string;
  /** Belong to that message: pictures, and PDFs for a model that takes them. */
  readonly attachments: readonly ChatAttachment[];
  /** Null: this answer has no tools. */
  readonly tools: ModelTools | null;
  /** The most the answer may have; absent: the model's own limit. */
  readonly maxOutputTokens?: number;
  readonly signal: AbortSignal;
}

/**
 * The tools of one answer: an MCP server over Streamable HTTP, reachable from this computer alone and gone with the
 * answer. Hand it to your program and to nothing else, and never write the key into a log or a command line.
 */
export interface ModelTools {
  readonly url: string;
  /** Goes with every request as `Authorization: Bearer <key>`. */
  readonly key: string;
  /**
   * The tools at the start, by the names `system` calls them by. If your program puts something before a name, put it
   * there in `system` too. More can come during the answer; the server's own list is the one that counts.
   */
  readonly names: readonly string[];
  /**
   * How long one call may take, in milliseconds. The server tells every 20 seconds that a call still runs, but a program
   * can give up all the same: Claude Code needs this as `timeout` beside the `url`. When a program closes the connection
   * of a call or cancels it (`notifications/cancelled`), its question to the user goes and nothing runs.
   */
  readonly callTimeoutMs: number;
}

export type ModelEvent =
  /** The next piece of the answer. */
  | { readonly kind: 'text'; readonly text: string }
  /** The next piece of what the model thinks. Shown, and never part of the answer. */
  | { readonly kind: 'reasoning'; readonly text: string }
  /** The model begins a new reply: say it for each, before its first word. The text after the last one is the answer. Without it, each call after an answered one uses a round of the user's budget, and words of two replies can run together. */
  | { readonly kind: 'step' }
  /** What one request to the model used; Drey adds them up. */
  | { readonly kind: 'usage'; readonly usage: Omit<LlmUsage, 'rounds'> }
  /** The answer is whole, or was cut: by the output limit, or by a full context window. */
  | { readonly kind: 'end'; readonly cut?: 'output' | 'context' }
  /** The account does not take the request; `reason` is what the user reads. */
  | { readonly kind: 'refused'; readonly reason: string };

/** `ctx.models`. */
export interface PluginModels {
  /**
   * Puts the models into Pia's choice; the returned function takes them out and ends their answers. An id that is taken,
   * or not yours, is refused and logged.
   */
  register(source: ModelSource): Unsubscribe;
}
