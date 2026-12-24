import { homedir } from 'node:os';
import * as path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { bootUnderway } from '../../packages/drey-service/src/boot-claim';
import { HOME_OWNER_KEY, homeGrants, type HomeClaim } from '../../packages/drey-service/src/home-owner';
import { writeToHome, type HomeWrite, type HomeWriteOptions } from '../../packages/drey-service/src/home-writer';
import { readServiceLock, serviceAlive, type ServiceLock } from '../../packages/drey-service/src/service-lock';
import { FIRST_DREY_WAIT_MS } from '../../packages/drey-service/src/service-stay';
import type { HandoverReason, SecretSetting } from '../../shared/plugin-api';
import { HomeFile, Turns } from './home-file';
import { HANDOVER_CALL_MS, callService } from './service-calls';
import { messageOf, type Log } from './service-types';

/** The folder of the one service of this user (ADR-0092). */
export const serviceHomeOf = (): string => path.join(homedir(), '.drey-engine');

/** How long a service that hands over or stops may take to be gone. */
const LEAVE_MS = 30_000;
const STATUS_MS = 1_500;
export const LOOK_EVERY_MS = 250;
/** Below what a part has to prepare a start (`PLUGIN_PART_LIMITS_MS.prepare`), so that it can say what it waited for. */
const BEFORE_START_WAIT_MS = 20_000;

export interface ServiceHomeOptions {
  readonly leaveMs?: number;
  /** How long the answer to a handover may take. */
  readonly callMs?: number;
  /** How a change of the settings waits for a service that boots or does not answer. */
  readonly write?: HomeWriteOptions;
}

/** The service of one home, found through its lock file. */
export class ServiceHome {
  /** Why the last handover was refused; null once a handover came about or none was needed. */
  private refusal: string | null = null;
  private readonly fileTurns = new Turns();
  private readonly changes = new Turns();

  constructor(
    readonly folder: string,
    private readonly log: Log,
    private readonly options: ServiceHomeOptions = {},
  ) {}

  /** The settings file; `secrets` never lie in it. */
  settings(secrets: readonly SecretSetting[] = []): HomeFile {
    return new HomeFile(this.configFile, secrets, this.fileTurns);
  }

  /**
   * The same file for a part that prepares a start: each write is made under the boot claim, so that no service, another
   * Drey's for one, boots from the file meanwhile and puts its copy back over it. Refused once a service runs.
   */
  settingsBeforeStart(secrets: readonly SecretSetting[]): HomeFile {
    return new HomeFile(this.configFile, secrets, this.fileTurns, async (write) => {
      const running = (): Promise<boolean> => Promise.reject(new Error('Drey Service runs already, its settings go over the connection'));
      if ((await this.change({ running, stopped: () => write().then(() => true) }, { waitMs: BEFORE_START_WAIT_MS, ...this.options.write })) === null) {
        throw new Error('Drey Service is starting, or it hangs, and did not answer in time');
      }
    });
  }

  /** Changes the settings where they are kept now; null when a service that boots or is silent did not answer in time. */
  change<T>(write: HomeWrite<T>, options = this.options.write): Promise<T | null> {
    return this.changes.next(() => writeToHome(this.folder, write, options));
  }

  /**
   * By id, why a part that asks for this home cannot have it. Settings that cannot be read refuse nobody, a cold start
   * stops at them anyway; the running service then tells whose the home is.
   */
  async homeless(claims: readonly HomeClaim[]): Promise<ReadonlyMap<string, string>> {
    if (claims.length === 0) {
      return new Map();
    }
    try {
      return homeGrants(await this.settings().all(), claims, this.configFile).refused;
    } catch (error) {
      this.log(messageOf(error), 'warn');
      const running = (await this.live())?.parts ?? [];
      const owner = claims.find(({ id }) => running.includes(id));
      return owner === undefined ? new Map() : homeGrants({ [HOME_OWNER_KEY]: owner.id }, claims, this.configFile).refused;
    }
  }

  private get configFile(): string {
    return path.join(this.folder, 'config.json');
  }

  get logFolder(): string {
    return path.join(this.folder, 'logs');
  }

  get deferred(): string | null {
    return this.refusal;
  }

  /** The lock as it lies there, whether its process lives or not. */
  lock(): Promise<ServiceLock | null> {
    return readServiceLock(this.folder);
  }

  /** The running service: its lock, and it answers. */
  async live(timeoutMs?: number): Promise<ServiceLock | null> {
    const lock = await this.lock();
    return lock !== null && (await serviceAlive(lock, timeoutMs)) ? lock : null;
  }

  /** The running service; one that boots, another Drey's for one, is waited for. */
  async standing(waitMs: number): Promise<ServiceLock | null> {
    const deadline = Date.now() + waitMs;
    for (;;) {
      const boots = await bootUnderway(this.folder); // before the look: the claim ends after the lock is there
      const service = await this.live();
      if (service !== null || !boots || Date.now() > deadline) {
        return service;
      }
      await pause(LOOK_EVERY_MS);
    }
  }

  /**
   * Whether somebody needs the service: a Drey that is connected, a part with work, or the Drey it was started for,
   * which may still be on its way. One that does not say counts as needed.
   */
  async needed(service: Pick<ServiceLock, 'port' | 'token' | 'startedAt'>): Promise<boolean> {
    if (Date.now() - Date.parse(service.startedAt) < FIRST_DREY_WAIT_MS) {
      return true;
    }
    try {
      const reply = await fetch(`http://127.0.0.1:${service.port}/status`, { headers: { authorization: `Bearer ${service.token}` }, signal: AbortSignal.timeout(STATUS_MS) });
      const { sleep } = (await reply.json()) as { readonly sleep?: { readonly sleep?: boolean } };
      return sleep?.sleep !== true;
    } catch {
      return true;
    }
  }

  /**
   * Asks the service to hand its work over and leave; true only when it agreed. A part that cannot now, or does not
   * answer, refuses (409): the service serves on with the reason in {@link deferred}, and the next start asks again.
   */
  async handOver(service: ServiceLock, reason: HandoverReason, why: string): Promise<boolean> {
    const reply = await callService(service, '/shutdown', { handover: true, reason }, this.options.callMs ?? HANDOVER_CALL_MS);
    if (!reply.ok) {
      this.refusal = reply.error;
      this.log(`Drey Service (pid ${service.pid}) ${why}, but it does not hand over now: ${reply.error}`, 'warn');
      return false;
    }
    this.refusal = null;
    this.log(`Drey Service (pid ${service.pid}) ${why}: it hands over to a new one`, 'warn');
    await this.gone(service);
    return true;
  }

  /** The running service is this Drey's own, or used as it is. */
  accepted(): void {
    this.refusal = null;
  }

  /** Whether the service has left within the limit. */
  async gone(service: ServiceLock): Promise<boolean> {
    const deadline = Date.now() + (this.options.leaveMs ?? LEAVE_MS);
    while (await serviceAlive(service, 500)) {
      if (Date.now() > deadline) {
        return false;
      }
      await pause(150);
    }
    return true;
  }
}
