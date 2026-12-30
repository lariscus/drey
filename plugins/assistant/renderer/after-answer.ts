import type { AssistantState } from './state.js';

/**
 * Does `go` once the answer that is being written has ended: no other chat opens while one is (`BaseModelConversation.open`).
 * If he went to another chat meanwhile, he stays there.
 */
export function afterAnswer(state: Pick<AssistantState, 'asking' | 'subscribe' | 'activeChatPath'>, go: () => void): void {
  const from = state.activeChatPath();
  let off: () => void = () => undefined;
  const look = (): void => {
    if (state.asking()) {
      return;
    }
    off();
    // A new chat gets its path with its first answer.
    if (from === null || state.activeChatPath() === from) {
      go();
    }
  };
  if (state.asking()) {
    off = state.subscribe(look);
  } else {
    go();
  }
}
