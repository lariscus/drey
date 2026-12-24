import type { MrsfComment } from '../../../shared/review';

/** The thread's messages as the unsent rule reads them: the root first, then the replies, in order. */
export interface UnsentThread {
  readonly root: MrsfComment;
  readonly replies: readonly MrsfComment[];
}

/**
 * req-849: the owner's messages in an open thread that Pia has not had — the run of his messages at the
 * thread's end, after the last message of anyone else, that no send has marked (`x_drey_handed`). A message
 * he wrote before req-849 that she answered is followed by her answer and so counts as sent without a mark;
 * one she never answered counts as not sent. A settled thread has nothing to send. `owner` empty: nothing is his.
 */
export function unsentIds(thread: UnsentThread, owner: string): string[] {
  if (owner === '' || thread.root.resolved) {
    return [];
  }
  const messages = [thread.root, ...thread.replies];
  const out: string[] = [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.author !== owner) {
      break;
    }
    if (message.x_drey_handed !== true) {
      out.unshift(message.id);
    }
  }
  return out;
}
