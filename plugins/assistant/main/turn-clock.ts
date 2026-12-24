/**
 * How long a turn thought and how long its tools ran (req-423, board
 * *Transcript*): the span from the first to the last reasoning delta, and
 * from the first tool call's start to the last one's end. The engine feeds
 * it from the call's callbacks; the turn's meta comment keeps the result
 * (`thinkingMs`, `toolsMs`), so the transcript can write "Thinking · 4s".
 */
export class TurnClock {
  private thinkFirst: number | null = null;
  private thinkLast: number | null = null;
  private toolFirst: number | null = null;
  private toolLast: number | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  /** A reasoning delta arrived. */
  reasoning(): void {
    const at = this.now();
    this.thinkFirst ??= at;
    this.thinkLast = at;
  }

  /** A tool call started or ended. */
  tool(): void {
    const at = this.now();
    this.toolFirst ??= at;
    this.toolLast = at;
  }

  /** The spans that were seen; a phase that never ran is left out. */
  spans(): { thinkingMs?: number; toolsMs?: number } {
    return {
      ...(this.thinkFirst !== null && this.thinkLast !== null ? { thinkingMs: this.thinkLast - this.thinkFirst } : {}),
      ...(this.toolFirst !== null && this.toolLast !== null ? { toolsMs: this.toolLast - this.toolFirst } : {}),
    };
  }
}
