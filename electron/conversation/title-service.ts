/**
 * The base's title service (req-874, ADR-0133): after a conversation's first exchange it asks
 * the model for a short title in the conversation's language and writes it through the conversation's store. The
 * store's own per-conversation write queue keeps a title write and a turn write apart; the `ifTitle` condition
 * keeps a title the owner set meanwhile. Every store that can take a title is served alike — the base's chat-note
 * store for the Assistant's chats, the tickets plugin's for Pia's conversations in the tickets vault.
 *
 * The call runs on the active connection and model (the Assistant's, which is what an Assistant turn ran on),
 * plain — no tools, no history, no timeout (ADR-0014) — with a small output cap, and its cost is booked on that
 * connection's key like any turn's. It never rejects: any failure leaves the title as it is.
 */
import {
  TITLE_MAX_OUTPUT_TOKENS,
  TITLE_SYSTEM,
  buildTitleUserMessage,
  parseConversationTitle,
  type ConversationTitleOutcome,
  type ConversationTitleRequest,
  type ConversationTitles,
} from '../../shared/conversation';
import type { ChatMessage, LlmChatResult } from '../../shared/llm';
import { turnCostOf } from '../../shared/llm';
import { isLocalEndpoint } from '../../shared/config/local-endpoint';
import type { SpendReport } from '../../shared/budget';

/** The connection the call runs on, as the app config names it. */
export interface TitleConnection {
  readonly enabled: boolean;
  readonly provider: string;
  readonly model: string | null;
  readonly baseUrl: string;
}

export interface TitleServiceDeps {
  /** One plain completion through the active provider (the LLM router). */
  readonly chat: (messages: ChatMessage[], options: { readonly maxOutputTokens: number; readonly temperature?: number }) => Promise<LlmChatResult>;
  readonly connection: () => TitleConnection;
  /** The month budget; absent = not booked. */
  readonly spend?: (report: SpendReport) => Promise<void>;
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
  readonly now?: () => Date;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class ConversationTitleService implements ConversationTitles {
  constructor(private readonly deps: TitleServiceDeps) {}

  async afterFirstExchange(request: ConversationTitleRequest): Promise<ConversationTitleOutcome> {
    const connection = this.deps.connection();
    // An exchange that read a *Private* folder gets no model-written title — a title reaches readers without the flag
    // later (lists, references) — so it keeps the owner's first words (the placeholder).
    if (!connection.enabled || request.readPrivate === true) {
      return 'fallback';
    }
    const title = await this.ask(request, connection);
    if (title === null) {
      return 'fallback';
    }
    try {
      const written = await request.store.setTitle(request.id, title, { ifTitle: request.placeholder });
      return written ? 'titled' : 'kept-own';
    } catch (error) {
      this.deps.log(`conversation: title of ${request.store.id}:${request.id} not written: ${messageOf(error)}`, 'warn');
      return 'fallback';
    }
  }

  /** The title call; null when it failed or its answer is no title. */
  private async ask(request: ConversationTitleRequest, connection: TitleConnection): Promise<string | null> {
    let result: LlmChatResult;
    try {
      result = await this.deps.chat(
        [
          { role: 'system', content: TITLE_SYSTEM },
          { role: 'user', content: buildTitleUserMessage(request.question, request.answer) },
        ],
        { maxOutputTokens: TITLE_MAX_OUTPUT_TOKENS, temperature: 0.2 },
      );
    } catch (error) {
      this.deps.log(`conversation: title call for ${request.store.id}:${request.id} failed: ${messageOf(error)}`, 'warn');
      return null;
    }
    await this.book(request, connection, result);
    const title = parseConversationTitle(result.text);
    if (title === null) {
      this.deps.log(`conversation: title answer for ${request.store.id}:${request.id} unusable, the title stays`, 'info');
    }
    return title;
  }

  /** The call's cost on the connection's key, as a turn's is booked; nothing for a local model or an unpriced one. */
  private async book(request: ConversationTitleRequest, connection: TitleConnection, result: LlmChatResult): Promise<void> {
    const usage = result.usage;
    if (this.deps.spend === undefined || usage === undefined || isLocalEndpoint(connection.provider, connection.baseUrl, connection.model)) {
      return;
    }
    const costUsd = turnCostOf(connection.model, {
      input: usage.inputTokens ?? 0,
      output: usage.outputTokens ?? 0,
      cacheRead: usage.cacheReadTokens ?? 0,
      cacheWrite: usage.cacheCreationTokens ?? 0,
    });
    if (costUsd === null || costUsd <= 0) {
      return;
    }
    const at = (this.deps.now?.() ?? new Date()).toISOString();
    await this.deps.spend({ key: null, ref: `title:${request.store.id}:${request.id}`, at, costUsd }).catch(() => undefined);
  }
}
