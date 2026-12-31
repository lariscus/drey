/** From the log `gh run view --log-failed` prints to the lines a model gets: the end of each failed step, more on request. */
import type { StepLog } from './pipeline-host';

/** A step fails at its end. So much of it holds the failed tests with their reasons; the rest is one call away. */
const FIRST_LINES = 60;
const MORE_LINES = 200;
/** A bundled file printed as one line would take the place of all others. */
const LINE_CHARS = 500;

// eslint-disable-next-line no-control-regex -- the colours a program writes into its output
const COLOURS = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const TIME = /^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/;

/** Each line is `job<tab>step<tab>time text`. */
export function stepLogs(output: string): readonly StepLog[] {
  const steps = new Map<string, string[]>();
  for (const line of output.split(/\r?\n/)) {
    const [, step, ...rest] = line.split('\t');
    if (step === undefined || rest.length === 0) {
      continue;
    }
    const words = rest.join('\t').replace(TIME, '').replace(COLOURS, '').trimEnd();
    const lines = steps.get(step) ?? [];
    steps.set(step, lines);
    lines.push(words.length > LINE_CHARS ? `${words.slice(0, LINE_CHARS)} [line cut]` : words);
  }
  return [...steps].map(([step, lines]) => ({ step, lines }));
}

/** The end of each step. */
export const endOfSteps = (logs: readonly StepLog[]): string =>
  logs.map(({ step, lines }) => {
    const shown = lines.slice(-FIRST_LINES);
    return `Step ${JSON.stringify(step)}, ${shown.length < lines.length ? `the last ${shown.length} of ${lines.length} lines` : 'whole'}:\n${shown.join('\n')}`;
  }).join('\n\n');

/** Part 1 is the end of the whole log, part 2 what stands before it. */
export function partOfLog(logs: readonly StepLog[], part: number): string {
  const all = logs.flatMap(({ step, lines }) => lines.map((line) => ({ step, line })));
  const to = all.length - (part - 1) * MORE_LINES;
  if (to <= 0) {
    return all.length === 0 ? 'The log of the failed steps is empty.' : `The log has ${all.length} lines, and part ${part - 1} was its beginning.`;
  }
  const from = Math.max(0, to - MORE_LINES);
  const shown = all.slice(from, to).flatMap(({ step, line }, at, lines) => (step === lines[at - 1]?.step ? [line] : [`[step ${JSON.stringify(step)}]`, line]));
  return `Lines ${from + 1} to ${to} of ${all.length}${from > 0 ? `; what stands before them is part ${part + 1}` : ''}:\n${shown.join('\n')}`;
}
