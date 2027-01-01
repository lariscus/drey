/**
 * Drey Service's host (req-164, ADR-0092): one process per service home, one lifecycle, and the parts it was given.
 *
 * It starts the parts ({@link ServiceParts}) and runs the tick: the control port ({@link ControlServer} and its route
 * groups), the log ({@link ServiceLog} over per-component daily files), `service.lock`, Settings → Background service
 * applied live ({@link AppliedSettings}), whether the service stays ({@link ServiceStay}) and the tray icon's
 * window process ({@link WindowProcesses}, req-165). It knows no part and no component by name.
 * What it promises the parts: `shared/plugin-api/service-part.ts`.
 *
 * **Optional (the owner's ruling on Q3, 2026-11-08).** `service.enabled` (default off) decides the mode:
 * **background** (outlives Drey, sleeps when nothing holds it) or **with Drey** (follows Drey out).
 */
import { promises as fsp } from 'node:fs';
import type { ComponentAction, ComponentReply, HandoverReason, ServiceComponentRow } from '../../../shared/plugin-api/service-part';
import { AppliedSettings } from './applied-settings';
import { processAlive } from './boot-claim';
import { ComponentRoutes } from './control/component-routes';
import { ControlServer } from './control/control-server';
import { DreyRoutes } from './control/drey-routes';
import { LifecycleRoutes } from './control/lifecycle-routes';
import { LogRoutes } from './control/log-routes';
import { PartRoutes } from './control/part-routes';
import { SettingsRoutes } from './control/settings-routes';
import { StatusRoutes } from './control/status-routes';
import { WindowRoutes } from './control/window-routes';
import { DailyLogFiles } from './daily-log-files';
import { rememberedOwner } from './home-owner';
import { LockWriter } from './lock-writer';
import { NodeLogFileSystem } from './node-log-file-system';
import { PartContexts } from './part-contexts';
import { machineProc, processMark, type ProcessMark } from './process-mark';
import { RuntimeUsers } from './runtime/runtime-users';
import { staySpans, type ServiceHostOptions } from './service-host-options';
import { SERVICE_LOCK_VERSION, removeServiceLock } from './service-lock';
import { ServiceLog, type LogComponent, type LogLevel } from './service-log';
import { ServiceParts, partProblem } from './service-parts';
import { prefEntriesOf } from './shell-keys';
import type { ServiceMode, ServiceStatus, ShutdownReply } from './service-status';
import { ServiceStay } from './service-stay';
import { UpdateWait } from './update-wait';
import { serviceTokenOf } from './service-token';
import { serviceSleepVerdict, type ServiceLiveness } from './sleep';
import { WindowProcesses } from './window-processes';

export { formatServiceLogLine, type LogLevel } from './service-log';
export { FIRST_DREY_WAIT_MS, WITH_DREY_GRACE_MS } from './service-stay';
export type { ServiceMode, ServiceStatus } from './service-status';
export type { ServiceHostOptions } from './service-host-options';

const NO_WINDOWS = { open: () => ({ ok: false as const, error: 'this service starts no window process' }) };

const modeText = (mode: ServiceMode): string => (mode === 'background' ? 'background (outlives Drey)' : 'with Drey (the background service is off)');

/** The components that listen, for the log's line of the start. */
function listening(rows: Readonly<Record<string, ServiceComponentRow>>): string {
  return Object.entries(rows)
    .flatMap(([name, row]) => (row.port === undefined ? [] : [`${name} 127.0.0.1:${row.port}, `]))
    .join('');
}

