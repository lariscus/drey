import { createHash } from 'node:crypto';
import type { PlantUmlConfig } from '../../shared/app-config';
import type { PlantUmlRender, PlantUmlStatus } from '../../shared/ipc-api';
import { firstSvg, plantUmlDocument } from '../../shared/plantuml-source';
import type { PlantUmlCache } from './plantuml-cache';

/** One running PlantUML process. */
export interface PlantUmlProcess {
  /** Ends when the process exits (or fails to start: `error`). */
  readonly done: Promise<PlantUmlExit>;
  kill(): void;
}

export interface PlantUmlExit {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  /** Set when the process could not be started (no such program, no rights). */
  readonly error?: string;
}

/** Starts `java` with `args` and writes `stdin` to it. */
export type PlantUmlSpawner = (java: string, args: readonly string[], stdin: string) => PlantUmlProcess;

export interface PlantUmlRendererDeps {
  readonly config: () => PlantUmlConfig;
  readonly locate: (config: PlantUmlConfig) => PlantUmlStatus;
  /** The jar's modification time, part of the cache key (an updated jar draws anew); `null` when unreadable. */
  readonly jarStamp: (jar: string) => number | null;
  readonly spawn: PlantUmlSpawner;
  readonly cache: PlantUmlCache;
  /** How many Java processes may run at once; the rest wait their turn. */
  readonly concurrency?: number;
}

type Settle = (render: PlantUmlRender) => void;

/** One render of one document, shared by every request for the same key. */
interface Job {
  readonly key: string;
  readonly java: string;
  readonly jar: string;
  readonly document: string;
  readonly waiters: Map<string, Settle>;
  process: PlantUmlProcess | null;
  aborted: boolean;
}

/**
 * The main process's PlantUML renderer (req-654c): the installed Java runs the
 * installed `plantuml.jar` as a child process (`-tsvg -pipe`), the SVG is
 * cached by source and jar. PlantUML's own security profile is set to
 * `SANDBOX`, so a diagram can neither `!include` a file nor fetch a URL —
 * nothing leaves the machine (ADR-0063).
 *
 * No timeout (ADR-0014): a render runs until it ends or nobody waits for it
 * any more. Requests for the same source share one process; a cancelled
 * request answers `cancelled` at once, and the process is killed when its
 * last waiter cancels. At most `concurrency` processes run; the rest queue.
 */
export class PlantUmlRenderer {
  private readonly jobs = new Map<string, Job>();
  private readonly requests = new Map<string, Job>();
  /** Requests between their start and their job (the cache lookup); a cancel then lands here. */
  private readonly starting = new Set<string>();
  private readonly cancelledEarly = new Set<string>();
  private readonly queue: Job[] = [];
  private running = 0;
  private readonly concurrency: number;

  constructor(private readonly deps: PlantUmlRendererDeps) {
    this.concurrency = Math.max(1, deps.concurrency ?? 2);
  }

  status(): PlantUmlStatus {
    return this.deps.locate(this.deps.config());
  }

  async render(requestId: string, source: string): Promise<PlantUmlRender> {
    const found = this.status();
    if (found.java === null) {
      return { kind: 'unavailable', missing: 'java' };
    }
    if (found.jar === null) {
      return { kind: 'unavailable', missing: 'jar' };
    }
    const document = plantUmlDocument(source);
    const key = cacheKey(found.jar, this.deps.jarStamp(found.jar), document);
    this.starting.add(requestId);
    const cached = await this.deps.cache.get(key).finally(() => this.starting.delete(requestId));
    if (this.cancelledEarly.delete(requestId)) {
      return { kind: 'cancelled' };
    }
    if (cached !== null) {
      return { kind: 'svg', svg: cached };
    }
    return new Promise<PlantUmlRender>((resolve) => {
      let job = this.jobs.get(key);
      if (job === undefined) {
        job = { key, java: found.java!, jar: found.jar!, document, waiters: new Map(), process: null, aborted: false };
        this.jobs.set(key, job);
        this.queue.push(job);
      }
      job.waiters.set(requestId, resolve);
      this.requests.set(requestId, job);
      this.pump();
    });
  }

  cancel(requestId: string): void {
    const job = this.requests.get(requestId);
    if (job === undefined) {
      if (this.starting.has(requestId)) {
        this.cancelledEarly.add(requestId);
      }
      return;
    }
    this.requests.delete(requestId);
    const settle = job.waiters.get(requestId);
    job.waiters.delete(requestId);
    settle?.({ kind: 'cancelled' });
    if (job.waiters.size === 0) {
      this.abort(job);
    }
  }

  /** Stops every render (the app quits). */
  dispose(): void {
    for (const requestId of [...this.requests.keys()]) {
      this.cancel(requestId);
    }
  }

  private abort(job: Job): void {
    job.aborted = true;
    this.jobs.delete(job.key);
    const queued = this.queue.indexOf(job);
    if (queued >= 0) {
      this.queue.splice(queued, 1);
    }
    job.process?.kill();
  }

  private pump(): void {
    while (this.running < this.concurrency && this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.running++;
      void this.run(job).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }

  private async run(job: Job): Promise<void> {
    const process = this.deps.spawn(job.java, plantUmlArgs(job.jar), job.document);
    job.process = process;
    const exit = await process.done;
    if (job.aborted) {
      return;
    }
    this.jobs.delete(job.key);
    const render = renderOf(exit);
    if (render.kind === 'svg') {
      await this.deps.cache.set(job.key, render.svg);
    }
    for (const [requestId, settle] of job.waiters) {
      this.requests.delete(requestId);
      settle(render);
    }
    job.waiters.clear();
  }
}

/** The Java arguments of one render: headless, sandboxed, SVG through stdin/stdout, UTF-8. */
export function plantUmlArgs(jar: string): string[] {
  return [
    '-Djava.awt.headless=true',
    '-DPLANTUML_SECURITY_PROFILE=SANDBOX',
    '-jar',
    jar,
    '-tsvg',
    '-pipe',
    '-charset',
    'UTF-8',
  ];
}

/**
 * The answer of a finished process. PlantUML draws a syntax error as a
 * diagram of its own (with the bad line marked) and exits non-zero — that
 * SVG is the most useful answer, so any SVG wins over the exit code. No SVG
 * at all is a failure: the message is the start error or stderr's last line.
 */
export function renderOf(exit: PlantUmlExit): PlantUmlRender {
  const svg = exit.error === undefined ? firstSvg(exit.stdout) : null;
  if (svg !== null) {
    return { kind: 'svg', svg };
  }
  const lines = (exit.error ?? exit.stderr).split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');
  const message = lines.length > 0 ? lines[lines.length - 1] : `exit code ${exit.code ?? 'none'}`;
  return { kind: 'error', message };
}

function cacheKey(jar: string, stamp: number | null, document: string): string {
  return createHash('sha256').update(`${jar}\0${stamp ?? ''}\0${document}`).digest('hex');
}
