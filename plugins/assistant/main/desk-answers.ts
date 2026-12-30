/**
 * His answer to Pia's questions given in a window of Drey, but beside the chat (ADR-0223): a window runs the turn, so it
 * may do what a message from there may. The answer goes out as `chat:deskAnswer`; what came of it comes back.
 */
import type { TurnResult } from '../../../shared/conversation';
import type { DeskAnswer } from './away-chats';
import { WindowCalls } from './window-calls.js';

export const DESK_ANSWER = 'chat:deskAnswer';
export const DESK_ANSWERED = 'chat:deskAnswered';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export class DeskAnswers {
  private readonly calls = new WindowCalls<Omit<TurnResult, 'text'>>('answer', { error: 'The window started over while Pia answered.' });

  constructor(private readonly send: (call: DeskAnswer & { readonly id: string }) => void) {}

  async run(answer: DeskAnswer): Promise<TurnResult> {
    return { text: '', ...(await this.calls.ask((id) => this.send({ ...answer, id }))) };
  }

  /** What the window says of one call: `error`, `cancelled`, or neither. */
  settle(payload: unknown): void {
    const said = (payload ?? {}) as { id?: unknown; chat?: unknown; error?: unknown; cancelled?: unknown };
    const { error, cancelled } = said;
    this.calls.take(said.id)?.(cancelled === true ? { cancelled } : error === undefined ? { conversationId: text(said.chat) } : { error: text(error) });
  }

  windowStarted(): void {
    this.calls.windowStarted();
  }
}