export class ServiceHost {
  private readonly parts: ServiceParts;
  private readonly serviceLog: ServiceLog;
  private readonly logFiles: DailyLogFiles;
  private readonly settings: AppliedSettings;
  private readonly stay: ServiceStay;
  private readonly windows: WindowProcesses | null;
  private readonly logRoutes: LogRoutes;
  private readonly dreys = new DreyRoutes(() => {
    this.stay.saw(1);
    this.update.came();
  });
  private readonly update: UpdateWait;
  private readonly lockWriter: LockWriter;
  private control: ControlServer | null = null;
  private port = 0;
  private readonly startedAt = new Date().toISOString();
  private mark: ProcessMark | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private ticking = false;
  private closing: Promise<ShutdownReply> | null = null;
  /** The parts being taken out: a shutdown lets them end first. */
  private ending: Promise<void> = Promise.resolve();

  private constructor(
    private readonly opts: ServiceHostOptions,
    private readonly token: string,
  ) {
    this.logFiles = new DailyLogFiles(opts.home, new NodeLogFileSystem());
    this.serviceLog = new ServiceLog({ sink: opts.logSink ?? this.logFiles, ...(opts.stdout === undefined ? {} : { mirror: opts.stdout }) });
    this.stay = new ServiceStay({ idleMs: opts.idleMs, ...(opts.now === undefined ? {} : { now: opts.now }), ...staySpans(opts) });
    this.settings = new AppliedSettings({
      config: opts.config,
      log: (message, level) => this.log('service', message, level),
      setLogLevel: (level) => this.serviceLog.setThreshold(level),
      ...(opts.idleFromSettings === true ? { setIdleMs: (ms: number) => this.stay.setIdleMs(ms) } : {}),
      ...(opts.applyAutostart === undefined ? {} : { applyAutostart: opts.applyAutostart }),
    });
    this.windows = opts.spawnWindow === undefined ? null : new WindowProcesses({ spawn: opts.spawnWindow, log: (m, l) => this.log('window', m, l) });
    this.update = new UpdateWait({ dreys: () => this.dreyClients(), alive: processAlive, ...(opts.now === undefined ? {} : { now: opts.now }), changed: (waiting) => {
      this.log('service', waiting ? 'an update of Drey is being installed: the service goes on and waits for the new Drey' : 'the wait for the update of Drey is over');
      this.windows?.pause(waiting);
    } });
    this.logRoutes = new LogRoutes(this.serviceLog);
    this.lockWriter = new LockWriter(opts.home, (message) => this.log('service', message, 'error'));
    const contexts = new PartContexts({
      home: opts.home,
      settings: opts.config,
      setPreferences: async (patch) => void (await this.changeSettings(patch)),
      runtimeUsers: opts.runtimeUsers ?? new RuntimeUsers(opts.home),
      token,
      vault: opts.vaultPath,
      build: opts.build,
      log: (component, message, level) => this.log(component, message, level),
      mayWork: () => this.settings.mode === 'background' || this.dreyClients() > 0 || this.update.waiting,
      changed: () => void this.refreshLock(),
      restart: () => this.restart(),
    });
    this.parts = new ServiceParts({
      context: (part) => contexts.of(part),
      log: (message, level) => this.log('service', message, level),
      ...(opts.partLimits === undefined ? {} : { limits: opts.partLimits }),
    });
  }

  /** The parts, the control port, the lock, in that order: who reads the lock finds everything up. */
  static async start(opts: ServiceHostOptions): Promise<ServiceHost> {
    await fsp.mkdir(opts.home, { recursive: true });
    const host = new ServiceHost(opts, await serviceTokenOf(opts.config));
    await host.boot();
    return host;
  }

  log(component: LogComponent, message: string, level: LogLevel = 'info'): void {
    this.serviceLog.log(component, message, level);
  }

