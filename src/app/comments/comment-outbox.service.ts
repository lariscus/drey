import { Injectable, inject, signal, type OnDestroy } from '@angular/core';
import type { AppliedOps } from '../../../shared/review';
import type { SidecarOp } from '../../../shared/review';
import { I18nService } from '../i18n';
import { LogService } from '../services/log.service';
import { docKey, pathOfKey, vaultIdOfKey } from '../services/open-doc';
import { OpenDocsStore } from '../services/open-docs.store';
import { UnsavedTabsService, type LeftChanges, type WaitingChanges } from '../services/unsaved-tabs.service';
import { ToastService } from '../states';
import { OutboxStore, type KeptOps } from './outbox-store';

/** What waits for one note. The object stays the same while a write is under way, so a move takes that write along. */
interface Entry {
  key: string;
  ops: readonly SidecarOp[];
  /** How many writes failed in a row. */
  tries: number;
}

const FIRST_RETRY_MS = 2000;
const LAST_RETRY_MS = 5 * 60_000;
/** A closed note that is gone is given up after so many tries: a move may still be on its way before. */
const GONE_TRIES = 3;
/** Below the limit of {@link UnsavedTabsService}, so what is kept is answered in time. */
const FLUSH_MS = 4000;

const isGone = (error: unknown): boolean => String(error).includes('CommentedFileGoneError');

/**
 * The changes of comments on their way into the comments files, by note (ADR-0113). They leave a note's model at
 * once and stay here until its file has them, whatever becomes of the tab: a write that fails is tried again with a
 * growing delay, when the window gets the focus and when the note is saved; a move takes them along; before a tab
 * closes, the workspace changes or Drey exits they are written once more, and what then still waits is asked about.
 * After a failure they lie beside the session's unsaved texts too, for the next start.
 */
@Injectable({ providedIn: 'root' })
export class CommentOutbox implements WaitingChanges, OnDestroy {
  private readonly log = inject(LogService);
  private readonly docs = inject(OpenDocsStore);
  private readonly toasts = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly entries = new Map<string, Entry>();
  /** The reads and writes of a note's comments file, one after the other: what a read answers is never older than the last write. */
  private readonly turns = new Map<string, Promise<unknown>>();
  private readonly listeners = new Set<(key: string, applied: AppliedOps) => void>();
  private readonly store = new OutboxStore();
  private readonly failedKeys = signal<ReadonlySet<string>>(new Set());
  private retry: ReturnType<typeof setTimeout> | undefined;
  private readonly onFocus = (): void => this.retryNow();
  private readonly leave = inject(UnsavedTabsService).accompany(this);

  /** The notes whose last write failed, by tab key. */
  readonly failed = this.failedKeys.asReadonly();
  /** Settled once what the last run left is here. */
  readonly ready: Promise<void> = this.restore();

  constructor() {
    window.addEventListener('focus', this.onFocus);
  }

  ngOnDestroy(): void {
    clearTimeout(this.retry);
    window.removeEventListener('focus', this.onFocus);
    this.leave();
  }

  get any(): boolean {
    return this.entries.size > 0;
  }

  /** What of the note `key` its comments file does not have yet, in order. */
  pending(key: string): readonly SidecarOp[] {
    return this.entries.get(key)?.ops ?? [];
  }

  /** `task` once every read and write of the note's comments file before it is done. */
  inTurn<T>(key: string, task: () => Promise<T>): Promise<T> {
    const run = (this.turns.get(key) ?? Promise.resolve()).then(task);
    const settled: Promise<unknown> = run.catch(() => undefined).then(() => {
      for (const [at, turn] of this.turns) {
        if (turn === settled) {
          this.turns.delete(at);
        }
      }
    });
    this.turns.set(key, settled);
    return run;
  }

