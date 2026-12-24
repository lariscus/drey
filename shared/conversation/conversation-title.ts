/**
 * The conversation title (req-874, ADR-0133): the prompt the base's title service sends after a
 * conversation's first exchange, the parser of the model's answer, and the shapes of a title request. Pure — the
 * service in main (`electron/conversation/title-service.ts`) runs the call and writes the title through the store.
 */
import type { ConversationStore } from './conversation-store';

/** The system prompt of the title call: a short title in the conversation's own language, nothing else. */
export const TITLE_SYSTEM = `You name chat conversations. Read the exchange below and reply with a concise title of two to six words, in the language of the conversation. Reply with the title only — no quotes, no surrounding punctuation, no sentence, no explanation.`;

/**
 * The output cap of the title call. A title is a handful of words, but a reasoning model's thinking counts against
 * the same cap: with room for the words alone it would answer nothing.
 */
export const TITLE_MAX_OUTPUT_TOKENS = 2_048;

/** The longest title the parser keeps, cut on a word boundary. */
export const TITLE_MAX_LENGTH = 60;

/** The user message of the title call: the first exchange, each side capped. */
export function buildTitleUserMessage(question: string, answer: string): string {
  const parts = [`User: ${question.slice(0, 400)}`];
  if (answer !== '') {
    parts.push(`Assistant: ${answer.slice(0, 600)}`);
  }
  return parts.join('\n');
}

/**
 * The model's answer as a title: the first non-empty line, wrapping quotes and a trailing period dropped,
 * whitespace collapsed, capped at {@link TITLE_MAX_LENGTH} characters on a word boundary. `null` when nothing
 * usable remains — the conversation then keeps the title it already has.
 */
export function parseConversationTitle(raw: string): string | null {
  const line = (raw ?? '').split('\n').map((l) => l.trim()).find((l) => l !== '') ?? '';
  let title = line
    .replace(/^["'„“«»‘’]+/, '')
    .replace(/["'„“«»‘’]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!…]+$/, '')
    .trim();
  if (title.length > TITLE_MAX_LENGTH) {
    const cut = title.slice(0, TITLE_MAX_LENGTH);
    const lastSpace = cut.lastIndexOf(' ');
    title = (lastSpace > 20 ? cut.slice(0, lastSpace) : cut).trim();
  }
  return title.length >= 2 ? title : null;
}

/** What the title service needs of a store: its id and the title write. Pia's store offers only this until req-882. */
export type TitledStore = Pick<ConversationStore, 'id' | 'setTitle'>;

/** One title request, made once a conversation's first exchange is kept. */
export interface ConversationTitleRequest {
  readonly store: TitledStore;
  /** The conversation's id in that store. */
  readonly id: string;
  /**
   * The title the store gave the conversation when it was made (from the first message). The generated title is
   * written only while the conversation still carries it — a title the owner set meanwhile stays.
   */
  readonly placeholder: string;
  /** The owner's first message. */
  readonly question: string;
  /** The first answer; empty when the turn gave none (the title then comes from the question alone). */
  readonly answer: string;
  /**
   * The conversation has read content of a *Private* folder. No model writes its title then, a local one neither: a
   * title is later read by models outside this computer. The placeholder (the owner's first words) stays (`fallback`).
   */
  readonly readPrivate?: boolean;
}

/**
 * How a title request ended: `titled` — the generated title was written; `kept-own` — the conversation carries a
 * title the owner set, nothing was written; `fallback` — no usable answer (LLM off, the call failed, a malformed
 * reply, the store refused), the title stays what it was.
 */
export type ConversationTitleOutcome = 'titled' | 'kept-own' | 'fallback';

/** The base's title service as a plugin reaches it (`ctx.conversations.titles`, SDK 1.154). Never rejects. */
export interface ConversationTitles {
  afterFirstExchange(request: ConversationTitleRequest): Promise<ConversationTitleOutcome>;
}