  private async boot(): Promise<void> {
    this.log('service', `starting (pid ${process.pid}, build ${this.opts.build})${this.opts.vaultPath === null ? '' : ` for ${this.opts.vaultPath}`}`);
    const homeOwner = await rememberedOwner(this.opts.config, this.opts.parts.filter((part) => partProblem(part, []) === null));
    await this.parts.start(this.opts.parts, this.opts.unloadedParts, homeOwner);
    await this.settings.apply();
    this.control = new ControlServer(() => this.token, this.routes(), (message) => this.log('service', message, 'error'));
    this.port = await this.control.listen();
    this.mark = await processMark(process.pid, machineProc);
    await this.refreshLock();
    this.log('service', `up: control 127.0.0.1:${this.port}, ${listening(this.parts.rows())}${modeText(this.settings.mode)}`);
    this.windows?.sync(this.settings.prefs.trayIcon);
    this.stay.saw(this.dreyClients());
    this.ticker = setInterval(() => void this.tick(), this.opts.tickMs ?? 5_000).unref();
    await this.parts.ready();
  }

  private routes(): ConstructorParameters<typeof ControlServer>[1] {
    return [
      new StatusRoutes({ build: this.opts.build, status: () => Promise.resolve(this.status()) }),
      this.logRoutes,
      this.dreys,
      new LifecycleRoutes({ shutdown: (r) => this.shutdown(r), restart: () => this.restart(), updateComes: (installer) => this.update.announce(installer), log: (m) => this.log('service', m) }),
      new SettingsRoutes({ change: (raw) => this.changeSettings(raw) }),
      new ComponentRoutes((component, action) => this.act(component, action)),
      new PartRoutes({ views: () => this.parts.views(), choose: (id, entry, confirmed) => this.parts.choose(id, entry, confirmed), end: (id) => this.endPart(id) }),
      new WindowRoutes(this.windows ?? NO_WINDOWS),
    ];
  }

  private async changeSettings(raw: unknown): Promise<{ readonly mode: string; readonly autostart: boolean; readonly error?: string }> {
    const entries = prefEntriesOf(raw);
    if (entries.length > 0) {
      await this.opts.config.setMany(entries);
    }
    await this.settings.apply(true);
    await this.parts.preferencesChanged();
    await this.refreshLock();
    const { mode, autostart, autostartError } = this.settings;
    return { mode, autostart, ...(autostartError === null ? {} : { error: autostartError }) };
  }

  /** The lock says what the answer says: who asked may read it next. */
  private async act(component: string, action: ComponentAction): Promise<ComponentReply | null> {
    const reply = await this.parts.control(component, action);
    await this.refreshLock();
    return reply;
  }

  /** The Dreys here: those connected to the shell, or an older one that is connected to a part only. */
  private dreyClients(): number {
    return Math.max(this.dreys.count, this.parts.dreyClients());
  }

  private liveness(): ServiceLiveness {
    return { dreyClients: this.dreyClients(), heldBy: this.parts.heldBy() };
  }

  private async tick(): Promise<void> {
    if (this.closing !== null || this.ticking) {
      return;
    }
    this.ticking = true;
    try {
      await this.look();
    } catch (error) {
      this.log('service', `the look at the service failed: ${String(error)}`, 'error');
    } finally {
      this.ticking = false;
    }
  }

  /** The regular look at the clients, the parts and the settings. */
  async look(): Promise<void> {
    await this.settings.apply();
    await this.refreshLock();
    await this.parts.tick();
    this.windows?.sync(this.settings.prefs.trayIcon);
    const state = this.liveness();
    const waits = this.update.waiting || this.parts.waitForDrey();
    const reason = this.stay.leaveReason(this.settings.mode, waits ? { ...state, dreyClients: 1 } : state);
    if (reason !== null) {
      this.log('service', reason);
      void this.shutdown({ handover: false });
    }
  }

  status(): ServiceStatus {
    const state = this.liveness();
    return {
      pid: process.pid,
      build: this.opts.build,
      startedAt: this.startedAt,
      vaultPath: this.opts.vaultPath ?? '',
      components: this.parts.rows(),
      notStarted: this.parts.notStarted(),
      parts: this.parts.standings(this.opts.partFiles),
      sleep: serviceSleepVerdict(state),
      dreyClients: state.dreyClients,
      waitsForDrey: this.parts.waitForDrey(),
      mode: this.settings.mode,
      settings: this.settings.prefs,
      logFolder: this.logFiles.folder,
      trayRunning: this.windows?.trayRunning ?? false,
    };
  }

