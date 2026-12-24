import { machineProbe, stillThere, type ClaimProbe } from '../../packages/drey-service/src/boot-claim';
import type { ServiceLock } from '../../packages/drey-service/src/service-lock';
import type { ServiceHome } from './service-home';
import { messageOf } from './service-types';

/**
 * What the service home says after the connection broke:
 *
 * - `live`: a service answers and the parts in it do, the same or a successor;
 * - `busy`: its process is there and does not answer (it is starting, leaving or stuck);
 * - `left`: no lock. A service that ends in order removes its lock last, whoever asked: the owner, a handover, its sleep;
 * - `crashed`: a lock whose process is gone, its number perhaps another program's by now.
 */
export type ServiceLook = 'live' | 'busy' | 'left' | 'crashed';

export class ServiceLooks {
  /** When the process of the lock looked at last was born: asking the machine starts a program, so it is asked once per lock. */
  private birth: { readonly of: string; readonly ms: number } | null = null;

  constructor(
    private readonly home: ServiceHome,
    /** Whether the parts of this Drey can be talked to in the service. */
    private readonly answers: (service: ServiceLock) => Promise<boolean>,
    private readonly probeOf: (home: string) => ClaimProbe = machineProbe,
  ) {}

  async look(): Promise<ServiceLook> {
    const lock = await this.home.lock();
    if (lock === null) {
      return 'left';
    }
    const live = await this.home.live();
    if (live !== null) {
      return (await this.answers(live)) ? 'live' : 'busy';
    }
    if (await stillThere(lock.pid, Date.parse(lock.startedAt), this.probeFor(lock), lock.mark)) {
      return 'busy';
    }
    // A handover may have written the successor's lock, or an orderly end removed this one, since the first read.
    const now = await this.home.lock();
    return now === null ? 'left' : now.pid === lock.pid ? 'crashed' : 'busy';
  }

  private probeFor(lock: ServiceLock): ClaimProbe {
    const probe = this.probeOf(this.home.folder);
    const of = `${lock.pid} ${lock.startedAt}`;
    const startMs = async (pid: number): Promise<number | null> => {
      if (this.birth?.of === of) {
        return this.birth.ms;
      }
      const ms = await probe.startMs(pid);
      this.birth = ms === null ? null : { of, ms };
      return ms;
    };
    return { alive: (pid) => probe.alive(pid), startMs, mark: async (pid) => (await probe.mark?.(pid)) ?? null };
  }
}

/** So many starts in {@link REVIVAL_WINDOW_MS}; the next crash is the owner's. */
export const REVIVAL_LIMIT = 3;
export const REVIVAL_WINDOW_MS = 10 * 60_000;

export interface ServiceRevivalDeps {
  readonly look: () => Promise<ServiceLook>;
  /** Connects the parts to the service that answers now, when it is this Drey's to use. */
  readonly follow: () => Promise<void>;
  /** The service left in order. */
  readonly left: () => void;
  /** The same start as Drey's own. */
  readonly start: () => Promise<void>;
  /** A start is under way already: it looks at the service itself. */
  readonly starting: () => boolean;
  /** `reason`: a start that failed; null = it broke off {@link REVIVAL_LIMIT} times. */
  readonly gaveUp: (reason: string | null) => void;
  readonly log: (message: string, level?: 'info' | 'warn' | 'error') => void;
  readonly now?: () => number;
}

/**
 * Brings a crashed Drey Service back while Drey is open. The connections to it say when they are gone,
 * once per failed try to open them again ({@link lost}), so nothing here has a clock of its own. Only a crash starts one: a
 * service that left in order stays away, and a running one is followed, never replaced.
 */
export class ServiceRevival {
  private starts: readonly number[] = [];
  private round: Promise<void> | null = null;
  /** Until {@link resume}: nothing is started any more. */
  private resting = false;

  constructor(private readonly deps: ServiceRevivalDeps) {}

  /** A connection is not there. */
  lost(): void {
    if (this.round !== null || this.deps.starting()) {
      return;
    }
    this.round = this.check()
      .catch((error: unknown) => this.deps.log(`looking after Drey Service failed: ${messageOf(error)}`, 'warn'))
      .finally(() => {
        this.round = null;
      });
  }

  /** The owner stops the service, or Drey closes: nothing brings it back until {@link resume}. */
  rest(): void {
    this.resting = true;
  }

  /** A service came up without this Drey: it is looked after again. The count goes on, or two Dreys would restart a broken one for ever. */
  followed(): void {
    this.resting = false;
  }

  /** The owner started it: the count begins again. */
  resume(): void {
    this.resting = false;
    this.starts = [];
  }

  /** Resolves once the look that runs now has ended, with the start it led to. */
  async idle(): Promise<void> {
    await this.round;
  }

  private async check(): Promise<void> {
    const look = await this.deps.look();
    if (look === 'live') {
      await this.deps.follow();
    } else if (look === 'left') {
      this.deps.left();
    } else if (look === 'crashed' && !this.resting) {
      await this.revive();
    }
  }

  private async revive(): Promise<void> {
    const now = (this.deps.now ?? Date.now)();
    const recent = this.starts.filter((at) => now - at < REVIVAL_WINDOW_MS);
    if (recent.length >= REVIVAL_LIMIT) {
      this.giveUp(null);
      return;
    }
    this.starts = [...recent, now];
    this.deps.log('Drey Service ended without being stopped: starting it again', 'warn');
    try {
      await this.deps.start();
    } catch (error) {
      this.giveUp(messageOf(error));
    }
  }

  private giveUp(reason: string | null): void {
    this.resting = true;
    this.deps.log(`Drey Service is not started again: ${reason ?? `it ended ${REVIVAL_LIMIT + 1} times within ${REVIVAL_WINDOW_MS / 60_000} minutes`}`, 'error');
    this.deps.gaveUp(reason);
  }
}
