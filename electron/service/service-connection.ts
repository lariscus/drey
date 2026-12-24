import type { ServiceStanding } from '../../shared/plugin-api';
import { messageOf } from './service-types';

const said = (state: ServiceStanding['state']): ServiceStanding => ({ state, reason: null, gaveUp: false });

/**
 * How one part stands with Drey Service. Drey's own start does not wait for the service, so what needs it waits here
 * ({@link settled}) and hears afterwards whether there is one.
 */
export class ServiceConnection {
  private readonly attempts = new Set<Promise<unknown>>();
  /** What the last finished attempt left. */
  private last: ServiceStanding = said('unset');
  /** The standing {@link foreign} set last. */
  private foreigner: ServiceStanding | null = null;
  private readonly listeners = new Set<() => void>();

  get standing(): ServiceStanding {
    return this.connecting ? said('connecting') : this.last;
  }

  get connecting(): boolean {
    return this.attempts.size > 0;
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** A start is under way; its end is how the part stands. Rejects with the start's own error. */
  async track(attempt: Promise<'ready' | 'nothing'>): Promise<'ready' | 'nothing'> {
    this.attempts.add(attempt);
    this.changed();
    try {
      const came = await attempt;
      this.last = said(came === 'ready' ? 'ready' : 'unset');
      return came;
    } catch (error) {
      this.last = { state: 'failed', reason: messageOf(error), gaveUp: false };
      throw error;
    } finally {
      this.attempts.delete(attempt);
      this.changed();
    }
  }

  /** The part is connected to a running service without a start (a successor was followed). */
  adopted(): void {
    this.say(said('ready'));
  }

  /** The service that answers now is not this Drey's to use (another version, another vault); `reason` says it. */
  foreign(reason: string): void {
    this.foreigner = { state: 'failed', reason, gaveUp: false };
    this.say(this.foreigner);
  }

  /** The service left in order: one that was another Drey's is no longer, there is only a stopped one to start. */
  left(): void {
    if (this.last === this.foreigner) {
      this.say(said('ready'));
    }
  }

  /** Drey no longer brings the service back by itself; `reason` is a failed start's, null when it broke off too often. */
  gaveUp(reason: string | null): void {
    this.say({ state: 'failed', reason, gaveUp: true });
  }

  /** Resolves once no start is under way, whatever came of it. */
  async settled(): Promise<void> {
    while (this.attempts.size > 0) {
      await Promise.allSettled([...this.attempts]);
      await Promise.resolve(); // the attempt's own bookkeeping above runs first
    }
  }

  /** Nobody listens any more. */
  close(): void {
    this.listeners.clear();
  }

  private say(next: ServiceStanding): void {
    const before = this.last;
    this.last = next;
    if (before.state !== next.state || before.reason !== next.reason || before.gaveUp !== next.gaveUp) {
      this.changed();
    }
  }

  private changed(): void {
    [...this.listeners].forEach((listener) => listener());
  }
}
