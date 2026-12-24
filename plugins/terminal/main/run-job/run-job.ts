import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { endJobsArgs, helperEnvironment, holdJobArgs, jobNameOf, programsOf } from './job-script';

/** Everything one command started, also when what started it has ended. */
export interface RunJob {
  readonly name: string;
  /**
   * Puts the shell in, before it has started anything; false when it is not (no longer) the child of `parentPid`, or was
   * born only after `answered`, when its number was named.
   */
  assign(pid: number, parentPid: number, answered: number): Promise<boolean>;
  /** The names of the programs in it; null when nobody can tell any more. */
  programs(): Promise<readonly string[] | null>;
  /** Ends every process in it that is not let be; false when one is left, null when nobody could be asked. */
  end(): Promise<boolean | null>;
  /** Lets go of it. What is in it runs on. */
  close(): void;
}

/** How long the helper may take to come up. A command does not wait longer for it and then runs without. */
const READY_TIMEOUT_MS = 3_000;
/** Longer than the three seconds the helper tries to end everything. */
const ANSWER_TIMEOUT_MS = 5_000;
/** How long Drey's quit waits for the holders to end everything, and for the PowerShell that asks them. */
const END_NOW_SECONDS = 4;
const END_NOW_TIMEOUT_MS = 6_000;

/** A job held by a PowerShell of its own, which ends when it is closed or Drey is gone. */
class HeldJob implements RunJob {
  private readonly waiting: ((line: string | null) => void)[] = [];
  private gone = false;
  private late = false;

  constructor(
    readonly name: string,
    private readonly holder: ChildProcessWithoutNullStreams,
    private readonly answerTimeoutMs = ANSWER_TIMEOUT_MS,
  ) {
    createInterface({ input: holder.stdout }).on('line', (line) => this.waiting.shift()?.(line));
    holder.stderr.resume();
    holder.stdin.on('error', () => this.lost());
    holder.on('error', () => this.lost());
    holder.on('exit', () => this.lost());
  }

  /** Null when it did not come up in time. */
  async ready(timeoutMs: number): Promise<boolean | null> {
    const answer = await this.answer(timeoutMs);
    return answer === null && this.late ? null : answer === 'ready';
  }

  async assign(pid: number, parentPid: number, answered: number): Promise<boolean> {
    return (await this.ask(`assign ${pid} ${parentPid} ${answered}`)) === 'yes';
  }

  async programs(): Promise<readonly string[] | null> {
    const answer = await this.ask('names');
    return answer === null ? null : programsOf(answer);
  }

  async end(): Promise<boolean | null> {
    const answer = await this.ask('end');
    return answer === null ? null : answer === 'yes';
  }

  close(): void {
    this.gone = true;
    this.holder.stdin.end();
  }

  private ask(line: string): Promise<string | null> {
    if (this.gone) {
      return Promise.resolve(null);
    }
    const answer = this.answer(this.answerTimeoutMs);
    this.holder.stdin.write(`${line}\n`);
    return answer;
  }

  /** The next line, in the order asked. Without one in time the holder is given up: a later line would answer the wrong question. */
  private answer(timeoutMs: number): Promise<string | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.late = true;
        this.lost();
        this.holder.kill();
      }, timeoutMs);
      this.waiting.push((line) => {
        clearTimeout(timer);
        resolve(line);
      });
    });
  }

  private lost(): void {
    this.gone = true;
    for (const waiting of this.waiting.splice(0)) {
      waiting(null);
    }
  }
}

export interface RunJobsDeps {
  readonly log: (message: string) => void;
  readonly platform?: NodeJS.Platform;
  readonly start?: (file: string, args: readonly string[], options: { readonly windowsHide: true; readonly env: NodeJS.ProcessEnv }) => ChildProcessWithoutNullStreams;
  readonly readyTimeoutMs?: number;
  readonly answerTimeoutMs?: number;
}

/** Opens the jobs. Without one a command runs all the same; only what it leaves behind is not seen. */
export class RunJobs {
  /** A computer on which the helper is too slow once makes no further command wait for it. */
  private tooSlow = false;

  constructor(private readonly deps: RunJobsDeps) {}

  /** A new job for the session's command, or null where there is none (not Windows, or PowerShell may not do it). */
  async open(sessionId: string): Promise<RunJob | null> {
    if ((this.deps.platform ?? process.platform) !== 'win32' || this.tooSlow) {
      return null;
    }
    const name = jobNameOf(sessionId);
    let job: HeldJob;
    try {
      job = new HeldJob(name, (this.deps.start ?? spawn)('powershell.exe', holdJobArgs(name), { windowsHide: true, env: helperEnvironment(process.env) }), this.deps.answerTimeoutMs);
    } catch (error) {
      return this.none(error instanceof Error ? error.message : String(error));
    }
    const ready = await job.ready(this.deps.readyTimeoutMs ?? READY_TIMEOUT_MS);
    if (ready === true) {
      return job;
    }
    job.close();
    this.tooSlow = ready === null;
    return this.none(ready === null ? 'the helper took too long, so no command of this session gets one' : 'the helper could not do it');
  }

  private none(why: string): null {
    this.deps.log(`terminal: could not follow what a command starts (${why}); a program it leaves running is not shown`);
    return null;
  }
}

/** What became of a job at quit: `unreachable` when its holder was gone and nothing was tried. */
export type JobEnd = 'ended' | 'left' | 'unreachable';

/** Ends everything in these jobs and returns when it is gone: for Drey's quit, where nothing async runs any more. */
export function endJobsNow(names: readonly string[]): ReadonlyMap<string, JobEnd> {
  if (names.length === 0) {
    return new Map();
  }
  const { stdout } = spawnSync('powershell.exe', endJobsArgs(names, END_NOW_SECONDS), {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
    encoding: 'utf8',
    timeout: END_NOW_TIMEOUT_MS,
    env: helperEnvironment(process.env),
  });
  const said = new Set((stdout ?? '').split(/\r?\n/));
  return new Map(names.map((name, at) => [name, said.has(`ended ${at}`) ? 'ended' : said.has(`asked ${at}`) ? 'left' : 'unreachable']));
}
