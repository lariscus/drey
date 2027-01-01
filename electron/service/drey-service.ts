import { DreyPresence } from '../../packages/drey-service/src/drey-presence';
import { secretsOf } from '../../packages/drey-service/src/config-secrets';
import { HomePartSettings } from '../../packages/drey-service/src/home-part-settings';
import { PartSettings } from '../../packages/drey-service/src/part-settings';
import { usablePartId } from '../../packages/drey-service/src/service-parts';
import { prefEntriesOf } from '../../packages/drey-service/src/shell-keys';
import type { ServiceLock } from '../../packages/drey-service/src/service-lock';
import type { PluginInService } from '../../shared/ipc/plugins';
import type { PluginPartCall, ServiceFollowOutcome, ServiceView } from '../../shared/plugin-api';
import { ConnectedParts } from './connected-parts';
import { PartAsks } from './part-asks';
import type { QuitWork } from './part-words';
import { callService, readService } from './service-calls';
import { PartLink } from './part-link';
import { ServiceBuild } from './service-build';
import { ServiceConnection } from './service-connection';
import { ServiceControl } from './service-control';
import { serviceOff, serviceRevivalOff } from './service-env';
import { ServiceHome, serviceHomeOf } from './service-home';
import { runtimeFoldersOf } from '../../packages/drey-service/src/runtime/runtime-folders';
import { ServiceRuntime, type ServiceRuntimeDeps } from './service-runtime';
import { ProcessLaunch, type ServiceLaunch } from './service-launch';
import { ServicePreferences } from './service-prefs';
import { ServiceLooks, ServiceRevival } from './service-revival';
import { UpdateHandover } from './update-handover';
import { ServiceStart, UP_WAIT_MS, type PreparedSettings } from './service-start';
import { LeftOnParts, type PluginsNow } from './left-on-parts';
import { endUnneededAutostart } from './unneeded-autostart';
import { errorOf, identityOf, messageOf, missingIn, type DreyServicePart, type Log, type StartOutcome } from './service-types';

/** How long a quit waits for the service to end; it ends on its own after that. */
const END_SERVICE_MS = 5_000;

export interface DreyServiceDeps {
  /** The built entry of the service. */
  readonly entry: string;
  /** Where this Drey keeps its installed plugins. */
  readonly plugins: string;
  /** Resolves once every plugin is active, so one start takes in all their parts. */
  readonly partsReady: () => Promise<void>;
  /** What the owner reads when the running service is another Drey's. */
  readonly foreign: () => string;
  /** What the owner reads when a newer Drey's service runs without a part of this one. */
  readonly newer: () => string;
  /** What the owner reads when he starts it and no part needs it yet. */
  readonly nothing: () => string;
  /** An installed Drey refuses a stand-in. */
  readonly packaged: boolean;
  /** The folder whose programs the installer of an update ends; null or absent where there is none. */
  readonly installedIn?: string | null;
  /** An update of this Drey ends no program that runs from its files. */
  readonly updateEndsNothing?: boolean;
  /** What a shipped service is copied from into its home; null or absent where it runs from Drey's build. */
  readonly runtime?: Omit<ServiceRuntimeDeps, 'home' | 'entry' | 'log' | 'leftOut'> | null;
  readonly log: Log;
  readonly home?: string;
  readonly launch?: ServiceLaunch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly upWaitMs?: number;
  readonly partLimits?: Readonly<Record<PluginPartCall, number>>;
}

/**
 * Drey's side of Drey Service (ADR-0092): it knows the parts, starts the one service of this user for them, connects
 * them, looks after the service while Drey is open and carries the owner's settings and actions to it. Without a part
 * no service starts. Closing Drey does not stop the service: it leaves on its own (`service-stay.ts`).
 */
export class DreyService {
  readonly control: ServiceControl;
  readonly preferences: ServicePreferences;
  readonly update: UpdateHandover;
  private readonly home: ServiceHome;
  private readonly build: ServiceBuild;
  private readonly parts: ConnectedParts;
  private readonly asks: PartAsks;
  private readonly starter: ServiceStart;
  private readonly revival: ServiceRevival;
  private readonly leftOn: LeftOnParts;
  private readonly presence = new DreyPresence({ lost: () => this.lost() });
  private readonly launch: ServiceLaunch;
  private readonly env: Readonly<Record<string, string | undefined>>;
  /** The process the parts are connected to. */
  private at: string | null = null;
  private closed = false;
  private takesService = false;
  private rounds: Promise<unknown> = Promise.resolve();
  /** The round that has not begun yet: a start asked for meanwhile is this one. */
  private waiting: Promise<ReadonlyMap<string, StartOutcome>> | null = null;