  /** Hears of each write that went in, inside its turn: the file as it reads now, and what no longer fitted. */
  onWritten(listener: (key: string, applied: AppliedOps) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  add(key: string, ops: readonly SidecarOp[]): void {
    const entry = this.entries.get(key);
    if (entry === undefined) {
      this.entries.set(key, { key, ops, tries: 0 });
      return;
    }
    entry.ops = [...entry.ops, ...ops];
    if (entry.tries > 0) {
      void this.keep();
    }
  }

  waits(key: string): boolean {
    return this.entries.has(key);
  }

  /** Writes what waits for the note; true when nothing waits any more. */
  flush(key: string): Promise<boolean> {
    const entry = this.entries.get(key);
    return entry === undefined ? Promise.resolve(true) : this.inTurn(key, () => this.send(entry));
  }

  drop(key: string): void {
    if (this.entries.delete(key)) {
      this.settle();
    }
  }

  forget(key: string): void {
    for (const at of [...this.entries.keys()].filter((one) => one === key || one.startsWith(`${key}/`))) {
      this.drop(at);
    }
  }

  retarget(fromKey: string, toKey: string): void {
    const moved = [...this.entries.values()].filter(({ key }) => key === fromKey || key.startsWith(`${fromKey}/`));
    for (const entry of moved) {
      const from = entry.key;
      const to = toKey + from.slice(fromKey.length);
      const turn = this.turns.get(from);
      if (turn !== undefined && !this.turns.has(to)) {
        this.turns.set(to, turn);
      }
      this.entries.delete(from);
      const there = this.entries.get(to);
      if (there === undefined) {
        entry.key = to;
        this.entries.set(to, entry);
      } else {
        there.ops = [...there.ops, ...entry.ops];
        there.tries = Math.max(there.tries, entry.tries);
      }
    }
    if (moved.length > 0) {
      this.settle();
    }
  }

  async flushAll(): Promise<LeftChanges> {
    await this.ready;
    let limit: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<void>((resolve) => (limit = setTimeout(resolve, FLUSH_MS)));
    await Promise.race([Promise.all([...this.entries.keys()].map((key) => this.flush(key))), late]);
    clearTimeout(limit);
    const kept = await this.keep();
    const open = [...this.entries.keys()].filter((key) => this.docs.has(key)).length;
    return kept ? { lost: 0, kept: open } : { lost: this.entries.size, kept: 0 };
  }

  private retryNow(): void {
    for (const key of this.failed()) {
      void this.flush(key);
    }
  }

  /** One write of `entry`, in its turn. */
  private async send(entry: Entry): Promise<boolean> {
    await this.ready;
    const { key, ops } = entry;
    if (this.entries.get(key) !== entry || ops.length === 0) {
      return true;
    }
    try {
      const applied = await window.dreyApi.changeReviewSidecar(vaultIdOfKey(key) ?? '', pathOfKey(key), ops);
      if (this.entries.get(entry.key) === entry) {
        // What was added meanwhile stands behind what was sent.
        entry.ops = entry.ops.slice(ops.length);
        entry.tries = 0;
        if (entry.ops.length === 0) {
          this.entries.delete(entry.key);
        }
      }
      this.settle();
      this.listeners.forEach((listener) => listener(entry.key, applied));
    } catch (error) {
      this.log.record('error', `comments: writing the sidecar of ${pathOfKey(key)} failed: ${String(error)}`);
      this.missed(entry, error);
    }
    return !this.entries.has(entry.key);
  }

  private missed(entry: Entry, error: unknown): void {
    entry.tries += 1;
    if (isGone(error) && entry.tries >= GONE_TRIES && !this.docs.has(entry.key) && this.entries.get(entry.key) === entry) {
      this.entries.delete(entry.key);
      this.toasts.show({ text: this.i18n.t('comments.unwritten.gone', { path: pathOfKey(entry.key) }), kind: 'error' });
    }
    this.settle();
  }

  /** After every change of what waits: who is told, when it is tried again, and the copy for the next start. */
  private settle(): void {
    const failed = [...this.entries.values()].filter(({ tries }) => tries > 0);
    const keys = failed.map(({ key }) => key);
    if (keys.length !== this.failed().size || keys.some((key) => !this.failed().has(key))) {
      this.failedKeys.set(new Set(keys));
    }
    clearTimeout(this.retry);
    if (failed.length > 0) {
      const tries = Math.min(...failed.map((entry) => entry.tries));
      this.retry = setTimeout(() => this.retryNow(), Math.min(FIRST_RETRY_MS * 2 ** (tries - 1), LAST_RETRY_MS));
    }
    if (this.entries.size === 0 || failed.length > 0) {
      void this.keep();
    }
  }

  /** The copy for the next start; false when it could not be made. */
  private async keep(): Promise<boolean> {
    await this.ready;
    const entries = [...this.entries.values()].map(({ key, ops }): KeptOps => ({ vaultId: vaultIdOfKey(key) ?? '', path: pathOfKey(key), ops }));
    return this.store.write(entries);
  }

  private async restore(): Promise<void> {
    const kept = await this.store.read();
    for (const { vaultId, path, ops } of kept) {
      const key = docKey(vaultId, path);
      const entry = this.entries.get(key) ?? { key, ops: [], tries: 0 };
      // Nothing is written before this is done, so what was changed since stands behind.
      entry.ops = [...ops, ...entry.ops];
      entry.tries = 1;
      this.entries.set(key, entry);
    }
    if (kept.length > 0) {
      this.failedKeys.set(new Set(this.entries.keys()));
      // Not awaited: a note that opens now shows them before they are in its file.
      queueMicrotask(() => this.retryNow());
    }
  }
}
