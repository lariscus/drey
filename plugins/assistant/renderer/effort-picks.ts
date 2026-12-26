import type { EffortLevel } from '../../../shared/llm';
import type { ConversationRef } from '../../../shared/plugin-api/renderer';

type Chat = Pick<ConversationRef, 'id' | 'newChat'>;

const keyOf = ({ id, newChat }: Chat): string => id ?? `new:${newChat ?? ''}`;

/**
 * The effort level the owner picked for a chat and that no message carried yet (null: back to the default). The
 * message that carries it writes it into the chat's note, which holds it from then on.
 */
export class EffortPicks {
  private readonly picks = new Map<string, EffortLevel | null>();

  pick(chat: Chat, level: EffortLevel | null): void {
    this.picks.set(keyOf(chat), level);
  }

  /** The level the chat's next message carries; undefined when nothing was picked since the last one. */
  waiting(chat: Chat): EffortLevel | null | undefined {
    return this.picks.get(keyOf(chat));
  }

  /** A message of that chat with this level was answered; a level picked meanwhile still waits. */
  carried(chat: Chat, level: EffortLevel | null | undefined): void {
    if (level !== undefined && this.waiting(chat) === level) {
      this.picks.delete(keyOf(chat));
    }
  }
}
