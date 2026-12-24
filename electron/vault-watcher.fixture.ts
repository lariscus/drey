import type { MinimalFsWatcher } from './folder-watch';

/** Stands in for the real watcher: the spec tells it what to report. */
export class FakeWatcher implements MinimalFsWatcher {
  readonly closed = { value: false };
  private wasReady = false;
  private readonly listeners = new Map<string, Array<(...args: unknown[]) => void>>();

  on(event: string, listener: (...args: unknown[]) => void): unknown {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    this.listeners.set(event, list);
    return this;
  }

  close(): Promise<void> {
    this.closed.value = true;
    return Promise.resolve();
  }

  emit(event: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(...args);
    }
  }

  /** Once, as the real one. */
  ready(): void {
    if (!this.wasReady) {
      this.wasReady = true;
      this.emit('ready');
    }
  }

  file(kind: 'add' | 'change' | 'unlink', absPath: string, mtimeMs?: number): void {
    this.emit(kind, absPath, mtimeMs === undefined ? undefined : { mtimeMs });
  }
}
