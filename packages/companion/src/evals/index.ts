/**
 * The companion eval suite (req-538), host-neutral since req-551: the 46 cases, the checks, the grader, the
 * runner, the voice judge over a host's transport, the result file over the `CompanionFiles` port. A host
 * writes one `CompanionUnderTest` adapter per companion it runs (today's Pia in the engine, the relayed Pia
 * in the tickets plugin's main).
 */
export type { CompanionUnderTest } from './companion-under-test';
export * from './eval-case';
export { EvalRunner, type CaseJudge, type RunOptions, type RunResult } from './eval-runner';
export { caseResultOf, gradeAttempt, gradeCase, isJudgeError, passBar, scoreRun, type AttemptResult, type CaseResult, type JudgeError, type JudgeOutcome, type JudgeVerdict, type RunScore } from './grader';
export { ALL_CASES, SUITE_VERSION } from './fixtures/index';
export { endpointFromEnv, type ModelEndpoint } from './model-endpoint';
export { CLOSER_PHRASES, OPENER_PHRASES, ownProse, plainWritingFindings, plainWritingVerdict, type PlainWritingFinding } from './plain-writing';
export { BASELINE_NAME, LAST_RUN_NAME, RESULTS_FOLDER, readBaseline, resultFileOf, scoreLines, writeResult, type ResultFile, type ResultMeta } from './result-file';
export { JUDGE_PROMPT_NAME, VoiceJudge, judgeVersionOf, verdictOf, type JudgeSampling, type JudgeTransport } from './voice-judge';
export { DEFAULT_JUDGE_TEMPERATURE, DEFAULT_REPEATS, judgeTemperatureFromEnv, repeatsFromEnv } from './run-settings';
