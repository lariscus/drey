/**
 * SDK 1.199 (D-293, ADR-0141): who says whether a chat of a conversation target has read *Private* content. One answerer
 * per target, registered by the plugin that owns it; without one, or when it fails, the chat is `unknown`.
 */
import { refuseTaken } from '../../shared/taken-id';
import { parseConversationPrivacy, type ConversationPrivacy } from '../../shared/conversation';

export type PrivacyAnswer = (chatId: string) => Promise<ConversationPrivacy>;

export class TargetPrivacy {
  private readonly answers = new Map<string, PrivacyAnswer>();

  constructor(private readonly log: (message: string) => void) {}

  /** One per target id, the later registration refused. Returns the unregister. */
  register(targetId: string, answer: PrivacyAnswer): () => void {
    if (this.answers.has(targetId)) {
      return refuseTaken(this.log, 'privacy of the target', targetId);
    }
    this.answers.set(targetId, answer);
    return () => {
      if (this.answers.get(targetId) === answer) {
        this.answers.delete(targetId);
      }
    };
  }

  /** Never rejects. */
  async of(targetId: string, chatId: string): Promise<ConversationPrivacy> {
    try {
      return parseConversationPrivacy(await this.answers.get(targetId)?.(chatId));
    } catch {
      return 'unknown';
    }
  }
}
