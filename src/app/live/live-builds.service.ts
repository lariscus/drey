import { Injectable, OnDestroy, computed, signal } from '@angular/core';
import type { LiveAction, LiveBuildsStatus, LiveRunError } from '../../../shared/ipc-api';
import { liveViewOf, type LiveView } from './live-view';

/** How often the live home is read: a minute at rest, every few seconds while a switch is on its way. */
export const LIVE_POLL_MS = 60_000;
export const LIVE_POLL_BUSY_MS = 4_000;

/**
 * The renderer's side of the live builds (req-1012): mirrors the live home's status main reads, and hands
 * the owner's switches to main, which starts the launcher. Absent a live home the status stays null and nothing shows.
 */
@Injectable({ providedIn: 'root' })
export class LiveBuildsService implements OnDestroy {
  readonly status = signal<LiveBuildsStatus | null>(null);
  readonly view = computed<LiveView>(() => liveViewOf(this.status()));
  /** Why the last switch could not be handed to the launcher (`live.error.<code>`). */
  readonly error = signal<LiveRunError | null>(null);
  /** A switch was handed over; this window may be closed by it any moment. */
  readonly pending = signal(false);
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (typeof window !== 'undefined' && window.dreyApi?.getLiveBuilds !== undefined) {
      void this.refresh(false);
    }
  }

  ngOnDestroy(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
  }

  async refresh(fresh = true): Promise<void> {
    const status = (await window.dreyApi?.getLiveBuilds?.(fresh).catch(() => null)) ?? null;
    if (this.pending() && JSON.stringify(status) !== JSON.stringify(this.status())) {
      this.pending.set(false); // the launcher moved: what it did now shows
    }
    this.status.set(status);
    if (status === null) {
      return;
    }
    const busy = this.pending() || (status.trial !== null && status.trial.state !== 'running');
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => void this.refresh(busy), busy ? LIVE_POLL_BUSY_MS : LIVE_POLL_MS);
  }

  tryBuild(build: string): Promise<void> {
    return this.run({ kind: 'try', build });
  }

  accept(): Promise<void> {
    return this.run({ kind: 'accept' });
  }

  reject(reason: string): Promise<void> {
    return this.run({ kind: 'reject', reason });
  }

  back(): Promise<void> {
    return this.run({ kind: 'back' });
  }

  /** Closes a stuck trial (its app is gone) without touching any process. */
  clear(): Promise<void> {
    return this.run({ kind: 'clear' });
  }

  dismiss(): Promise<void> {
    return this.run({ kind: 'dismiss' });
  }

  private async run(action: LiveAction): Promise<void> {
    if (this.pending() || this.status()?.launcher != null) {
      this.error.set('busy');
      return;
    }
    const result = await window.dreyApi?.runLiveAction?.(action);
    if (result === undefined) {
      return;
    }
    this.error.set(result.ok ? null : result.error);
    this.pending.set(result.ok && action.kind !== 'dismiss');
    await this.refresh(true);
  }
}
