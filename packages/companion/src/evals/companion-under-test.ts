/**
 * The one seam between the eval suite and a companion (req-538): a case in,
 * the companion's reply out. Today's Pia is one adapter ({@link TodayPia});
 * the new core gets its own, and the fixtures, the grader,
 * the judge and the runner stay as they are.
 */
import type { CompanionReply, EvalCase } from './eval-case';

export interface CompanionUnderTest {
  /** What the result file records as the measured companion, e.g. "today's Pia (mission.md v13)". */
  readonly name: string;
  respond(evalCase: EvalCase): Promise<CompanionReply>;
}
