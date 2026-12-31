/**
 * Whether one of the owner's chats read something *Private* (ADR-0226), as the Assistant judges it, for the tools that look
 * into chats and for the replay of what they found. A chat that looked into another is judged with it, so a judgement can
 * lead back to a chat it began with: there it holds as `open`, for the chat is judged where it began.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ConversationPrivacy } from '../../shared/conversation';

/** The Assistant's chats as a conversation target (`MODEL_CHAT` of the plugin). */
const PIA_CHATS = 'assistant.chat';

export interface ChatJudgePorts {
  readonly activeVaultId: () => string | null;
  readonly privacy: { of(targetId: string, chatId: string): Promise<ConversationPrivacy> };
}

export type JudgeChat = (vaultId: string, path: string) => Promise<ConversationPrivacy>;

export function chatJudge({ activeVaultId, privacy }: ChatJudgePorts): JudgeChat {
  /** What one judgement said of the chats it met so far. */
  const met = new AsyncLocalStorage<Map<string, ConversationPrivacy>>();
  const judge = async (path: string, said: Map<string, ConversationPrivacy>): Promise<ConversationPrivacy> => {
    const known = said.get(path);
    if (known !== undefined) {
      return known;
    }
    said.set(path, 'open');
    const state = await privacy.of(PIA_CHATS, path);
    said.set(path, state);
    return state;
  };
  return async (vaultId, path) => {
    // The Assistant knows the chats of the active vault alone.
    if (activeVaultId() !== vaultId) {
      return 'unknown';
    }
    const said = met.getStore();
    if (said !== undefined) {
      return judge(path, said);
    }
    const first = new Map<string, ConversationPrivacy>();
    return met.run(first, () => judge(path, first));
  };
}
