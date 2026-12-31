/**
 * Pia looks at the build pipeline of a project (ADR-0204), reading only. A call goes out to the host of the repository, so it
 * needs the Web button and is asked about like every call that reaches the internet; what comes back is text from others.
 */
import type { AbilityAnswer, AbilityArgs, AbilityCall, AbilityNews, AbilityRequest, AbilityText, AbilityThing, AbilityTool, PluginAbility, Unsubscribe } from '../../../../shared/plugin-api';
import type strings from '../../strings.en.json';
import { AskedWrongly, branchIn, idIn, neededId, pipelineFile, repoIn, type PipelineRepo } from './pipeline-asked';
import { PIPELINE_GUIDE } from './pipeline-guide';
import { PipelineError, type PipelineHost, type PipelineRun } from './pipeline-host';
import { redRun, releasesText, runsText, runText } from './run-report';
import type { RunWatch, RunWatches } from './run-watches';
import { partOfLog } from './step-logs';

export const ABILITY_ID = 'git.pipeline';

const REPOSITORY = { type: 'string', description: 'The name of the repository in the workspace. Needed only where there are several.' } as const;
const RUN = { type: 'integer', description: 'The id of a run.' } as const;

export type PipelineText = (key: keyof typeof strings, params?: Readonly<Record<string, string>>) => string;

export interface PipelineAbilityDeps {
  readonly host: PipelineHost;
  readonly watches: Pick<RunWatches, 'start' | 'stop' | 'open' | 'of' | 'find' | 'isUnreached' | 'isKnown'>;
  /** The repositories in these folders that have a remote. */
  readonly repos: (vaultIds: readonly string[]) => Promise<readonly PipelineRepo[]>;
  readonly text: PipelineText;
  /** Shows the page of a run in the owner's browser. */
  readonly openPage: (url: string, windowId: number) => void;
  readonly onChange: (changed: () => void) => Unsubscribe;
}

/** How a watched run ended, or why it is watched no longer, for the owner. */
export function endWords({ run: { name, branch }, end }: RunWatch, text: PipelineText): string {
  const params = { name, branch, word: end?.word ?? '' };
  switch (end?.why) {
    case 'setup':
      return text('git.pipeline.over.setup', params);
    case 'gone':
      return text('git.pipeline.over.gone', params);
    default:
      return text(end?.state === 'passed' ? 'git.pipeline.over.passed' : end?.state === 'failed' ? 'git.pipeline.over.failed' : 'git.pipeline.over.other', params);
  }
}

/** Something the call says by itself, with nothing of the host's in it. */
const own = (text: string, rest: Partial<AbilityAnswer> = {}): AbilityAnswer => ({ text, files: [], foreign: [], ...rest });

export class PipelineAbility {
  constructor(private readonly deps: PipelineAbilityDeps) {}

  ability(name: string): PluginAbility {
    const { watches, openPage, onChange } = this.deps;
    return {
      id: ABILITY_ID,
      name,
      guide: { id: 'pipeline', when: 'why a build pipeline is red, whether a version is out, or telling him when a run is through', text: () => PIPELINE_GUIDE },
      tools: this.tools(),
      state: (request) => Promise.resolve(this.state(request)),
      things: {
        read: (id) => Promise.resolve(this.thing(id)),
        open: (id, windowId) => {
          const watch = watches.find(id);
          if (watch !== null) {
            openPage(watch.run.url, windowId);
          }
        },
        news: (request) => Promise.resolve(this.news(request)),
        outcome: (id) => Promise.resolve(this.outcome(id)),
      },
      onChange,
    };
  }

