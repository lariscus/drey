import * as path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { bootUnderway, processAlive } from '../../packages/drey-service/src/boot-claim';
import type { ServiceLock } from '../../packages/drey-service/src/service-lock';
import type { ServicePartSettings, ServiceStartPlan } from '../../shared/plugin-api';
import { PartLateError, type PartAsks } from './part-asks';
import type { ServiceBuild } from './service-build';
import { LOOK_EVERY_MS, type ServiceHome } from './service-home';
import type { ServiceLaunch } from './service-launch';
import { errorOf, messageOf, missingIn, type DreyServicePart, type Log, type StartOutcome } from './service-types';

/** Above the service's own limit for a part's start; the first start after an update also waits for the old one to leave. */
export const UP_WAIT_MS = 120_000;

export interface ServiceStartDeps {
  readonly home: ServiceHome;
  readonly build: ServiceBuild;
  readonly launch: ServiceLaunch;
  readonly asks: PartAsks;
  /** Whether the part is still there: its plugin may end while its start runs. */
  readonly has: (part: DreyServicePart) => boolean;
  /** The settings a part begins with, before the service runs; `end` once it had its time. */
  readonly settings: (parts: readonly DreyServicePart[]) => (part: DreyServicePart) => PreparedSettings;
  /** What the owner reads when a newer Drey's service runs without the part. */
  readonly newer: () => string;
  /** The part connected to the service after its time was over. */
  readonly late: (part: DreyServicePart, service: ServiceLock) => void;
  readonly log: Log;
  readonly upWaitMs?: number;
}

export interface PreparedSettings {
  readonly settings: ServicePartSettings;
  readonly end: () => void;
}

/** A service that is up, and the parts that hang in it, each with its reason. */
interface Up {
  readonly service: ServiceLock;
  readonly hanging: ReadonlyMap<string, Error>;
}

type Outcomes = ReadonlyMap<string, StartOutcome>;

/** One start of Drey Service: use the running one, have an older one hand over, or start one; then connect the parts. */
export class ServiceStart {
  constructor(private readonly deps: ServiceStartDeps) {}

  /** What came of it for each part; rejects when there is no service although one was needed. `again`: one that comes up meanwhile is used. */
  async run(parts: readonly DreyServicePart[], again = true): Promise<Outcomes> {
    if (parts.length === 0) {
      return new Map();
    }
    const running = await this.standing();
    if (running !== null) {
      await Promise.all(parts.map((part) => this.deps.asks.ask(part, 'found', () => part.found?.(running)).catch((error: unknown) => this.deps.log(`${part.id}: ${messageOf(error)}`, 'warn'))));
      const up = (await this.retire(running, parts)) ? null : await this.up(parts, null);
      if (up !== null) {
        return this.connect(up, parts, await this.deps.build.isNewer(up.service, parts));
      }
      const still = await this.deps.home.live();
      if (still !== null && still.pid === running.pid) {
        throw new Error(`Drey Service runs (pid ${still.pid}) and does not answer: see ${path.join(this.deps.home.folder, 'service.log')}`);
      }
    }
    return this.fresh(parts, again);
  }

  /** The running service. One that boots is waited for here: no part's own time counts it. */
  private standing(): Promise<ServiceLock | null> {
    return this.deps.home.standing(this.upWaitMs);
  }

  private get upWaitMs(): number {
    return this.deps.upWaitMs ?? UP_WAIT_MS;
  }

  /** Whether the running service handed over to the one that starts now. */
  private async retire(running: ServiceLock, parts: readonly DreyServicePart[]): Promise<boolean> {
    const retirement = await this.deps.build.retirement(running, parts, () => this.deps.home.needed(running));
    if (retirement === null) {
      this.deps.home.accepted();
      return false;
    }
    return this.deps.home.handOver(running, retirement.reason, retirement.why);
  }

  /** What each part needs; an error is why it cannot say. */
  private async plansOf(parts: readonly DreyServicePart[]): Promise<ReadonlyMap<string, ServiceStartPlan | null | Error>> {
    const settingsOf = this.deps.settings(parts);
    const plans = parts.map(async (part) => {
      const { settings, end } = settingsOf(part);
      const plan = await this.deps.asks.ask(part, 'prepare', () => part.prepare(settings)).catch(errorOf);
      end();
      return [part.id, this.deps.has(part) ? (plan ?? null) : null] as const;
    });
    return new Map(await Promise.all(plans));
  }