  constructor(private readonly deps: DreyServiceDeps) {
    const { log } = deps;
    this.env = deps.env ?? process.env;
    this.home = new ServiceHome(deps.home ?? serviceHomeOf(), log);
    this.build = new ServiceBuild(deps.entry, this.env);
    this.asks = new PartAsks(deps.partLimits);
    this.parts = new ConnectedParts(log, this.asks);
    const runtime = deps.runtime == null ? null : new ServiceRuntime({ ...deps.runtime, home: this.home.folder, entry: deps.entry, log, leftOut: (id, reason) => this.parts.notCopied(id, reason) });
    const launch = (this.launch = deps.launch ?? new ProcessLaunch(this.home.folder, deps.entry, deps.plugins, log, runtime));
    this.starter = new ServiceStart({ home: this.home, build: this.build, launch, asks: this.asks, has: (part) => this.parts.has(part), newer: deps.newer, late: (part, service) => void this.connectedLate(part, service), settings: (parts) => this.settingsOf(parts), log, ...(deps.upWaitMs === undefined ? {} : { upWaitMs: deps.upWaitMs }) });
    this.preferences = new ServicePreferences({ home: this.home, autostart: async (on) => {
        await this.settleHome();
        await launch.autostart(on, this.parts.ofService());
      }, log });
    this.control = new ServiceControl({ home: this.home, work: () => this.parts.work(), stays: () => this.parts.stays(), hasParts: () => this.parts.all().length > 0, unconnected: () => this.parts.unconnected(), start: () => this.startAll(), nothing: deps.nothing, stopping: () => this.revival.rest() });
    this.leftOn = new LeftOnParts({ home: this.home, has: (id) => this.parts.all().some(({ part }) => part.id === id), counted: () => this.presence.held, inTurn: (step) => this.inTurn(step), closed: () => this.closed, log });
    this.update = new UpdateHandover({ home: this.home, ownFolder: runtimeFoldersOf(this.home.folder).root, isSame: (service, next) => this.build.isUnchangedBy(service, next, this.parts.ofService()), installedIn: serviceOff(this.env) ? null : (deps.installedIn ?? null), endsNothing: !serviceOff(this.env) && deps.updateEndsNothing === true, inTurn: (step) => this.inTurn(step), start: () => this.startAll(), log });
    const looks = new ServiceLooks(this.home, (service) => this.parts.answer(service));
    this.revival = new ServiceRevival({
      look: () => looks.look(),
      follow: () => this.follow(),
      left: () => this.parts.all().forEach(({ connection }) => connection.left()),
      start: () => this.round().then(() => undefined),
      starting: () => this.connecting,
      gaveUp: (reason) => this.parts.all().forEach(({ connection }) => connection.gaveUp(reason)),
      log,
    });
  }

  /** Puts a part into the service from its next start on, `plugin` brings it; the second answer takes it out again. */
  register(asked: DreyServicePart, plugin: string | null = null): { readonly link: PartLink; readonly end: () => void } {
    if (!usablePartId(asked.id)) {
      throw new Error(`"${asked.id}" cannot name a part of Drey Service: small letters, digits and hyphens, a letter first, at most 64 characters`);
    }
    const { standIn: _standIn, ...real } = asked;
    const part: DreyServicePart = this.deps.packaged ? real : asked;
    const connection = new ServiceConnection();
    const link = new PartLink(part.id, this.linkHost(), connection);
    const remove = this.parts.add({ part, connection, plugin });
    const end = (): void => {
      link.end();
      remove();
      if (this.parts.ofService().length === 0) {
        this.presence.leave();
      }
    };
    return { link, end };
  }

  /**
   * Every plugin had its turn: the part of one that is switched off or removed ends, and a start with Windows that no part
   * needs any more goes, unless the part stays. A second Drey on the same data leaves both to the first.
   */
  async pluginsStarted({ ownsUserData, ...plugins }: PluginsNow & { readonly ownsUserData: boolean }): Promise<void> {
    if (!ownsUserData || serviceOff(this.env) || this.closed) {
      return;
    }
    const { pluginsUp } = plugins;
    if ((await this.leftOn.end(plugins, this.deps.upWaitMs ?? UP_WAIT_MS)) && !this.closed) {
      const live = async (): Promise<boolean> => (await this.home.live()) !== null;
      await endUnneededAutostart({ hasParts: () => this.parts.all().some(({ part }) => part.startsWithWindows !== false), pluginsUp, owner: () => this.launch.autostartOwner(), live, preferences: this.preferences, log: this.deps.log });
    }
  }