  private tools(): readonly AbilityTool[] {
    const { text } = this.deps;
    return [
      {
        name: 'git_pipeline',
        title: text('git.pipeline.look'),
        description: 'Reads the build pipeline (GitHub Actions) and the releases of a Git repository of the workspace. Changes nothing. look "runs": the latest runs, with the jobs and the end of the log of the newest red one. "run": one run with its jobs and the end of the log of its failed steps. "log": more of the log of the failed steps of one job, from its end backwards. "releases": the published versions.',
        parameters: {
          type: 'object',
          properties: {
            look: { type: 'string', enum: ['runs', 'run', 'log', 'releases'] },
            repository: REPOSITORY,
            branch: { type: 'string', description: 'With "runs": only those of this branch or tag.' },
            run: { ...RUN, description: 'With "run" and "log": its id.' },
            job: { type: 'integer', description: 'With "log": the id of the job.' },
            part: { type: 'integer', description: 'With "log": 1 is the end of the log, 2 what stands before it, and so on.' },
          },
          required: ['look'],
        },
        does: 'reads',
        outside: 'world',
        run: (args, call) => this.answered(() => this.look(args, call)),
      },
      {
        name: 'git_pipeline_watch',
        title: text('git.pipeline.watch'),
        description: 'Watches one run of the pipeline until it is over. The program looks every minute while Drey is open; the outcome comes into this chat by itself. Without `run` it takes the one that is at work.',
        parameters: { type: 'object', properties: { repository: REPOSITORY, run: RUN } },
        // It only looks, and starts nothing outside. He asked for it, and its row says that it goes on.
        does: 'prepares',
        outside: 'world',
        run: (args, call) => this.answered(() => this.watch(args, call)),
      },
      {
        name: 'git_pipeline_unwatch',
        title: text('git.pipeline.unwatch'),
        description: 'Stops watching a run of the pipeline, or all without `run`. The run itself goes on.',
        parameters: { type: 'object', properties: { run: RUN } },
        // Nothing is lost but the news of a run, and he can have it watched again.
        does: 'prepares',
        run: (args, call) => this.answered(() => Promise.resolve(this.unwatch(args, call))),
      },
    ];
  }

  private async look(args: AbilityArgs, call: AbilityCall): Promise<AbilityAnswer> {
    const { host } = this.deps;
    const { signal } = call;
    switch (args['look']) {
      case 'runs': {
        const branch = branchIn(args);
        return this.inRepo(args, call, async (repo) => {
          const runs = await host.runs(repo.root, branch === undefined ? {} : { branch }, signal);
          const red = redRun(runs);
          const detail = red === null ? '' : `\n\nThe newest that is red now:\n${await runText(host, repo.root, await host.run(repo.root, red.id, signal), signal)}`;
          return { text: `${runsText(runs, repo.name, branch)}${detail}`, ...(red === null ? {} : { brief: red.name }) };
        });
      }
      case 'run': {
        const id = neededId(args, 'run');
        return this.inRepo(args, call, async (repo) => {
          const run = await host.run(repo.root, id, signal);
          return { text: await runText(host, repo.root, run, signal), brief: run.name };
        });
      }
      case 'log': {
        const id = neededId(args, 'run');
        const job = neededId(args, 'job');
        const part = idIn(args, 'part') ?? 1;
        return this.inRepo(args, call, async (repo) => {
          const found = (await host.run(repo.root, id, signal)).jobs.find((one) => one.id === job);
          if (found === undefined) {
            throw new AskedWrongly(`Run ${id} has no job ${job}: look "run" lists its jobs.`);
          }
          return { text: partOfLog(await host.failedLog(repo.root, found, signal), part) };
        });
      }
      case 'releases':
        return this.inRepo(args, call, async (repo) => ({ text: releasesText(await host.releases(repo.root, signal), repo.name) }));
      default:
        throw new AskedWrongly('`look` is one of "runs", "run", "log", "releases".');
    }
  }

  private async watch(args: AbilityArgs, call: AbilityCall): Promise<AbilityAnswer> {
    const { host } = this.deps;
    const asked = idIn(args, 'run');
    return this.inRepo(args, call, async (repo) => {
      if (asked === undefined) {
        const run = await this.atWork(repo, call.signal);
        return typeof run === 'string' ? { text: run } : this.begin(repo, run);
      }
      const run = await host.run(repo.root, asked, call.signal);
      return run.state === 'open' ? this.begin(repo, run) : { text: `This run is over already, so nothing is watched.\n${await runText(host, repo.root, run, call.signal)}`, brief: run.name };
    });
  }

