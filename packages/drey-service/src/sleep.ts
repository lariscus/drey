/**
 * When Drey Service may leave (req-164, ADR-0092): only when nothing holds it, no Drey that is connected and no part
 * with work to keep it for (`RunningServicePart.keepsAlive`), and that has lasted the idle span
 * (`service.idleMinutes`, 15 by default). How a part rests while the service stays is the part's own matter.
 */

export interface ServiceLiveness {
  /** Drey instances connected to the service. */
  readonly dreyClients: number;
  /** A part's reason to keep the service; null when no part has one. */
  readonly heldBy: string | null;
}

/** `drey`, or the reason of a part. */
export type SleepReason = string;

export type SleepVerdict = { readonly sleep: true } | { readonly sleep: false; readonly reason: SleepReason };

/** What holds the service, first reason first; nothing holding means it may leave once the span is over. */
export function serviceSleepVerdict(state: ServiceLiveness): SleepVerdict {
  if (state.dreyClients > 0) {
    return { sleep: false, reason: 'drey' };
  }
  return state.heldBy === null ? { sleep: true } : { sleep: false, reason: state.heldBy };
}

export const DEFAULT_SERVICE_IDLE_MS = 15 * 60_000;

/** The configured span (`service.idleMinutes`), or the default for anything that is not a positive number. */
export function serviceIdleMsOf(minutes: unknown): number {
  return typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes * 60_000) : DEFAULT_SERVICE_IDLE_MS;
}

/**
 * The service's idle clock: it starts the moment the last holder lets go,
 * and any holder coming back resets it: a Drey that reconnects, a part
 * with work again.
 */
export class ServiceIdleWatch {
  private releasedAt: number | null;

  constructor(
    private readonly idleMs: number,
    private readonly now: () => number = Date.now,
  ) {
    // A fresh service counts from its start: started by hand or at log-in
    // with nobody coming, it does not stand for ever.
    this.releasedAt = now();
  }

  /** The same clock against another span (Settings changed `service.idleMinutes`): the time already idle counts. */
  withSpan(idleMs: number): ServiceIdleWatch {
    const next = new ServiceIdleWatch(idleMs, this.now);
    next.releasedAt = this.releasedAt;
    return next;
  }

  /** True when nothing has held the service for the whole span. */
  expired(state: ServiceLiveness): boolean {
    if (!serviceSleepVerdict(state).sleep) {
      this.releasedAt = null;
      return false;
    }
    this.releasedAt ??= this.now();
    return this.now() - this.releasedAt >= this.idleMs;
  }
}