  /** What plugins run in the service now, those that are switched off included. */
  async pluginsInService(): Promise<readonly PluginInService[]> {
    const service = serviceOff(this.env) ? null : await this.home.live();
    return service === null ? [] : [...(await this.parts.ofPlugins(service)), ...(await this.leftOn.list())];
  }

  /** A start the owner or a plugin asked for, of every part. Rejects with the first failure. */
  startAll(): Promise<'ready' | 'nothing'> {
    this.revival.resume();
    return this.round();
  }

  /** Resolves once every part has its service or knows that there is none. */
  async settled(): Promise<void> {
    await Promise.all(this.parts.all().map(({ connection }) => connection.settled()));
  }

  /** The work a quit decides about; a service still being connected is waited for, up to `waitMs`. */
  async workAtQuit(waitMs: number): Promise<QuitWork> {
    if (this.connecting && (await this.home.live()) !== null) {
      await Promise.race([this.settled(), new Promise((resolve) => setTimeout(resolve, waitMs).unref())]);
    }
    const work = await this.parts.workAtQuit();
    return this.connecting ? { ...work, sure: false } : work;
  }

  endWork(): Promise<void> {
    return this.parts.endWork();
  }

  /** After {@link workAtQuit} found nothing. */
  endIdle(): Promise<void> {
    return this.parts.endIdle();
  }

  /** Switches the service to outlive Drey, for a quit that waits `waitMs` at most; the answer is why that is not stored. */
  async keepOn(waitMs: number): Promise<string | null> {
    const kept = this.preferences.write({ enabled: true }).then(({ error }) => error, messageOf);
    return (await this.preferences.finish(waitMs)) ? kept : 'Drey Service did not take the change in time';
  }

  get logFolder(): string {
    return this.home.logFolder;
  }

  /** The service ends with this Drey, at {@link close}; another Drey that uses it, or comes back for work in it, keeps it. */
  leaveWithDrey(): void {
    this.takesService = true;
  }

  /** Drey ends. The service ends too when that was decided, else it stays or leaves on its own. A change of the preferences that still waits has `waitMs`. */
  async close(waitMs = 0): Promise<void> {
    this.closed = true;
    this.revival.rest();
    if (this.takesService) {
      await this.endService();
    }
    this.presence.leave();
    if (!(await this.preferences.finish(waitMs))) {
      this.deps.log('Drey ended before a change of the preferences for Drey Service was stored', 'warn');
    }
  }

  private async endService(): Promise<void> {
    const service = await this.home.live();
    const status = service === null ? null : await readService<{ readonly dreyClients?: number; readonly waitsForDrey?: boolean }>(service, '/status', END_SERVICE_MS);
    if (service === null || status === null || (status.dreyClients ?? 0) > 1 || status.waitsForDrey === true) {
      return;
    }
    const { ok, error } = await callService(service, '/shutdown', {}, END_SERVICE_MS);
    this.deps.log(ok ? 'Drey Service ends with Drey: nothing of it runs' : `Drey Service was told to end with Drey: ${error}`, ok ? 'info' : 'warn');
  }

  private get connecting(): boolean {
    return this.parts.all().some(({ connection }) => connection.connecting);
  }

  private lost(): void {
    if (!serviceOff(this.env) && !serviceRevivalOff(this.env) && this.parts.ofService().length > 0) {
      this.revival.lost();
    }
  }

  private linkHost(): ConstructorParameters<typeof PartLink>[1] {
    return {
      home: this.home.folder,
      start: async (id) => {
        this.revival.resume();
        const outcome = (await this.begin()).get(id) ?? 'nothing';
        if (outcome instanceof Error) {
          throw outcome;
        }
        return outcome;
      },
      live: () => this.home.live(),
      adoptable: (id, service) => this.usable({ version: 1, home: this.home.folder, ...service }, id),
      adopted: (service) => this.arrived(service),
      handOver: async (reason, why) => {
        const service = await this.home.live();
        return service === null || this.home.handOver(service, reason, why);
      },
      lost: () => this.lost(),
      takePreferences: (values) => this.preferences.take(values),
    };
  }

  /** One start of every part; rejects with the first failure. A part left out of a service that came up is none: its own start says why. */
  private async round(): Promise<'ready' | 'nothing'> {
    const all = [...(await this.begin())];
    const up = all.some(([, outcome]) => outcome === 'ready');
    const leftOut = new Map(this.parts.leftOut());
    const failure = all.find(([id, outcome]) => outcome instanceof Error && !(up && leftOut.has(id)))?.[1];
    if (failure instanceof Error) {
      throw failure;
    }
    return up ? 'ready' : 'nothing';
  }

