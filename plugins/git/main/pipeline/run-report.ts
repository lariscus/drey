/** What a model reads of runs and releases. */
import type { PipelineHost, PipelineJob, PipelineRelease, PipelineRun, PipelineRunDetail } from './pipeline-host';
import { endOfSteps } from './step-logs';

/** In a matrix the same error stands in every job: a few logs say it, the others are named and can be asked for. */
const JOBS_WITH_LOG = 3;

const headline = (run: PipelineRun): string =>
  `run ${run.id}: ${run.name} on ${run.branch}, ${run.word}. ${JSON.stringify(run.title)}, commit ${run.commit}, started ${run.startedAt}${run.endedAt === null ? '' : `, ended ${run.endedAt}`}. ${run.url}`;

const jobLine = ({ id, name, word, failedSteps }: PipelineJob): string =>
  `- job ${id} ${JSON.stringify(name)}: ${word}${failedSteps.length === 0 ? '' : ` in ${failedSteps.map((step) => JSON.stringify(step.name)).join(', ')}`}`;

export const runsText = (runs: readonly PipelineRun[], repository: string, branch?: string): string => {
  const where = `${JSON.stringify(repository)}${branch === undefined ? '' : ` on ${branch}`}`;
  return runs.length === 0 ? `No runs of ${where}.` : `The latest runs of ${where}, the newest first:\n${runs.map((run) => `- ${headline(run)}`).join('\n')}`;
};

/** The newest run that is red now: no later run of the same workflow on that branch has ended since. */
export function redRun(runs: readonly PipelineRun[]): PipelineRun | null {
  const ended = runs.filter(({ state }) => state === 'passed' || state === 'failed');
  return ended.find((run) => run.state === 'failed' && ended.find(({ workflow, branch }) => workflow === run.workflow && branch === run.branch) === run) ?? null;
}

/** A run with its jobs and, for the failed ones, the end of their log. */
export async function runText(host: PipelineHost, folder: string, run: PipelineRunDetail, signal: AbortSignal): Promise<string> {
  const failed = run.jobs.filter(({ state }) => state === 'failed');
  const parts = [`${headline(run)}\nJobs:\n${run.jobs.map(jobLine).join('\n')}`];
  for (const job of failed.slice(0, JOBS_WITH_LOG)) {
    parts.push(`Log of the failed steps of job ${job.id} ${JSON.stringify(job.name)}. ${await logEnd(host, folder, job, signal)}`);
  }
  if (failed.length > JOBS_WITH_LOG) {
    parts.push(`The logs of the other ${failed.length - JOBS_WITH_LOG} failed jobs are not shown here; ask for one by its job id.`);
  }
  return parts.join('\n\n');
}

/** Without its log the rest of the run still says something. */
async function logEnd(host: PipelineHost, folder: string, job: PipelineJob, signal: AbortSignal): Promise<string> {
  try {
    return endOfSteps(await host.failedLog(folder, job, signal)) || 'It is empty.';
  } catch (error) {
    signal.throwIfAborted();
    return `It could not be read: ${error instanceof Error ? error.message : String(error)}`;
  }
}

export const releasesText = (releases: readonly PipelineRelease[], repository: string): string =>
  releases.length === 0
    ? `${JSON.stringify(repository)} has no releases.`
    : `The releases of ${JSON.stringify(repository)}, the newest first:\n${releases.map(releaseLine).join('\n')}`;

function releaseLine({ tag, name, publishedAt, draft, preRelease, latest }: PipelineRelease): string {
  const marks = [draft ? 'a draft, not out yet' : `published ${publishedAt ?? 'at an unknown time'}`, ...(preRelease ? ['a pre-release'] : []), ...(latest ? ['the latest'] : [])];
  return `- ${tag}${name === '' || name === tag ? '' : ` ${JSON.stringify(name)}`}: ${marks.join(', ')}`;
}
