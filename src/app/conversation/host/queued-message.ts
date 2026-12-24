/**
 * Carried from the Assistant's composer (req-945 B1; its copy goes when its chat is drawn here), for a conversation that queues (`ConversationComposer.queues`).
 * The message typed and sent while the Assistant still answers (req-464, owner refinement
 * 2026-11-22): it waits and goes out when the turn is in. Cancelling the running turn to send
 * at once would cut its answer back (a cancelled turn is truncated), so it queues instead.
 * Several sends while one turn runs gather into one message, a blank line apart.
 */
export class QueuedMessage {
  private text: string | null = null;

  add(message: string): void {
    const trimmed = message.trim();
    if (trimmed === '') {
      return;
    }
    this.text = this.text === null ? trimmed : `${this.text}\n\n${trimmed}`;
  }

  peek(): string | null {
    return this.text;
  }

  /** The queued message, emptying the queue. */
  take(): string | null {
    const text = this.text;
    this.text = null;
    return text;
  }

  clear(): void {
    this.text = null;
  }
}

export interface AfterTurn {
  /** What goes out next, or null. */
  readonly send: string | null;
  /** What the composer shows now, or null to leave it as it is. */
  readonly restore: string | null;
}

/**
 * What follows a finished turn. Answered: the queued message goes out. Failed or cancelled:
 * nothing is sent; the question comes back into the composer (as before), followed by the
 * queued message and whatever was typed meanwhile -- no words are lost.
 */
export function afterTurn(answered: boolean, question: string, queued: string | null, typed: string): AfterTurn {
  if (answered) {
    return { send: queued, restore: null };
  }
  const parts = [question, queued ?? '', typed].map((part) => part.trim()).filter((part) => part !== '');
  return { send: null, restore: parts.join('\n\n') };
}