  /** One step between two rounds of starts. */
  private inTurn<T>(step: () => Promise<T>): Promise<T> {
    const done = this.rounds.then(step);
    this.rounds = done.catch(() => undefined);
    return done;
  }

  /** The next round of starts; each part's connection hears its own outcome. */
  private begin(): Promise<ReadonlyMap<string, StartOutcome>> {
    if (this.waiting === null) {
      const next = this.rounds.then(async () => {
        await this.deps.partsReady().finally(() => (this.waiting = null));
        return this.starts();
      });
      this.waiting = next;
      this.rounds = next.catch(() => undefined);
    }
    const round = this.waiting;
    for (const { part, connection } of this.parts.all()) {
      const own = round.then((outcomes) => {
        const outcome = outcomes.get(part.id) ?? 'nothing';
        return outcome instanceof Error ? Promise.reject(outcome) : outcome;
      });
      void connection.track(own).catch(() => undefined);
    }
    return round;
  }

  private async starts(): Promise<ReadonlyMap<string, StartOutcome>> {
    const standIns = this.parts.all().flatMap(({ part }) => (part.standIn === undefined ? [] : [{ part, view: part.standIn }]));
    const stood = await Promise.all(standIns.map(async ({ part, view }): Promise<[string, StartOutcome]> => [part.id, await this.asks.ask(part, 'connect', () => part.connect(view)).then(() => 'ready' as const, errorOf)]));
    await this.settleHome();
    const real = serviceOff(this.env) || this.update.holdsStart() ? new Map<string, StartOutcome>() : await this.starter.run(this.parts.ofService());
    if ([...real.values()].includes('ready')) {
      const service = await this.home.live();
      if (service !== null) {
        this.arrived(service);
      }
    }
    return new Map([...stood, ...real, ...this.parts.leftOut()]);
  }

  /** Whose the service's home is, looked up when every plugin is active: who registered first says nothing. */
  private async settleHome(): Promise<void> {
    this.parts.leaveOut(await this.home.homeless(this.parts.claims()));
  }

  /** The parts are connected to this service: it hears that a Drey is here. */
  private arrived(service: Pick<ServiceView, 'pid' | 'startedAt' | 'port' | 'token'>): void {
    // The last part may have left while its start ran: this Drey then has nothing in the service.
    if (!this.closed && this.parts.ofService().length > 0) {
      this.at = identityOf(service);
      this.presence.be(service);
      this.revival.followed();
    }
  }

  /** Whether a part of this Drey goes on with a service it did not start. */
  private async usable(service: ServiceLock, id: string): Promise<boolean> {
    return missingIn(service, id) === null && (await this.build.retirement(service, this.parts.ofService(), () => this.home.needed(service))) === null;
  }

  /** A part that connected after its start had given it up: it counts while the part and the service are the same. */
  private async connectedLate(part: DreyServicePart, service: ServiceLock): Promise<void> {
    const now = await this.home.live();
    const held = this.parts.all().find((one) => one.part === part);
    if (held !== undefined && now !== null && identityOf(now) === identityOf(service)) {
      held.connection.adopted();
      this.arrived(now);
    }
  }

  /** After a break, with a service running: every part finds out whether it is still its own. */
  private async follow(): Promise<void> {
    const service = await this.home.live();
    const outcomes = await this.parts.follow((part) => this.moved(part, service));
    for (const [connection, outcome] of outcomes) {
      if (outcome === 'adopted' || outcome === 'same') {
        connection.adopted();
      } else if (outcome === 'foreign') {
        connection.foreign(this.deps.foreign());
      }
    }
    if (service !== null && outcomes.some(([, outcome]) => outcome === 'adopted')) {
      this.arrived(service);
    }
  }

  /** Connects a part that does not look itself to the service that runs now. */
  private async moved(part: DreyServicePart, service: ServiceLock | null): Promise<ServiceFollowOutcome> {
    if (service === null) {
      return 'none';
    }
    if (identityOf(service) === this.at) {
      return 'same';
    }
    if (!(await this.usable(service, part.id))) {
      return 'foreign';
    }
    await part.connect(service);
    return 'adopted';
  }

  /** What a part reads and writes before the service runs: the same keys it has in it. */
  private settingsOf(parts: readonly DreyServicePart[]): (part: DreyServicePart) => PreparedSettings {
    return (part) => {
      const file = this.home.settingsBeforeStart(secretsOf(parts));
      const settings = part.ownsHome === true ? new HomePartSettings(file, part, (patch) => file.setMany(prefEntriesOf(patch))) : new PartSettings(file, part);
      return { settings, end: () => file.end() };
    };
  }
}
