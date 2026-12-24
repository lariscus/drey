/**
 * `SpellEngine` over a `worker_threads` worker: the parse and the checks
 * run on another thread (D-164). If the worker cannot start or dies (a
 * packaged layout that hides the file, say), the engine falls back to an
 * in-process one for good -- a checker that blocks the main thread for
 * half a second beats one that never answers, and the spell service
 * promises "never throws".
 */
import { Worker } from 'node:worker_threads';
import type { DictionarySpec, DictionaryState, SpellEngine } from './spell-engine';
import { InProcessSpellEngine } from './spell-engine';
import type { SpellCall, SpellResponse } from './spell-worker-protocol';

interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly reject: (err: Error) => void;
}

export class WorkerSpellEngine implements SpellEngine {
  private worker: Worker | null = null;
  private fallback: InProcessSpellEngine | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly inflight = new Set<Promise<unknown>>();

  /** `workerFile`: the compiled `spell-worker.js`. */
  constructor(private readonly workerFile: string) {}

  state(spec: DictionarySpec, keep: boolean): Promise<DictionaryState> {
    return this.call({ op: 'state', spec, keep }) as Promise<DictionaryState>;
  }

  check(spec: DictionarySpec, words: readonly string[]): Promise<string[] | null> {
    return this.call({ op: 'check', spec, words }) as Promise<string[] | null>;
  }

  suggest(spec: DictionarySpec, word: string): Promise<string[]> {
    return this.call({ op: 'suggest', spec, word }) as Promise<string[]>;
  }

  async drop(): Promise<void> {
    await this.call({ op: 'drop' });
  }

  async idle(): Promise<void> {
    while (this.inflight.size > 0) {
      await Promise.allSettled([...this.inflight]);
    }
  }

  dispose(): void {
    void this.worker?.terminate();
    this.worker = null;
    this.fallback?.dispose();
  }

  /** True once the worker failed and the engine runs in-process. */
  get degraded(): boolean {
    return this.fallback !== null;
  }

  private call(call: SpellCall): Promise<unknown> {
    const promise = this.dispatch(call);
    this.inflight.add(promise);
    const done = (): void => {
      this.inflight.delete(promise);
    };
    promise.then(done, done);
    return promise;
  }

  private async dispatch(call: SpellCall): Promise<unknown> {
    if (!this.fallback) {
      try {
        return await this.viaWorker(call);
      } catch {
        this.degrade();
      }
    }
    return this.viaFallback(call);
  }

  private viaFallback(call: SpellCall): Promise<unknown> {
    const engine = this.fallback ?? (this.fallback = new InProcessSpellEngine());
    switch (call.op) {
      case 'state':
        return engine.state(call.spec, call.keep);
      case 'check':
        return engine.check(call.spec, call.words);
      case 'suggest':
        return engine.suggest(call.spec, call.word);
      case 'drop':
        return engine.drop();
    }
  }

  private viaWorker(call: SpellCall): Promise<unknown> {
    const worker = this.ensureWorker();
    return new Promise<unknown>((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ id, ...call });
    });
  }

  private ensureWorker(): Worker {
    if (this.worker) {
      return this.worker;
    }
    const worker = new Worker(this.workerFile);
    worker.on('message', (response: SpellResponse) => {
      const entry = this.pending.get(response.id);
      this.pending.delete(response.id);
      if (!entry) {
        return;
      }
      if (response.ok) {
        entry.resolve(response.result);
      } else {
        entry.reject(new Error(response.error));
      }
    });
    const failed = (err: Error): void => {
      this.worker = null;
      const waiting = [...this.pending.values()];
      this.pending.clear();
      for (const entry of waiting) {
        entry.reject(err);
      }
    };
    worker.on('error', failed);
    worker.on('exit', (code) => failed(new Error(`spell worker exited (${code})`)));
    worker.unref();
    this.worker = worker;
    return worker;
  }

  private degrade(): void {
    this.worker = null;
    this.fallback ??= new InProcessSpellEngine();
  }
}