  private begin(repo: PipelineRepo, run: PipelineRun): Omit<AbilityAnswer, 'files'> {
    const { id } = this.deps.watches.start(repo, run);
    return {
      text: `Watched from now on: run ${run.id}, ${run.name} on ${run.branch}, ${run.word}. The program looks every minute while Drey is open, and after a restart of Drey again. The outcome comes into this chat by itself: tell the user so, and look no further yourself.`,
      brief: run.name,
      shows: [id],
      reports: [id],
    };
  }

  /** The one run that is not over, or a word on why none is taken. */
  private async atWork(repo: PipelineRepo, signal: AbortSignal): Promise<PipelineRun | string> {
    const runs = await this.deps.host.runs(repo.root, {}, signal);
    const [run, second] = runs.filter(({ state }) => state === 'open');
    if (run === undefined) {
      return `No run is at work, so nothing is watched.\n${runsText(runs, repo.name)}`;
    }
    return second === undefined ? run : `Several runs are at work. Call again with \`run\`, for each the user means.\n${runsText(runs.filter(({ state }) => state === 'open'), repo.name)}`;
  }

  private unwatch(args: AbilityArgs, call: AbilityCall): AbilityAnswer {
    const run = idIn(args, 'run');
    const ended = this.deps.watches.stop(call.vaultIds, run);
    return own(ended.length === 0 ? 'No such run is watched.' : `No longer watched: run ${ended.map((watch) => watch.run.id).join(', ')}.`);
  }

  private async inRepo(args: AbilityArgs, { vaultIds }: AbilityCall, work: (repo: PipelineRepo) => Promise<Omit<AbilityAnswer, 'files'>>): Promise<AbilityAnswer> {
    const repo = repoIn(args, await this.deps.repos(vaultIds));
    return { ...(await work(repo)), files: [pipelineFile(repo)], foreign: [this.deps.host.name] };
  }

  /** A sentence of Drey's own on what to do is no text from others. */
  private async answered(work: () => Promise<AbilityAnswer>): Promise<AbilityAnswer> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AskedWrongly || (error instanceof PipelineError && error.kind !== 'failed')) {
        return own(error.message, { isError: true });
      }
      throw error;
    }
  }

  /** The ids, so that a word of his can stop one in any chat. */
  private state({ vaultIds }: AbilityRequest): string | null {
    const open = this.deps.watches.open(vaultIds);
    return open.length === 0 ? null : `Watched until it is over: run ${open.map(({ run }) => run.id).join(', ')}.`;
  }

  private thing(id: string): AbilityThing | null {
    const { watches, text } = this.deps;
    const watch = watches.find(id);
    return watch === null ? null : { title: text('git.pipeline.run', { name: watch.run.name, branch: watch.run.branch }), state: this.stateWords(watch) };
  }

  private stateWords({ id, end }: RunWatch): string {
    const { watches, text } = this.deps;
    if (end === undefined) {
      return text(watches.isUnreached(id) ? 'git.pipeline.state.unreached' : 'git.pipeline.state.watched');
    }
    if (end.why !== 'run') {
      return text('git.pipeline.state.unwatched');
    }
    return end.state === 'passed' ? text('git.pipeline.state.passed') : end.state === 'failed' ? text('git.pipeline.state.failed') : text('git.pipeline.state.other', { word: end.word });
  }

  /** What he stopped himself is no news to him. */
  private news({ vaultIds }: AbilityRequest): readonly AbilityNews[] | null {
    return !this.deps.watches.isKnown() ? null : this.deps.watches.of(vaultIds).flatMap((watch): AbilityNews[] =>
      watch.end === undefined || watch.end.why === 'stopped'
        ? []
        : [{ id: watch.id, why: watch.end.why === 'run' ? 'done' : 'broken', key: `over-${watch.run.attempt}`, text: { text: endWords(watch, this.deps.text), files: [pipelineFile(watch.repo)], foreign: [this.deps.host.name] } }],
    );
  }

  private outcome(id: string): AbilityText | null {
    const watch = this.deps.watches.find(id);
    return watch?.end === undefined ? null : { text: watch.end.text, files: [pipelineFile(watch.repo)], foreign: [this.deps.host.name] };
  }
}