  private async refreshLock(): Promise<void> {
    if (this.control === null || this.closing !== null) {
      return;
    }
    await this.lockWriter.write({
      version: SERVICE_LOCK_VERSION,
      pid: process.pid,
      build: this.opts.build,
      startedAt: this.startedAt,
      ...(this.mark === null ? {} : { mark: this.mark }),
      home: this.opts.home,
      vaultPath: this.opts.vaultPath ?? '',
      port: this.port,
      token: this.token,
      mode: this.settings.mode,
      components: this.parts.rows(),
      parts: this.parts.ids(),
      partSessions: this.parts.sessions(),
    });
  }

  /** One part ends, its work first, and the service goes on without it. Null for a part that is not there. */
  async endPart(id: string): Promise<ShutdownReply | null> {
    if (!this.parts.ids().includes(id)) {
      return null;
    }
    if (this.closing !== null || this.parts.ids().length === 1) {
      return { ok: false, error: this.closing === null ? `${id} is the only part: stop the service` : 'the service is leaving' };
    }
    this.log('service', `the part "${id}" ends: its plugin is switched off or removed`);
    this.opts.partEnded?.(id);
    const over = this.parts.end(id);
    this.ending = Promise.all([this.ending, over]).then(() => undefined);
    await over;
    await this.settings.partsChanged();
    await this.refreshLock();
    return { ok: true };
  }

  /** The atomic restart (req-165): the running work is handed over, the successor starts once this service has let go. */
  restart(): Promise<ShutdownReply> {
    return this.shutdown({ handover: true, successor: true, reason: 'restart' });
  }

  /**
   * Leaves. `handover` (a newer build, req-51, or a restart): the parts hand their work over; one that refuses keeps
   * the service, which serves on. Otherwise the parts end their work first.
   */
  shutdown(request: { readonly handover: boolean; readonly successor?: boolean; readonly reason?: HandoverReason | null }): Promise<ShutdownReply> {
    if (this.closing !== null) {
      return this.closing;
    }
    const closing = this.letGo(request.handover, request.reason ?? null);
    this.closing = closing.then(async (reply) => {
      if (!reply.ok) {
        this.closing = null;
        await this.refreshLock(); // what the parts changed meanwhile was not written
        return reply;
      }
      await this.close(request.successor === true);
      return reply;
    });
    return this.closing;
  }

  private async letGo(handover: boolean, reason: HandoverReason | null): Promise<ShutdownReply> {
    await this.ending;
    if (!handover) {
      await this.parts.endWork();
      return { ok: true };
    }
    const reply = await this.parts.handOver(reason);
    if (!reply.ok) {
      this.log('service', `handover deferred: ${reply.error}`, 'warn');
      return reply;
    }
    this.log('service', 'handed the runs over — leaving');
    return { ok: true };
  }

  private async close(successor: boolean): Promise<void> {
    if (this.ticker !== null) {
      clearInterval(this.ticker);
    }
    this.windows?.stopAll();
    await this.parts.stop();
    // A refresh started before the shutdown must not recreate the lock after it is removed (D-88).
    await this.lockWriter.close();
    await removeServiceLock(this.opts.home, process.pid).catch(() => undefined);
    if (successor && this.opts.respawn !== undefined) {
      try {
        this.opts.respawn();
        this.log('service', 'restarting: the successor is starting');
      } catch (error) {
        this.log('service', `the successor could not be started: ${String(error)}`, 'error');
      }
    }
    this.log('service', 'stopped');
    await this.serviceLog.flush();
    this.logRoutes.closeAll();
    this.dreys.closeAll();
    this.control?.close();
    setTimeout(() => this.opts.exit(0), 50).unref?.();
  }
}
