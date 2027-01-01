// i18n: catalog
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { bootUnderway, processAlive } from '../../packages/drey-service/src/boot-claim';
import { probeExec, type ExecFn } from '../../packages/drey-service/src/process-probe';
import type { ServiceLock } from '../../packages/drey-service/src/service-lock';
import type { AskOptions } from '../../shared/plugin-api';
import type { MessageKey } from '../../shared/i18n';
import { callService } from './service-calls';
import type { ServiceHome } from './service-home';
import { messageOf, type Log } from './service-types';

/** How long the owner sees nothing before he is asked. */
const PATIENCE_MS = 20_000;
/** Between two questions to a service that refused. */
const AGAIN_MS = 5_000;
const LOOK_MS = 150;

const [WAIT, ANYWAY, CANCEL] = [0, 1, 2];

/**
 * What came of it: `gone`, no service runs from this installation; `stays`, the update does not reach it or does not
 * change it, and it goes on; `other`, the one that runs is not this
 * installation's and was left alone; `anyway`, the owner installs over a running one; `cancelled`, he does not install.
 */
export type UpdateReadiness = 'gone' | 'stays' | 'other' | 'anyway' | 'cancelled';

interface ComingUpdate {
  /** The folder whose programs the installer ends. */
  readonly folder: string;
  readonly next: string | null;
}

export interface UpdateQuestions {
  /** `over` closes the question: the service has left meanwhile. */
  readonly ask: (options: AskOptions & { readonly preferred: number }, over: AbortSignal) => Promise<number>;
  readonly t: (key: MessageKey, params?: Record<string, string | number>) => string;
}

export interface UpdateHandoverDeps {
  readonly home: ServiceHome;
  /** The folder whose programs the installer ends; null where it ends none (Linux, a development run). */
  readonly installedIn: string | null;
  /** An update ends no program, and one that runs keeps its files: Linux. */
  readonly endsNothing?: boolean;
  /** The service's own folder, which no installer touches. */
  readonly ownFolder: string;
  /** Whether the Drey that comes would go on with this service; `next`: the stamp of its service. */
  readonly isSame: (service: ServiceLock, next: string | null) => Promise<boolean>;
  /** Runs it between two starts of the service. */
  readonly inTurn: <T>(step: () => Promise<T>) => Promise<T>;
  /** Starts the service again after all. */
  readonly start: () => Promise<unknown>;
  readonly log: Log;
  readonly alive?: (pid: number) => boolean;
  readonly runsFrom?: (pid: number, folder: string) => Promise<boolean | null>;
  readonly patienceMs?: number;
  readonly againMs?: number;
}

/**
 * Whether the program of a process lies in the folder; null when Windows does not say. PowerShell compares, because its
 * output is not Unicode, and gets the folder in letters that need no quoting.
 */
export async function runsFromFolder(pid: number, folder: string, exec: ExecFn = probeExec(tmpdir())): Promise<boolean | null> {
  const root = Buffer.from(path.join(path.resolve(folder), path.sep), 'utf8').toString('base64');
  const script = `$root = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${root}')); (Get-Process -Id ${pid} -ErrorAction Stop).Path.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)`;
  const said = (await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]).catch(() => '')).trim().toLowerCase();
  return said === 'true' ? true : said === 'false' ? false : null;
}

/**
 * Makes Drey Service ready for an update, the one place that decides how. One that runs from its own folder and is the
 * same in the new Drey hears of the update and goes on: nothing it runs is interrupted. Any other hands its work over and
 * leaves first, because the installer ends every program of Drey's folder within seconds, or because the new Drey would
 * replace it anyway. The new Drey starts it again, and the work goes on there. Where an update ends nothing, every service
 * hears of it and goes on, and the new Drey replaces one that is another.
 */
export class UpdateHandover {
  private holding = false;
  /** A start was asked for while none was allowed. */
  private missed = false;
  /** A service of this installation was there. */
  private met = false;
  private refusal: string | null = null;
  private onRefused: () => void = () => undefined;

  constructor(private readonly deps: UpdateHandoverDeps) {}

  /** Whether a start of the service has to be left out now: the installer is next. */
  holdsStart(): boolean {
    this.missed ||= this.holding;
    return this.holding;
  }

  /** Whether the service that runs would go on during the installation of a Drey whose service is `next`. */
  async wouldStay(next: string | null): Promise<boolean> {
    const service = await this.deps.home.live();
    const runsFrom = this.deps.runsFrom ?? runsFromFolder;
    return service !== null && (this.deps.endsNothing === true || (await runsFrom(service.pid, this.deps.ownFolder)) === true) && this.deps.isSame(service, next);
  }

