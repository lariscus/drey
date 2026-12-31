/**
 * Waits for runs of a pipeline to end, because the owner asked to be told. The program looks, no model does. A watch is on one
 * run and ends with it, or when he stops it. It is kept over a restart: while Drey is closed nobody looks, and the first
 * look after the start finds a run that ended meanwhile.
 */
import { PipelineError, type PipelineHost, type PipelineRun, type RunState } from './pipeline-host';
import type { PipelineRepo } from './pipeline-asked';
import { runText } from './run-report';

export const LOOK_EVERY_MS = 60_000;
/** Each holds pieces of a log, and what they brought is long said. Without an end the file would only grow. */
const KEPT_ENDED = 50;

/** `run`: the run is over. `setup`, `gone`: it cannot be looked at any more. `stopped`: by the owner. */
export type WatchEnd = {
  readonly why: 'run' | 'setup' | 'gone' | 'stopped';
  readonly state: RunState;
  readonly word: string;
  /** For the model that answers him. */
  readonly text: string;
};

export interface RunWatch {
  readonly id: string;
  readonly repo: PipelineRepo;
  readonly run: Pick<PipelineRun, 'id' | 'name' | 'branch' | 'title' | 'attempt' | 'url'>;
  readonly end?: WatchEnd;
}

export interface RunWatchesDeps {
  readonly host: PipelineHost;
  readonly load: () => Promise<readonly RunWatch[]>;
  readonly save: (watches: readonly RunWatch[]) => Promise<void>;
  /** A watch began or ended, or how it stands is different. */
  readonly changed: () => void;
  /** It ended by itself: the owner is told. */
  readonly over: (watch: RunWatch) => void;
  readonly log: (message: string) => void;
  readonly everyMs?: number;
}

const watchId = ({ vaultId }: PipelineRepo, run: number): string => `${vaultId}:${run}`;

export class RunWatches {
  private readonly watches = new Map<string, RunWatch>();
  /** What looks after each open one; its abort ends the watch and the call that runs. */
  private readonly looking = new Map<string, AbortController>();
  /** The last look at these did not get through. */
  private readonly unreached = new Set<string>();
  private readonly work = new Set<Promise<void>>();
  private saving: Promise<void> = Promise.resolve();
  private known = false;
  private disposed = false;

  constructor(private readonly deps: RunWatchesDeps) {}

  /** Goes on with what was watched when Drey closed. */
  resume(): void {
    // What begins meanwhile is written after this, so it does not take the place of what the file holds.
    this.saving = this.deps
      .load()
      .catch((error: unknown): readonly RunWatch[] => {
        this.deps.log(`the watched runs were not read: ${String(error)}`);
        return [];
      })
      .then((kept) => {
        for (const watch of this.disposed ? [] : kept.filter(({ id }) => !this.watches.has(id))) {
          this.watches.set(watch.id, watch);
          if (watch.end === undefined) {
            this.begin(watch.id);
          }
        }
        this.known = true;
        this.deps.changed();
      });
  }

  /** Whether the file was read: before, an empty list says nothing. */
  isKnown(): boolean {
    return this.known;
  }

  /** A run watched already goes on being watched once. */
  start(repo: PipelineRepo, { id: run, name, branch, title, attempt, url }: PipelineRun): RunWatch {
    const id = watchId(repo, run);
    const known = this.watches.get(id);
    if (known !== undefined && known.end === undefined) {
      return known;
    }
    const watch: RunWatch = { id, repo, run: { id: run, name, branch, title, attempt, url } };
    this.watches.delete(id);
    this.keep(watch);
    this.later(id, this.controllerOf(id));
    return watch;
  }

  /** Answers the watches it ended: those on `run`, or all. */
  stop(vaultIds: readonly string[], run?: number): readonly RunWatch[] {
    const ended = this.open(vaultIds).filter((watch) => run === undefined || watch.run.id === run);
    for (const watch of ended) {
      this.keep({ ...watch, end: { why: 'stopped', state: 'open', word: '', text: `The user stopped the watch on ${watch.run.name} himself, before the run was over. Say so in one short sentence.` } });
    }
    return ended;
  }

  open(vaultIds: readonly string[]): readonly RunWatch[] {
    return this.of(vaultIds).filter(({ end }) => end === undefined);
  }

  /** All that is known of the folders, the ended ones too. */
  of(vaultIds: readonly string[]): readonly RunWatch[] {
    return [...this.watches.values()].filter(({ repo }) => vaultIds.includes(repo.vaultId));
  }

  find(id: string): RunWatch | null {
    return this.watches.get(id) ?? null;
  }

  isUnreached(id: string): boolean {
    return this.unreached.has(id);
  }

  /** Drey ends or the plugin is switched off: what is open stays in the file. */
  dispose(): void {
    this.disposed = true;
    this.looking.forEach((controller) => controller.abort());
    this.looking.clear();
  }

  /** Resolves once no look runs and what is known is written. */
  async idle(): Promise<void> {
    while (this.work.size > 0) {
      await Promise.all(this.work);
    }
    await this.saving;
  }

  private controllerOf(id: string): AbortController {
    const controller = new AbortController();
    this.looking.set(id, controller);
    return controller;
  }

  private begin(id: string, controller = this.controllerOf(id)): void {
    const work = this.look(id, controller).catch((error: unknown) => this.deps.log(`a watched run was not looked at: ${String(error)}`));
    this.work.add(work);
    void work.finally(() => this.work.delete(work));
  }

  private later(id: string, controller: AbortController): void {
    const timer = setTimeout(() => this.begin(id, controller), this.deps.everyMs ?? LOOK_EVERY_MS);
    controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  }

  private async look(id: string, controller: AbortController): Promise<void> {
    const { host } = this.deps;
    const { signal } = controller;
    const watch = this.watches.get(id);
    if (watch === undefined || signal.aborted) {
      return;
    }
    let end: WatchEnd | null = null;
    let reached = true;
    try {
      const run = await host.run(watch.repo.root, watch.run.id, signal);
      end = run.state === 'open' ? null : { why: 'run', state: run.state, word: run.word, text: `The run he asked to be told about is over.\n${await runText(host, watch.repo.root, run, signal)}` };
    } catch (error) {
      if (!signal.aborted) {
        const kind = error instanceof PipelineError ? error.kind : 'failed';
        // No network, or a bad moment of the host: the next look may get through.
        reached = kind !== 'failed';
        end = kind === 'failed' ? null : { why: kind, state: 'open', word: '', text: `${watch.run.name} is no longer watched, and how it ended is not known. ${(error as Error).message}` };
      }
    }
    if (signal.aborted) {
      return;
    }
    if (end !== null) {
      const ended = { ...watch, end };
      this.keep(ended);
      this.deps.over(ended);
      return;
    }
    if (reached === this.unreached.has(id)) {
      this.unreached[reached ? 'delete' : 'add'](id);
      this.deps.changed();
    }
    this.later(id, controller);
  }

  private keep(watch: RunWatch): void {
    this.watches.set(watch.id, watch);
    if (watch.end !== undefined) {
      this.looking.get(watch.id)?.abort();
      this.looking.delete(watch.id);
      this.unreached.delete(watch.id);
    }
    const ended = [...this.watches.values()].filter(({ end }) => end !== undefined);
    ended.slice(0, Math.max(0, ended.length - KEPT_ENDED)).forEach(({ id }) => this.watches.delete(id));
    this.saving = this.saving.then(() => this.deps.save([...this.watches.values()])).catch((error: unknown) => this.deps.log(`the watched runs were not kept: ${String(error)}`));
    this.deps.changed();
  }
}
