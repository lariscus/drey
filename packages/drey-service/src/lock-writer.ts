/**
 * Writes `service.lock` (req-164) only when its content changed — one write
 * at a time, in call order, so an older record never lands over a newer one.
 * A write that failed is not remembered as written: the next `write` (the
 * tick's at the latest) tries again. `close()` waits for the write in flight
 * and refuses later ones, so nothing recreates the lock after the service
 * removed it (D-88, docs/testing-flakes.md).
 */
import { writeServiceLock, type ServiceLock } from './service-lock';

export class LockWriter {
  private last = '';
  private chain: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(
    private readonly home: string,
    private readonly onError: (message: string) => void,
  ) {}

  write(lock: ServiceLock): Promise<void> {
    if (this.closed) {
      return this.chain;
    }
    const json = JSON.stringify(lock);
    this.chain = this.chain.then(() => this.writeNow(lock, json));
    return this.chain;
  }

  /** Resolves once every write asked for so far has ended. */
  idle(): Promise<void> {
    return this.chain;
  }

  /** Waits for the writes already asked for; every later `write` is a no-op. */
  close(): Promise<void> {
    this.closed = true;
    return this.chain;
  }

  private async writeNow(lock: ServiceLock, json: string): Promise<void> {
    if (json === this.last) {
      return;
    }
    try {
      await writeServiceLock(this.home, lock);
      this.last = json;
    } catch (error) {
      this.onError(`writing service.lock failed: ${String(error)}`);
    }
  }
}