  private async fresh(parts: readonly DreyServicePart[], again: boolean): Promise<Outcomes> {
    const plans = await this.plansOf(parts);
    if (again && [...plans.values()].some((plan) => plan instanceof Error) && (await this.standing()) !== null) {
      return this.run(parts, false);
    }
    const wanted = parts.filter(({ id }) => plans.get(id) !== null && !(plans.get(id) instanceof Error));
    const unwanted: [string, StartOutcome][] = parts.filter((part) => !wanted.includes(part)).map(({ id }) => [id, (plans.get(id) as Error | null) ?? 'nothing']);
    if (wanted.length === 0) {
      return new Map(unwanted);
    }
    const vault = wanted.map(({ id }) => (plans.get(id) as ServiceStartPlan).vault).find((one) => one !== null) ?? null;
    // A part with nothing to do yet goes along: the service then knows it, and no later start replaces the service for it.
    const pid = await this.deps.launch.spawn(parts.filter((part) => this.deps.has(part) && !(plans.get(part.id) instanceof Error)), vault);
    this.deps.log(`Drey Service started (pid ${pid ?? '?'})${vault === null ? '' : ` for ${vault}`}`);
    const up = await this.up(wanted, pid);
    if (up === null) {
      const { folder } = this.deps.home;
      throw new Error(`Drey Service did not come up: see ${path.join(folder, 'service.log')} and service-start.log`);
    }
    this.deps.home.accepted();
    return new Map([...unwanted, ...(await this.connect(up, wanted, false))]);
  }

  /**
   * Waits until each part answers in the running service, hangs, or is shown there as failed. Null when the time is over or
   * nothing is left to wait for: `pid`, the process just started, ended and no other start runs; without a `pid` the
   * service that ran has left.
   */
  private async up(parts: readonly DreyServicePart[], pid: number | null): Promise<Up | null> {
    const { home } = this.deps;
    const deadline = Date.now() + this.upWaitMs;
    for (;;) {
      const over = pid === null || (!processAlive(pid) && !(await bootUnderway(home.folder)));
      const service = await home.live();
      const hanging = service === null ? null : await this.hangingIn(service, parts);
      if (service !== null && hanging !== null) {
        return { service, hanging };
      }
      if ((service === null && over) || Date.now() > deadline) {
        return null;
      }
      await pause(LOOK_EVERY_MS);
    }
  }

  /** The parts that do not come back with an answer; null while one says that it is not ready yet. */
  private async hangingIn(service: ServiceLock, parts: readonly DreyServicePart[]): Promise<ReadonlyMap<string, Error> | null> {
    const asked = parts.filter((part) => this.deps.has(part) && missingIn(service, part.id) === null);
    const answers = await Promise.all(
      asked.map(async (part) => {
        const answer = await this.deps.asks.ask(part, 'answers', () => part.answers?.(service)).catch((error: unknown) => (error instanceof PartLateError ? error : false));
        return [part.id, answer] as const;
      }),
    );
    return answers.some(([, answer]) => answer === false) ? null : new Map(answers.flatMap(([id, answer]) => (answer instanceof Error ? [[id, answer] as const] : [])));
  }

  private async connect({ service, hanging }: Up, parts: readonly DreyServicePart[], newer: boolean): Promise<Outcomes> {
    const connected = parts.map(async (part): Promise<[string, StartOutcome]> => [part.id, newer && service.parts?.includes(part.id) === false ? new Error(this.deps.newer()) : await this.connectOne(part, service, hanging.get(part.id) ?? null)]);
    return new Map(await Promise.all(connected));
  }

  private async connectOne(part: DreyServicePart, service: ServiceLock, hangs: Error | null): Promise<StartOutcome> {
    if (!this.deps.has(part)) {
      return 'nothing';
    }
    const missing = missingIn(service, part.id);
    if (missing !== null || hangs !== null) {
      return hangs ?? new Error(missing ?? '');
    }
    const connecting = (async () => part.connect(service))();
    try {
      await this.deps.asks.ask(part, 'connect', () => connecting);
      return 'ready';
    } catch (error) {
      if (error instanceof PartLateError) {
        void connecting.then(() => this.deps.late(part, service), (reason: unknown) => this.deps.log(`${part.id}: ${messageOf(reason)}`, 'warn'));
      }
      return errorOf(error);
    }
  }
}
