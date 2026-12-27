import type { CommandRunEvents, CommandRunHandle, CommandRunner, CommandRunRequest } from '../../../shared/plugin-api';
import type { AdoptResult } from '../shared/protocol';
import { TerminalProtocolError } from '../shared/protocol';
import type { JobEnd, RunJob } from './run-job/run-job';
import type { RunLeftovers } from './run-job/run-leftovers';
import type { RunShell } from './run-shell';
import type { SessionRegistry } from './session-registry';
import type { TerminalHost } from './terminal-service';

/** What a run keeps of its output for the panel that takes it over: the newest part, this many characters. */
export const RUN_REPLAY_LIMIT = 256 * 1024;

/** The grid a run starts with before a panel sizes it. */
const RUN_COLS = 160;
const RUN_ROWS = 40;

export interface CommandRunsDeps {
  readonly host: TerminalHost;
  readonly registry: SessionRegistry;
  readonly shell: (command: string) => Promise<RunShell>;
  readonly environment: () => Readonly<Record<string, string>>;
  readonly newSessionId: () => string;
  /** Ends the process and its children (`killProcessTree`). */
  readonly killTree: (pid: number) => Promise<void>;
  /** The same, returning when it is done (`killProcessTreeNow`): for Drey's quit. */
  readonly killTreeNow: (pid: number) => void;
  /** A job for the session's command and all it starts; null where there is none, and the process tree is what is known. */
  readonly openJob: (sessionId: string) => Promise<RunJob | null>;
  /** Ends these jobs, returning when it is done, with what became of each. */
  readonly endJobsNow: (names: readonly string[]) => ReadonlyMap<string, JobEnd>;
  readonly leftovers: Pick<RunLeftovers, 'take' | 'end' | 'release'>;
  readonly log: (message: string) => void;
  readonly isDirectory: (path: string) => Promise<boolean>;
  /** Has the window's end told from now on; false when there is no such window any more. */
  readonly watchWindow: (windowId: number) => boolean;
  readonly conptyBuild?: () => number | undefined;
}

interface RunRecord {
  readonly windowId: number;
  readonly events: CommandRunEvents;
  readonly title: string;
  pid: number;
  moved: boolean;
  /** Ended while its shell was still starting: its tree ends once there is one. */
  ended: boolean;
  /** Stopped on somebody's word: what it started ends with it. The one end, however often Stop is asked for. */
  stopping: Promise<void> | null;
  /** Stop could not end everything: what is left is shown like any leftover. */
  unended: boolean;
  /** Holds the shell and all it starts; null where the shell could not be put into one. */
  job: RunJob | null;
  replay: string;
}

/** The profile id a run's session carries in the registry. */
export const RUN_PROFILE_ID = 'command-run';

/**
 * The terminal's command runs (SDK 1.177, req-988): a command another plugin checked, run in a PTY
 * session of this plugin's host — so the quit guard asks for it, the window that started it ends it, and the panel
 * can take the very same session (`adopt`). Until then its output goes to the caller, acknowledged here, and the
 * newest part is kept for the panel; after that it is the panel's like any terminal.
 */
export class CommandRuns implements CommandRunner {
  private readonly runs = new Map<string, RunRecord>();

  constructor(private readonly deps: CommandRunsDeps) {}

  async run(request: CommandRunRequest, events: CommandRunEvents): Promise<CommandRunHandle> {
    if (!this.deps.watchWindow(request.windowId)) {
      throw new Error('terminal.run: the window that asked is gone');
    }
    const page = this.deps.registry.pageOf(request.windowId);
    if (!(await this.deps.isDirectory(request.cwd))) {
      throw new Error(`terminal.run: ${request.cwd} is no folder`);
    }
    const shell = await this.deps.shell(request.command);
    const sessionId = this.deps.newSessionId();
    const job = await this.deps.openJob(sessionId);
    if (this.deps.registry.pageOf(request.windowId) !== page) {
      job?.close();
      throw new Error('terminal.run: the window that asked is gone');
    }
    this.deps.registry.add(sessionId, request.windowId, RUN_PROFILE_ID, request.cwd);
    // Known before the spawn answers: the first output may come in ahead of the reply.
    const record: RunRecord = { windowId: request.windowId, events, title: request.title, pid: 0, moved: false, ended: false, stopping: null, unended: false, job: null, replay: '' };
    this.runs.set(sessionId, record);
    try {
      const started = await this.deps.host.spawn({ sessionId, file: shell.file, args: shell.args, cwd: request.cwd, env: this.deps.environment(), cols: RUN_COLS, rows: RUN_ROWS });
      const answered = Date.now();
      record.pid = started.pid;
      await this.hold(sessionId, record, job, started.hostPid === undefined ? null : { pid: started.hostPid, answered });
    } catch (error) {
      job?.close();
      this.runs.delete(sessionId);
      this.deps.registry.remove(sessionId);
      throw error;
    }
    if (record.ended) {
      await this.stop(sessionId);
    }
    return { runId: sessionId, stop: () => this.stop(sessionId) };
  }

