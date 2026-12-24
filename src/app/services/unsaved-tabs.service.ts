import { Injectable, inject, signal } from '@angular/core';
import { LogService } from './log.service';
import { WriteWaits, type Waited, type WaitQuestion } from './write-waits.service';

/** How long a write may take before the window treats it as not done: the owner then decides. */
const FLUSH_LIMIT_MS = 5000;

/** How much is still not written: gone with this window (`lost`), or kept for the next start (`kept`). */
export interface LeftChanges {
  readonly lost: number;
  readonly kept: number;
}

/** What is written beside a tab's own text (a note's comments), by the tab's key; it may wait longer than the tab is open. */
export interface WaitingChanges {
  readonly any: boolean;
  waits(key: string): boolean;
  /** Writes what waits for the tab; true when nothing waits any more. */
  flush(key: string): Promise<boolean>;
  flushAll(): Promise<LeftChanges>;
  /** The owner gave up what waits for the tab. */
  drop(key: string): void;
  /** The file or folder of this key was deleted. */
  forget(key: string): void;
  /** A file or folder moved: its key, and every key under it, changes. */
  retarget(fromKey: string, toKey: string): void;
}

/**
 * The tabs that save by themselves and are no text documents (a diagram): before the window closes or starts over,
 * each kind writes what still waits and says how many tabs could not. With them what is written beside a tab's text
 * ({@link WaitingChanges}), which is also asked about before its tab closes, and a change across notes that is being
 * written ({@link hold}, {@link settled}).
 */
@Injectable({ providedIn: 'root' })
export class UnsavedTabsService {
  private readonly log = inject(LogService);
  private readonly writeWaits = inject(WriteWaits);
  private readonly flushes = new Set<() => Promise<number>>();

  private readonly held = new Set<Promise<unknown>>();
  private readonly beside = new Set<WaitingChanges>();
  private readonly keptCount = signal(0);
  /** How many of the last {@link flush}'s count are kept for the next start. */
  readonly kept = this.keptCount.asReadonly();

  register(flush: () => Promise<number>): () => void {
    this.flushes.add(flush);
    return () => void this.flushes.delete(flush);
  }

  /** Nothing closes before `work`, the change called `what`, has ended: stopped in between it would leave half of it undone. */
  hold(work: Promise<unknown>, what: string): void {
    this.held.add(work);
    void this.writeWaits.during(what, work).catch(() => undefined);
    const done = (): void => void this.held.delete(work);
    work.then(done, done);
  }

  /** Waits for what is held, however long it takes, unless the owner answers `question` otherwise. */
  settled(question: WaitQuestion): Promise<Waited> {
    return this.held.size === 0 ? Promise.resolve('done') : this.writeWaits.orAsk(Promise.allSettled([...this.held]), question);
  }

  accompany(changes: WaitingChanges): () => void {
    this.beside.add(changes);
    return () => void this.beside.delete(changes);
  }

  /** Whether anything waits beside the text of this tab. */
  waits(key: string): boolean {
    return [...this.beside].some((changes) => changes.waits(key));
  }

  /** Writes what waits beside the text of this tab; false when it could not, or not in time. */
  async flushTab(key: string): Promise<boolean> {
    const left = await Promise.all([...this.beside].map((changes) => this.within(async () => ((await changes.flush(key)) ? 0 : 1), 1)));
    return left.every((count) => count === 0);
  }

  drop(key: string): void {
    this.beside.forEach((changes) => changes.drop(key));
  }

  forget(key: string): void {
    this.beside.forEach((changes) => changes.forget(key));
  }

  retarget(fromKey: string, toKey: string): void {
    this.beside.forEach((changes) => changes.retarget(fromKey, toKey));
  }

  /** Whether any kind has something to ask at all. */
  get any(): boolean {
    return this.held.size > 0 || this.flushes.size > 0 || [...this.beside].some((changes) => changes.any);
  }

  /** Writes what waits; how many tabs still hold unsaved changes afterwards. */
  async flush(): Promise<number> {
    const [tabs, beside] = await Promise.all([
      Promise.all([...this.flushes].map((flush) => this.within(flush, 1))),
      Promise.all([...this.beside].map((changes) => this.within(() => changes.flushAll(), { lost: 1, kept: 0 }))),
    ]);
    const kept = beside.reduce((sum, left) => sum + left.kept, 0);
    this.keptCount.set(kept);
    return tabs.reduce((sum, count) => sum + count, 0) + beside.reduce((sum, left) => sum + left.lost, kept);
  }

  /** What `flush` answers, or `undone` when it fails or takes too long. */
  private async within<T>(flush: () => Promise<T>, undone: T): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<T>((resolve) => (timer = setTimeout(() => resolve(undone), FLUSH_LIMIT_MS)));
    try {
      return await Promise.race([flush(), late]);
    } catch (error) {
      this.log.record('error', `writing the open tabs failed: ${String(error)}`);
      return undone;
    } finally {
      clearTimeout(timer);
    }
  }
}
