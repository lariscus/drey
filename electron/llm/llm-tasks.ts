/**
 * The registry of in-flight LLM generations, so the renderer can cancel one.
 *
 * Why this exists at all: a local model on consumer hardware regularly
 * thinks for minutes, and there is no honest timeout to pick — too short
 * kills legitimate work, too long is indistinguishable from a hang. So
 * no provider applies a generation deadline (ADR-0014), and
 * the user gets an explicit Cancel instead. That trade only works if a
 * running request can actually be aborted, which is what this holds.
 *
 * The renderer mints the id (it needs it to render a per-task Cancel
 * before the call returns) and passes it in; `run()` registers an
 * `AbortController` under it for the life of the request.
 */

/** How many cancels of not-yet-running ids are remembered. */
const EARLY_CANCEL_LIMIT = 32;

export class LlmTaskRegistry {
  private readonly running = new Map<string, AbortController>();
  /**
   * Ids cancelled before their work registered (req-464): the renderer mints the id and can
   * press Stop while main is still preparing the call, or between two calls of one ask. The
   * next `run` under such an id starts aborted. Bounded -- an id is never reused, so a stale
   * entry only waits to be pushed out.
   */
  private readonly early: string[] = [];

  /**
   * Runs `work` with an abort signal registered under `taskId`, clearing
   * the registration when it settles. A `taskId` that is already running is
   * replaced -- ids come from `crypto.randomUUID`, so that only happens if
   * a caller reuses one, and the newer request is the one worth keeping.
   */
  async run<T>(taskId: string | undefined, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    if (taskId) {
      this.running.get(taskId)?.abort();
      this.running.set(taskId, controller);
      const early = this.early.indexOf(taskId);
      if (early !== -1) {
        this.early.splice(early, 1);
        controller.abort();
      }
    }
    try {
      return await work(controller.signal);
    } finally {
      if (taskId && this.running.get(taskId) === controller) {
        this.running.delete(taskId);
      }
    }
  }

  /**
   * Aborts a running task. Returns whether there was one to abort; an id not running (yet)
   * is remembered, so its work starts aborted when it registers.
   */
  cancel(taskId: string): boolean {
    const controller = this.running.get(taskId);
    if (!controller) {
      this.early.push(taskId);
      if (this.early.length > EARLY_CANCEL_LIMIT) {
        this.early.shift();
      }
      return false;
    }
    controller.abort();
    this.running.delete(taskId);
    return true;
  }

  get size(): number {
    return this.running.size;
  }
}

// The cancellation helpers live in shared/ since the vault tool set moved there (req-167).
export { CANCELLED_MESSAGE, cancelledError, isAbortError, isSignalAborted } from '../../shared/abort';
