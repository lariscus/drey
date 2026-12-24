/** How much of a terminal's newest output is kept, for a page that takes the terminal over. */
export const HISTORY_LIMIT = 512 * 1024;

interface Output {
  chunks: string[];
  length: number;
  /** What the page got and has not acknowledged: a page that is gone never will. */
  unacked: number;
}

/** What each terminal printed last, and what the page that shows it still owes flow control. */
export class SessionHistory {
  private readonly outputs = new Map<string, Output>();

  add(sessionId: string, chunk: string): void {
    const output = this.outputs.get(sessionId) ?? { chunks: [], length: 0, unacked: 0 };
    this.outputs.set(sessionId, output);
    output.chunks.push(chunk);
    output.length += chunk.length;
    while (output.length > HISTORY_LIMIT && output.chunks.length > 1) {
      output.length -= output.chunks.shift()!.length;
    }
  }

  sent(sessionId: string, bytes: number): void {
    const output = this.outputs.get(sessionId);
    if (output !== undefined) {
      output.unacked += bytes;
    }
  }

  acked(sessionId: string, bytes: number): void {
    const output = this.outputs.get(sessionId);
    if (output !== undefined) {
      output.unacked = Math.max(0, output.unacked - bytes);
    }
  }

  /** What is still owed, once: from now on nothing is. */
  settle(sessionId: string): number {
    const output = this.outputs.get(sessionId);
    const owed = output?.unacked ?? 0;
    if (output !== undefined) {
      output.unacked = 0;
    }
    return owed;
  }

  has(sessionId: string): boolean {
    return this.outputs.has(sessionId);
  }

  text(sessionId: string): string {
    return this.outputs.get(sessionId)?.chunks.join('') ?? '';
  }

  drop(sessionId: string): void {
    this.outputs.delete(sessionId);
  }
}
