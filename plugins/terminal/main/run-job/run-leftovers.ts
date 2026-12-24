import type { RunJob } from './run-job';

/** A program that is only just ending with its command is not worth a word. */
const SETTLE_MS = 500;
/** How soon the display follows a program that ends by itself. Asked only while something runs. */
const LOOK_MS = 2_000;

interface Leftover {
  readonly job: RunJob;
  readonly changed: (programs: readonly string[]) => void;
  programs: readonly string[];
}

/**
 * What commands left running after they ended: an app a step started stays open, is shown and can be ended. Each is
 * held by its job until the last of its programs is gone.
 */
export class RunLeftovers {
  private readonly held = new Map<string, Leftover>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly log: (message: string) => void) {}

  /** The command ended. `changed` hears what still runs, again when that changes, and an empty list at the end. */
  take(sessionId: string, job: RunJob, changed: (programs: readonly string[]) => void): void {
    this.held.set(sessionId, { job, changed, programs: [] });
    this.lookIn(SETTLE_MS);
  }

  /** The names of everything that still runs. */
  programs(): readonly string[] {
    return [...new Set([...this.held.values()].flatMap(({ programs }) => programs))];
  }

  /** Looks now, so that a question to the owner knows also what a command left a moment ago. */
  async look(): Promise<void> {
    await Promise.all([...this.held.keys()].map((id) => this.lookAt(id)));
  }

  /** Ends all the command left. What cannot be ended stays shown. */
  async end(sessionId: string): Promise<void> {
    const leftover = this.held.get(sessionId);
    if (leftover !== undefined) {
      if ((await leftover.job.end()) !== true) {
        this.log('terminal: could not end every program a command started');
      }
      await this.lookAt(sessionId);
    }
  }

  /** The jobs still held, given up: Drey quits, and ends them by name or leaves them. */
  release(): readonly string[] {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const names = [...this.held.values()].map(({ job }) => job.name);
    this.held.clear();
    return names;
  }

  private lookIn(ms: number): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.look().then(() => {
        if (this.held.size > 0 && this.timer === null) {
          this.lookIn(LOOK_MS);
        }
      });
    }, ms);
    this.timer.unref();
  }

  private async lookAt(sessionId: string): Promise<void> {
    const leftover = this.held.get(sessionId);
    const found = await leftover?.job.programs();
    if (leftover === undefined || found === undefined || this.held.get(sessionId) !== leftover) {
      return;
    }
    if (found === null) {
      this.log('terminal: lost sight of what a command started; it may still run');
    }
    const programs = found ?? [];
    const before = leftover.programs;
    leftover.programs = programs;
    if (programs.length === 0) {
      this.held.delete(sessionId);
      leftover.job.close();
    }
    if (programs.join('\n') !== before.join('\n')) {
      leftover.changed(programs);
    }
  }
}
