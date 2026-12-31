/**
 * The place where a build pipeline is spoken to. Everything else of the pipeline knows only this, so a second host is one
 * more class. Reading only: nothing here starts, cancels or repeats a run.
 */

/** `open`: waiting or at work. `other`: over, and neither passed nor failed, as a cancelled or a skipped one. */
export type RunState = 'open' | 'passed' | 'failed' | 'other';

export interface PipelineRun {
  readonly id: number;
  /** As the host's own page names it: `Build #412`. */
  readonly name: string;
  /** Which pipeline of the repository it belongs to. */
  readonly workflow: string;
  readonly branch: string;
  /** What started it, mostly the first line of the commit. */
  readonly title: string;
  readonly state: RunState;
  /** The host's own word: `in_progress`, `failure`. */
  readonly word: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly commit: string;
  /** Grows when the same run is started again. */
  readonly attempt: number;
  readonly url: string;
}

/** Its times are whole seconds; '' where the host gives none. */
export interface FailedStep {
  readonly name: string;
  readonly startedAt: string;
  readonly endedAt: string;
}

export interface PipelineJob {
  readonly id: number;
  readonly name: string;
  readonly state: RunState;
  readonly word: string;
  readonly failedSteps: readonly FailedStep[];
}

export interface PipelineRunDetail extends PipelineRun {
  readonly jobs: readonly PipelineJob[];
}

export interface PipelineRelease {
  readonly tag: string;
  readonly name: string;
  readonly publishedAt: string | null;
  readonly draft: boolean;
  readonly preRelease: boolean;
  readonly latest: boolean;
}

/** One step's part of a log, its lines without time and colours. */
export interface StepLog {
  readonly step: string;
  readonly lines: readonly string[];
}

/** `folder`: the root of the repository on this computer; the host finds its own address of it there. */
export interface PipelineHost {
  /** What the owner reads as the source of its words. */
  readonly name: string;
  /** The newest first. */
  runs(folder: string, only: { readonly branch?: string }, signal: AbortSignal): Promise<readonly PipelineRun[]>;
  run(folder: string, id: number, signal: AbortSignal): Promise<PipelineRunDetail>;
  /** The log of the failed steps of one job. */
  failedLog(folder: string, job: PipelineJob, signal: AbortSignal): Promise<readonly StepLog[]>;
  releases(folder: string, signal: AbortSignal): Promise<readonly PipelineRelease[]>;
}

/**
 * Why the host gave nothing. `setup`: it stays so until the owner does something, and the message says what. `gone`: what was
 * asked for is not there. `failed`: this one time.
 */
export class PipelineError extends Error {
  constructor(
    readonly kind: 'setup' | 'gone' | 'failed',
    message: string,
  ) {
    super(message);
    this.name = 'PipelineError';
  }
}
