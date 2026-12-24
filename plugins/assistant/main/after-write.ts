/**
 * D-314: what the Assistant's engine does after a turn is in the chat note — its manifest, an edit's outcome, what it
 * saw of the document. Each step runs, also after another failed, and what fails is named, never thrown: the turn is
 * written, so a failure here is said beside the answer (`TurnResult.afterWrite`), never as the turn's error.
 */
import type { AfterWriteFailure, AfterWriteStep } from '../../../shared/conversation';

/** One step after the write: which step it is, and the work (undefined = nothing to do). */
export type AfterWriteWork = readonly [step: AfterWriteStep, run: () => Promise<unknown> | undefined];

/** Runs every step in order; answers what failed, each with its reason, or undefined when nothing did. */
export async function afterWrite(steps: readonly AfterWriteWork[], log?: (message: string) => void): Promise<AfterWriteFailure[] | undefined> {
  const failed: AfterWriteFailure[] = [];
  for (const [step, run] of steps) {
    try {
      await run();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      failed.push({ step, reason });
      log?.(`after the write, ${step} failed: ${reason}`);
    }
  }
  return failed.length === 0 ? undefined : failed;
}