  /** `next`: the stamp of the service in the release that is installed; null when the release does not say. */
  async makeReady(questions: UpdateQuestions, next: string | null = null): Promise<UpdateReadiness> {
    const folder = this.deps.installedIn;
    if (this.deps.endsNothing === true) {
      return this.announced();
    }
    if (folder === null) {
      return 'other';
    }
    [this.holding, this.missed, this.met, this.refusal] = [true, false, false, null];
    const refused = new Promise<void>((resolve) => (this.onRefused = resolve));
    const stop = new AbortController();
    const work = this.deps.inTurn(() => this.untilGone({ folder, next }, stop.signal));
    const end = await this.decided(work, refused, questions);
    stop.abort();
    this.deps.log(`Drey Service before the update: ${end}`);
    if (end === 'other' || end === 'cancelled') {
      this.holding = false;
      void work.then((last) => this.goOn(last)).catch((error: unknown) => this.deps.log(`Drey Service was not started again: ${messageOf(error)}`, 'warn'));
    }
    return end;
  }

  /** The service waits for the new Drey, as after a crash of this one. */
  private async announced(): Promise<UpdateReadiness> {
    const service = await this.deps.home.live();
    if (service === null) {
      return 'gone';
    }
    const { ok, error } = await callService(service, '/update');
    this.deps.log(ok ? 'Drey Service goes on over the update' : `Drey Service did not take in that an update comes: ${error}`, ok ? 'info' : 'warn');
    return 'stays';
  }

  /** Waits for the service, and asks the owner once it refused or took its time. */
  private async decided(work: Promise<UpdateReadiness>, refused: Promise<void>, questions: UpdateQuestions): Promise<UpdateReadiness> {
    const over = new AbortController();
    const done = work.finally(() => over.abort());
    for (let first = true; ; first = false) {
      const patience = new AbortController();
      const waited = pause(this.deps.patienceMs ?? PATIENCE_MS, null, { signal: patience.signal }).catch(() => null);
      const end = await Promise.race([done, waited, ...(first ? [refused.then(() => null)] : [])]);
      patience.abort();
      if (end !== null) {
        return end;
      }
      const answer = await questions.ask(this.question(questions.t), over.signal);
      if (over.signal.aborted) {
        return done;
      }
      if (answer !== WAIT) {
        return answer === ANYWAY ? 'anyway' : 'cancelled';
      }
    }
  }

  private question(t: UpdateQuestions['t']): AskOptions & { readonly preferred: number } {
    return {
      kind: 'question',
      message: t('service_update.message'),
      detail: `${this.refusal ?? t('service_update.slow')}\n\n${t('service_update.detail')}`,
      buttons: [t('service_update.wait'), t('service_update.anyway'), t('service_quit.cancel')],
      cancel: CANCEL,
      preferred: WAIT,
    };
  }

  /** Ends when no service that has to go is there or starts, or on `stop`. */
  private async untilGone(update: ComingUpdate, stop: AbortSignal): Promise<UpdateReadiness> {
    while (!stop.aborted) {
      const end = await this.look(update, stop).catch((error: unknown) => this.refused(messageOf(error), stop));
      if (end !== null) {
        return end;
      }
      await pause(LOOK_MS);
    }
    return 'cancelled';
  }

  /** Null: look again. */
  private async look({ folder, next }: ComingUpdate, stop: AbortSignal): Promise<UpdateReadiness | null> {
    const boots = await bootUnderway(this.deps.home.folder); // before the look: the claim ends after the lock is there
    const service = await this.deps.home.lock();
    if (service === null || !this.alive(service.pid)) {
      return boots ? null : 'gone';
    }
    const runsFrom = this.deps.runsFrom ?? runsFromFolder;
    if ((await runsFrom(service.pid, folder)) === false) {
      if ((await runsFrom(service.pid, this.deps.ownFolder)) !== true) {
        return 'other';
      }
      if (!stop.aborted && (await this.deps.isSame(service, next)) && (await callService(service, '/update')).ok) {
        return 'stays';
      }
    }
    this.met = true;
    return stop.aborted ? null : this.handOver(service, stop);
  }

  private alive(pid: number): boolean {
    return (this.deps.alive ?? processAlive)(pid);
  }

  /** The service agreed and its process is gone, or it refused and the time until the next question is over. */
  private async handOver(service: ServiceLock, stop: AbortSignal): Promise<null> {
    if (await this.deps.home.handOver(service, 'newer-build', 'makes way for an update of Drey')) {
      this.refusal = null;
      while (this.alive(service.pid) && !stop.aborted) {
        await pause(LOOK_MS);
      }
      return null;
    }
    return this.refused(this.deps.home.deferred, stop);
  }

  private async refused(why: string | null, stop: AbortSignal): Promise<null> {
    this.refusal = why;
    this.onRefused();
    return pause(this.deps.againMs ?? AGAIN_MS, null, { signal: stop }).catch(() => null);
  }

  /** Drey stays open: the service comes back when it left for the update, or a start was left out. */
  private async goOn(last: UpdateReadiness): Promise<void> {
    const left = this.met && last !== 'other' && last !== 'stays' && (await this.deps.home.live()) === null;
    if (!this.holding && (left || this.missed)) {
      await this.deps.start();
    }
  }
}