  /** Puts the shell into its job, long before PowerShell is up and starts anything. */
  private async hold(sessionId: string, record: RunRecord, job: RunJob | null, host: { readonly pid: number; readonly answered: number } | null): Promise<void> {
    if (job === null) {
      return;
    }
    if (host === null || !(await job.assign(record.pid, host.pid, host.answered))) {
      job.close();
      this.deps.log('terminal: could not follow what a command starts; a program it leaves running is not shown');
    } else if (record.stopping !== null) {
      await this.endJob(sessionId, record, job);
    } else {
      record.job = job;
      if (!this.runs.has(sessionId)) {
        this.keep(sessionId, record, job);
      }
    }
  }

  /** What an ended command left is told from now on. */
  private keep(sessionId: string, run: RunRecord, job: RunJob): void {
    this.deps.leftovers.take(sessionId, job, (programs) => run.events.left?.(programs));
  }

  /** Ends all the command started; false when nobody could be asked to. What could not be ended is kept in sight. */
  private async endJob(sessionId: string, run: RunRecord, job: RunJob): Promise<boolean> {
    const ended = await job.end();
    if (ended !== false) {
      job.close();
      return ended === true;
    }
    run.job = job;
    run.unended = true;
    if (!this.runs.has(sessionId)) {
      this.keep(sessionId, run, job);
    }
    return true;
  }

  /** Output of a session; true when it was a run's that the caller still holds (the panel gets none of it). */
  data(sessionId: string, chunk: string): boolean {
    const run = this.runs.get(sessionId);
    if (run === undefined || run.moved) {
      return false;
    }
    run.replay = (run.replay + chunk).slice(-RUN_REPLAY_LIMIT);
    this.deps.host.ack(sessionId, chunk.length);
    run.events.data(chunk);
    return true;
  }

  exit(sessionId: string, exitCode: number): void {
    const run = this.runs.get(sessionId);
    if (run !== undefined) {
      this.runs.delete(sessionId);
      run.events.exit(exitCode);
      if (run.job !== null && (run.stopping === null || run.unended)) {
        this.keep(sessionId, run, run.job);
      }
    }
  }

  /** The panel of the window that started the run takes it: what it printed so far, and the output from now on. */
  adopt(sessionId: string, ownerId: number, cols: number, rows: number): AdoptResult {
    const run = this.runs.get(sessionId);
    if (run === undefined || run.moved || !this.deps.registry.has(sessionId)) {
      throw new TerminalProtocolError('terminal.adopt: no such run');
    }
    if (run.windowId !== ownerId) {
      throw new TerminalProtocolError('terminal.adopt: the run belongs to another window');
    }
    run.moved = true;
    this.deps.host.resize(sessionId, cols, rows);
    run.events.moved();
    const conptyBuild = this.deps.conptyBuild?.();
    const cwd = this.deps.registry.folderOf(sessionId);
    return { sessionId, title: run.title, pid: run.pid, replay: run.replay, ...(cwd === undefined ? {} : { cwd }), ...(conptyBuild !== undefined ? { conptyBuild } : {}) };
  }

  /** Whether the session is a run the panel has not taken: its output is kept here. */
  isHeld(sessionId: string): boolean {
    return this.runs.get(sessionId)?.moved === false;
  }

  /** Whether the session is a command run still going (the questions before an end count it, whatever runs in it). */
  isLive(sessionId: string): boolean {
    return this.runs.has(sessionId);
  }

  /**
   * Drey quits: every run ends with all it started, waited for; then the PTYs. What ended ones left ends only
   * `withLeftovers`, on the owner's answer; otherwise it stays as it is.
   */
  stopAllNow(withLeftovers: boolean): void {
    const runs = [...this.runs];
    const left = this.deps.leftovers.release();
    const ends = this.deps.endJobsNow([...runs.flatMap(([, run]) => run.job?.name ?? []), ...(withLeftovers ? left : [])]);
    for (const [sessionId, run] of runs) {
      // A job that was tried may have ended the shell, and its number may be somebody else's by now.
      if (run.job === null || ends.get(run.job.name) === 'unreachable') {
        this.deps.killTreeNow(run.pid);
      }
      this.deps.host.kill(sessionId);
    }
  }

  /** Stop: everything the command started first, then the PTY. After the command's own end, what it left running. */
  async stop(sessionId: string): Promise<void> {
    const run = this.runs.get(sessionId);
    if (run === undefined) {
      await this.deps.leftovers.end(sessionId);
      return;
    }
    if (run.pid === 0) {
      run.ended = true;
      return;
    }
    run.stopping ??= this.endRun(sessionId, run);
    await run.stopping;
  }

  private async endRun(sessionId: string, run: RunRecord): Promise<void> {
    try {
      const asked = run.job !== null && (await this.endJob(sessionId, run, run.job));
      // Only while the shell is known to run is its number its own.
      if (!asked && this.runs.get(sessionId) === run) {
        await this.deps.killTree(run.pid);
      }
    } finally {
      this.deps.host.kill(sessionId);
    }
  }
}

/** Drey quits: the runs' trees end, waited for, before the PTY host goes with every shell. */
export function endBeforeQuit(runs: CommandRuns, withLeftovers: boolean, dispose: () => void): void {
  try {
    runs.stopAllNow(withLeftovers);
  } finally {
    dispose();
  }
}
