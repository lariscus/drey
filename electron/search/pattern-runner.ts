import { Worker } from 'node:worker_threads';
import type { LineMatcher } from '../../shared/note-search';
import type { SearchableSection } from '../../shared/section-search';
import type { PatternAnswer, PatternCall, PatternFile, PatternResponse } from './pattern-worker-protocol';
import type { ScopedFile } from './section-pages';

/** How long one call may take, how long one that a newer call replaces may still take, and when an idle thread ends. */
export interface PatternLimits {
  readonly call: number;
  readonly replaced: number;
  readonly idle: number;
}

const LIMITS: PatternLimits = { call: 5000, replaced: 200, idle: 60_000 };

interface Job {
  readonly call: PatternCall;
  /** Of two calls in the same lane only the newer one counts. */
  readonly lane?: string;
  resolve(result: unknown): void;
  reject(error: Error): void;
}

/**
 * Runs regular expressions beside the main process, one call after the other. A pattern can take hours on a short line
 * (`(a+)+$`) and cannot be interrupted, so it runs on a thread that can be ended: after its time, or soon after a newer
 * call took its place. The thread keeps the sections it was given, so that a search sends only the notes that changed.
 */
export class PatternRunner {
  private worker: Worker | null = null;
  private running: Job | null = null;
  private readonly waiting: Job[] = [];
  private timer: NodeJS.Timeout | undefined;
  private readonly keys = new WeakMap<readonly SearchableSection[], number>();
  private nextKey = 1;
  /** The notes the thread of now holds. */
  private sent = new Set<number>();

  /** `workerFile`: the compiled `pattern-worker.js`. `tooSlow` is what the owner reads when a call ran out of time. */
  constructor(
    private readonly workerFile: string,
    private readonly tooSlow: () => string,
    private readonly limits: PatternLimits = LIMITS,
  ) {}

  run<C extends PatternCall>(call: C, lane?: string): Promise<PatternAnswer<C>> {
    return new Promise((resolve, reject) => {
      if (lane !== undefined) {
        this.replaceLane(lane);
      }
      this.waiting.push({ call, ...(lane !== undefined ? { lane } : {}), resolve: resolve as (result: unknown) => void, reject });
      this.next();
    });
  }

  /** The lines of a text a model's expression matches. */
  readonly matchLines: LineMatcher = (text, { source, flags }) => this.run({ op: 'lines', source, flags, text });

  /** The notes of a search as the thread wants them. */
  files(files: readonly ScopedFile[]): PatternFile[] {
    return files.map(({ vaultId, path, records }) => {
      const key = this.keys.get(records) ?? this.nextKey++;
      this.keys.set(records, key);
      return { key, vaultId, path, records };
    });
  }

  dispose(): void {
    // The queue goes first: what still waits would get a new thread when the running call ends.
    for (const job of this.waiting.splice(0)) {
      job.reject(new Error('The search ended.'));
    }
    this.end(new Error('The search ended.'));
  }

  private replaceLane(lane: string): void {
    const replaced = new Error('A newer search took its place.');
    for (const old of this.waiting.filter((job) => job.lane === lane)) {
      this.waiting.splice(this.waiting.indexOf(old), 1);
      old.reject(replaced);
    }
    if (this.running?.lane === lane) {
      this.within(this.limits.replaced, () => replaced);
    }
  }

  private next(): void {
    if (this.running !== null) {
      return;
    }
    const job = this.waiting.shift();
    if (job === undefined) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.stopThread(), this.limits.idle);
      this.timer.unref();
      return;
    }
    this.running = job;
    this.within(this.limits.call, () => new Error(this.tooSlow()));
    this.thread().postMessage(this.lean(job.call));
  }

  /** Gives the running call this much time, then ends the thread it runs on. */
  private within(time: number, error: () => Error): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.end(error()), time);
  }

  /** Sections the thread already has stay here; the folded text is for plain words only. */
  private lean(call: PatternCall): PatternCall {
    if (call.op !== 'page') {
      return call;
    }
    const files = call.files.map(({ records, ...file }): PatternFile => {
      if (records === undefined || this.sent.has(file.key)) {
        return file;
      }
      this.sent.add(file.key);
      return { ...file, records: records.map(({ foldedHay: _foldedHay, ...record }) => record) };
    });
    return { ...call, files };
  }

  private thread(): Worker {
    if (this.worker !== null) {
      return this.worker;
    }
    const worker = new Worker(this.workerFile);
    this.worker = worker;
    this.sent = new Set();
    worker.on('message', (response: PatternResponse) => this.settle(worker, response));
    worker.on('error', (error: Error) => {
      if (this.worker === worker) {
        this.end(error);
      }
    });
    worker.unref();
    return worker;
  }

  private settle(worker: Worker, response: PatternResponse): void {
    const job = this.running;
    if (this.worker !== worker || job === null) {
      return;
    }
    clearTimeout(this.timer);
    this.running = null;
    if (response.ok) {
      job.resolve(response.result);
    } else {
      job.reject(new Error(response.error));
    }
    this.next();
  }

  private end(error: Error): void {
    clearTimeout(this.timer);
    this.stopThread();
    const job = this.running;
    this.running = null;
    job?.reject(error);
    if (this.waiting.length > 0) {
      this.next();
    }
  }

  private stopThread(): void {
    void this.worker?.terminate();
    this.worker = null;
  }
}
