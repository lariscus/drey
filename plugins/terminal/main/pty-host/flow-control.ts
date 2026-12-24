import { FLOW_HIGH_WATERMARK, FLOW_LOW_WATERMARK } from '../../shared/protocol';

export interface FlowControlOptions {
  readonly pause: () => void;
  readonly resume: () => void;
  readonly high?: number;
  readonly low?: number;
}

/**
 * Watermark flow control the way xterm.js documents it: the
 * host counts what it has sent, the renderer acknowledges what xterm parsed,
 * and the PTY pauses while more than `high` is unacknowledged and resumes
 * once that falls below `low`. A program that floods then blocks on its own
 * write instead of filling Drey's memory.
 */
export class FlowControl {
  private readonly pauseFn: () => void;
  private readonly resumeFn: () => void;
  private readonly high: number;
  private readonly low: number;
  private unacked = 0;
  private paused = false;

  constructor(options: FlowControlOptions) {
    this.pauseFn = options.pause;
    this.resumeFn = options.resume;
    this.high = options.high ?? FLOW_HIGH_WATERMARK;
    this.low = options.low ?? FLOW_LOW_WATERMARK;
    if (this.low >= this.high) {
      throw new Error('FlowControl: the low watermark must be below the high one');
    }
  }

  sent(units: number): void {
    this.unacked += units;
    if (!this.paused && this.unacked > this.high) {
      this.paused = true;
      this.pauseFn();
    }
  }

  ack(units: number): void {
    this.unacked = Math.max(0, this.unacked - units);
    if (this.paused && this.unacked < this.low) {
      this.paused = false;
      this.resumeFn();
    }
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get unacknowledged(): number {
    return this.unacked;
  }
}
