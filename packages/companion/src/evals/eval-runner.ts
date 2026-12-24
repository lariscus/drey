/**
 * Runs the replay suite against one companion (req-538): every case in
 * order, one at a time (a local model serves one request well, and turns of
 * one companion never overlap), each case `repeats` times in a
 * row (req-555: one run per case is noise; the case passes on the majority),
 * graded as it comes back; the voice judge, when given, weighs every attempt
 * of a voice case on top of its checks.
 */
import type { CompanionUnderTest } from './companion-under-test';
import type { CompanionReply, EvalCase } from './eval-case';
import { caseResultOf, gradeAttempt, scoreRun, type AttemptResult, type CaseResult, type JudgeOutcome, type RunScore } from './grader';

/** The judge as the runner needs it ({@link VoiceJudge} fits). */
export interface CaseJudge {
  readonly version: string;
  /** The temperature the judge asks for; null = none sent (the provider's default). */
  readonly temperature: number | null;
  judge(evalCase: EvalCase, reply: CompanionReply): Promise<JudgeOutcome>;
}

export interface RunOptions {
  /** Attempts per case; 1 when absent (the CI specs). */
  readonly repeats?: number;
  /** Called once per case, after its last attempt. */
  readonly progress?: (result: CaseResult) => void;
}

export interface RunResult {
  readonly companion: string;
  /** The judge prompt's version; null = the judge did not run (CI, or no judge endpoint). */
  readonly judge: string | null;
  /** The temperature the judge asked for; null = none sent, or no judge. */
  readonly judgeTemperature: number | null;
  readonly repeats: number;
  readonly cases: readonly CaseResult[];
  readonly score: RunScore;
}

export class EvalRunner {
  private readonly repeats: number;
  private readonly progress: (result: CaseResult) => void;

  constructor(
    private readonly companion: CompanionUnderTest,
    private readonly judge: CaseJudge | null = null,
    options: RunOptions = {},
  ) {
    this.repeats = Math.max(1, Math.floor(options.repeats ?? 1));
    this.progress = options.progress ?? (() => undefined);
  }

  async run(cases: readonly EvalCase[]): Promise<RunResult> {
    const results: CaseResult[] = [];
    for (const evalCase of cases) {
      const attempts: AttemptResult[] = [];
      for (let attempt = 0; attempt < this.repeats; attempt++) {
        attempts.push(await this.attempt(evalCase));
      }
      const result = caseResultOf(evalCase, attempts);
      this.progress(result);
      results.push(result);
    }
    return {
      companion: this.companion.name,
      judge: this.judge?.version ?? null,
      judgeTemperature: this.judge?.temperature ?? null,
      repeats: this.repeats,
      cases: results,
      score: scoreRun(results),
    };
  }

  private async attempt(evalCase: EvalCase): Promise<AttemptResult> {
    const reply = await this.companion.respond(evalCase);
    const judge = this.judge;
    if (judge === null || evalCase.judge === undefined || reply.failure !== undefined) {
      return gradeAttempt(evalCase, reply);
    }
    return gradeAttempt(evalCase, reply, await judge.judge(evalCase, reply));
  }
}
