/**
 * GitHub Actions and releases, read through `gh`. These are all calls Drey makes; a run, a job and a branch are the only
 * values that go into them, and `pipeline-asked.ts` has checked them.
 */
import type { GhProgram } from './gh-program';
import { PipelineError, type PipelineHost, type PipelineJob, type PipelineRelease, type PipelineRun, type PipelineRunDetail, type RunState } from './pipeline-host';
import { stepLogs } from './step-logs';

/** A page of runs: the pushes of a day or two. An older one is found by its branch. */
const RUNS = 20;
const RELEASES = 10;
const RUN_FIELDS = 'attempt,conclusion,databaseId,displayTitle,headBranch,headSha,number,startedAt,status,updatedAt,url,workflowName';

type Fields = Readonly<Record<string, unknown>>;

const FAILED: ReadonlySet<string> = new Set(['failure', 'timed_out', 'startup_failure', 'action_required']);

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const number = (value: unknown): number => (typeof value === 'number' ? value : 0);
const list = (value: unknown): readonly Fields[] => (Array.isArray(value) ? value.filter((one): one is Fields => typeof one === 'object' && one !== null) : []);
/** gh writes a time that is not there yet as the year 1. */
const time = (value: unknown): string | null => (text(value) === '' || text(value).startsWith('0001-') ? null : text(value));

function stateOf({ status, conclusion }: Fields): { readonly state: RunState; readonly word: string } {
  if (status !== 'completed') {
    return { state: 'open', word: text(status) };
  }
  const word = text(conclusion);
  return { state: word === 'success' ? 'passed' : FAILED.has(word) ? 'failed' : 'other', word };
}

function runOf(fields: Fields): PipelineRun {
  const { state, word } = stateOf(fields);
  const workflow = text(fields['workflowName']) || 'Workflow';
  return {
    id: number(fields['databaseId']),
    name: `${workflow} #${number(fields['number'])}`,
    workflow,
    branch: text(fields['headBranch']),
    title: text(fields['displayTitle']),
    state,
    word,
    startedAt: text(fields['startedAt']),
    endedAt: state === 'open' ? null : time(fields['updatedAt']),
    commit: text(fields['headSha']).slice(0, 7),
    attempt: number(fields['attempt']),
    url: text(fields['url']),
  };
}

const jobOf = (fields: Fields): PipelineJob => ({
  id: number(fields['databaseId']),
  name: text(fields['name']),
  ...stateOf(fields),
  failedSteps: list(fields['steps']).filter((step) => stateOf(step).state === 'failed').map((step) => ({ name: text(step['name']), startedAt: time(step['startedAt']) ?? '', endedAt: time(step['completedAt']) ?? '' })),
});

const releaseOf = (fields: Fields): PipelineRelease => ({
  tag: text(fields['tagName']),
  name: text(fields['name']),
  publishedAt: time(fields['publishedAt']),
  draft: fields['isDraft'] === true,
  preRelease: fields['isPrerelease'] === true,
  latest: fields['isLatest'] === true,
});

function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    throw new PipelineError('failed', '`gh` answered with something that is no JSON.');
  }
}

export class GitHubHost implements PipelineHost {
  readonly name = 'GitHub';

  constructor(private readonly gh: Pick<GhProgram, 'run'>) {}

  async runs(folder: string, { branch }: { readonly branch?: string }, signal: AbortSignal): Promise<readonly PipelineRun[]> {
    const only = branch === undefined ? [] : [`--branch=${branch}`];
    return list(parsed(await this.gh.run(folder, ['run', 'list', `--limit=${RUNS}`, `--json=${RUN_FIELDS}`, ...only], signal))).map(runOf);
  }

  async run(folder: string, id: number, signal: AbortSignal): Promise<PipelineRunDetail> {
    const [fields] = list([parsed(await this.gh.run(folder, ['run', 'view', String(id), `--json=${RUN_FIELDS},jobs`], signal))]);
    if (fields === undefined || number(fields['databaseId']) !== id) {
      throw new PipelineError('failed', '`gh` answered without the run.');
    }
    return { ...runOf(fields), jobs: list(fields['jobs']).map(jobOf) };
  }

  async failedLog(folder: string, job: PipelineJob, signal: AbortSignal): Promise<ReturnType<typeof stepLogs>> {
    return stepLogs(await this.gh.run(folder, ['run', 'view', `--job=${job.id}`, '--log-failed'], signal), job.failedSteps);
  }

  async releases(folder: string, signal: AbortSignal): Promise<readonly PipelineRelease[]> {
    return list(parsed(await this.gh.run(folder, ['release', 'list', `--limit=${RELEASES}`, '--json=isDraft,isLatest,isPrerelease,name,publishedAt,tagName'], signal))).map(releaseOf);
  }
}
