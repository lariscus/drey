/**
 * From the log `gh run view --log-failed` prints to the lines a model gets: of each failed step the lines that say why, more
 * on request. gh often cannot tell which step a line belongs to: then the log is that of the whole job, and the times say it.
 */
import type { FailedStep, StepLog } from './pipeline-host';

/** Test runners print the name of a failed test, its message and a comparison: so much holds them, and the summary at the end. */
const FIRST_LINES = 60;
const MORE_LINES = 200;
/** A bundled file printed as one line would take the place of all others. */
const LINE_CHARS = 500;

const NO_STEP = 'UNKNOWN STEP';
const ERROR = '##[error]';
/** The runner's own last word on a step that failed. */
const EXIT = '##[error]Process completed with exit code';
const SECOND_MS = 1000;

// eslint-disable-next-line no-control-regex -- the colours a program writes into its output; gh prints their first sign as `^[`
const COLOURS = /(?:\u001b|\^\[)\[[0-9;?]*[ -/]*[@-~]/g;
const TIME = /^\uFEFF?(\d{4}-\d\d-\d\dT[\d:.]+Z) ?/;

interface LogLine {
  readonly step: string;
  /** NaN before the first line with a time. */
  readonly at: number;
  readonly words: string;
}

/** Each line is `job<tab>step<tab>time text`; one that a program broke has no time and belongs to the line before it. */
function linesOf(output: string): readonly LogLine[] {
  let at = NaN;
  return output.split(/\r?\n/).flatMap((line): LogLine[] => {
    const [, step, ...rest] = line.split('\t');
    if (step === undefined || rest.length === 0) {
      return [];
    }
    const text = rest.join('\t');
    const time = TIME.exec(text)?.[1];
    at = time === undefined ? at : Date.parse(time);
    const words = text.replace(TIME, '').replace(COLOURS, '').trimEnd();
    return [{ step, at, words: words.length > LINE_CHARS ? `${words.slice(0, LINE_CHARS)} [line cut]` : words }];
  });
}

const wordsOf = (lines: readonly LogLine[]): readonly string[] => lines.map(({ words }) => words);

function byName(lines: readonly LogLine[]): readonly StepLog[] {
  return [...new Set(lines.map(({ step }) => step))].map((step) => ({ step, lines: wordsOf(lines.filter((line) => line.step === step)) }));
}

/** A step's times are whole seconds, so its last one also holds the first lines of what came after: the runner's word ends it there. */
function byTime(lines: readonly LogLine[], steps: readonly FailedStep[]): readonly StepLog[] {
  let from = 0;
  return steps.flatMap(({ name, startedAt, endedAt }) => {
    const [start, last] = [Date.parse(startedAt), Date.parse(endedAt)];
    const own = lines.slice(from).filter(({ at }) => at >= start && at < last + SECOND_MS);
    if (own.length === 0) {
      return [];
    }
    const exit = own.findIndex(({ at, words }) => at >= last && words.startsWith(EXIT));
    const shown = exit === -1 ? own : own.slice(0, exit + 1);
    from = lines.indexOf(shown.at(-1)!) + 1;
    return [{ step: name, lines: wordsOf(shown) }];
  });
}

/** Neither names nor times: what follows the last error is the cleanup. */
function upToLastError(lines: readonly LogLine[], steps: readonly FailedStep[]): readonly StepLog[] {
  const last = lines.map(({ words }) => words.startsWith(ERROR)).lastIndexOf(true);
  return lines.length === 0 ? [] : [{ step: steps.map(({ name }) => name).join(', ') || 'unknown', lines: wordsOf(last === -1 ? lines : lines.slice(0, last + 1)) }];
}

/** `steps`: the failed ones of the job, in their order. */
export function stepLogs(output: string, steps: readonly FailedStep[]): readonly StepLog[] {
  const lines = linesOf(output);
  if (lines.some(({ step }) => step !== NO_STEP)) {
    return byName(lines);
  }
  const found = byTime(lines, steps);
  return found.length > 0 ? found : upToLastError(lines, steps);
}

/** The end of each step and, where a program went on for long after its first error, the lines up to that one. */
export const endOfSteps = (logs: readonly StepLog[]): string => logs.map(endOfStep).join('\n\n');

function endOfStep({ step, lines }: StepLog): string {
  const end = Math.max(0, lines.length - FIRST_LINES);
  const error = lines.findIndex((line) => line.startsWith(ERROR));
  const [from, to] = error === -1 ? [end, end] : [Math.min(end, Math.max(0, error + 1 - FIRST_LINES)), Math.min(end, error + 1)];
  const shown = [...lines.slice(from, to), ...(to < end && to > from ? [`[${end - to} lines left out]`] : []), ...lines.slice(to > from ? end : from)];
  const count = lines.length - end + (to - from);
  return `Step ${JSON.stringify(step)}, ${count === lines.length ? 'whole' : `${count} of ${lines.length} lines`}:\n${shown.join('\n')}`;
}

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
