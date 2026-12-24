/**
 * The result file of a live eval run (req-538): what was measured (suite,
 * companion, prompts, model), the score per category, the bar's verdict, and
 * every case with every attempt's reply (req-555), so a later run can be compared and a reply read
 * back. The baseline is the result file of the run before req-539 (C0a).
 * No API key and no conversation outside the fixtures ever lands here.
 * Host-neutral (req-551): the files go through the package's `CompanionFiles`
 * port; the live run hands in a disk adapter.
 */
import type { CompanionFiles } from '../ports/companion-files';
import type { RunResult } from './eval-runner';
import { passBar, type RunScore } from './grader';

/** The folder beside this module the live run writes into, and its two files. */
export const RESULTS_FOLDER = 'results';
export const BASELINE_NAME = 'baseline.json';
export const LAST_RUN_NAME = 'last-run.json';

export interface ResultMeta {
  readonly suite: number;
  readonly date: string;
  readonly provider: string;
  readonly model: string;
}

export interface ResultFile extends ResultMeta {
  readonly companion: string;
  readonly judge: string | null;
  /** req-555: attempts per case; a case's result is the majority of its attempts. Absent in result files before req-555 (one attempt). */
  readonly repeats: number;
  /** req-555: the temperature each request carried; null = none sent (the provider's default). Pia's turn is sent as in production. */
  readonly temperature: { readonly companion: null; readonly judge: number | null };
  readonly score: RunScore;
  readonly bar: { readonly ok: boolean; readonly reasons: readonly string[]; readonly againstBaseline: boolean };
  readonly cases: RunResult['cases'];
}

export function resultFileOf(run: RunResult, meta: ResultMeta, baseline: RunScore | null): ResultFile {
  const bar = passBar(run.score, baseline ?? undefined);
  return {
    ...meta,
    companion: run.companion,
    judge: run.judge,
    repeats: run.repeats,
    temperature: { companion: null, judge: run.judgeTemperature },
    score: run.score,
    bar: { ...bar, againstBaseline: baseline !== null },
    cases: run.cases,
  };
}

/** The committed baseline's score; null before the first baseline run or when the file does not read. */
export async function readBaseline(files: CompanionFiles, path: string): Promise<RunScore | null> {
  try {
    const text = await files.read(path);
    return text === null ? null : (JSON.parse(text) as ResultFile).score;
  } catch {
    return null;
  }
}

export function writeResult(files: CompanionFiles, path: string, result: ResultFile): Promise<void> {
  return files.write(path, `${JSON.stringify(result, null, 2)}\n`);
}

/** One line per category for the console and the changelog: `memory 7/8 (88 %)`. */
export function scoreLines(score: RunScore): string[] {
  const line = (name: string, s: RunScore['overall']): string => `${name} ${s.passed}/${s.total} (${Math.round(s.rate * 100)} %)`;
  return [
    ...Object.entries(score.categories).map(([name, s]) => line(name, s)),
    line('overall', score.overall),
    `critical failures: ${score.criticalFailures.join(', ') || 'none'}`,
    ...((score.judgeErrors ?? []).length === 0 ? [] : [`judge errors: ${(score.judgeErrors ?? []).join(', ')}`]),
  ];
}
