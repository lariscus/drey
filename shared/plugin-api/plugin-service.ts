/**
 * `ctx.service` (SDK 1.213): a plugin puts its part into Drey Service and keeps the connection to it. The part itself,
 * what runs in the service, is a {@link ServicePart} in a file of its own; this is the side in Drey's main process.
 *
 * Drey starts, adopts, hands over, revives and stops the one service of this user. The plugin says what its part needs
 * and connects to it. Without any part there is no service: Drey starts none.
 *
 * Every call has a limit ({@link PLUGIN_PART_LIMITS_MS}). A part over it has failed at that call: a start says so for
 * this part and goes on with the others, `answers` counts as no, `work` as none. Nothing a part does keeps Drey open.
 */
import type { HandoverReason, SecretSetting, ServiceComponentRow, ServicePartSettings } from './service-part';

/** The running service as its lock file describes it. */
export interface ServiceView {
  readonly pid: number;
  readonly startedAt: string;
  readonly build: string;
  /** The vault it was started for; empty when none of its parts needs one. */
  readonly vaultPath: string;
  /** The control port of the service. */
  readonly port: number;
  /** The bearer token of the control port and of every port a part opens for Drey. */
  readonly token: string;
  /** The components of every part, with the ports they listen on. */
  readonly components: Readonly<Record<string, ServiceComponentRow>>;
  /** The parts it runs; absent for a service older than the parts. */
  readonly parts?: readonly string[];
}

/** What a part needs for a start. */
export interface ServiceStartPlan {
  /** The vault to start the service for; null when the part needs none. */
  readonly vault: string | null;
}

/**
 * What a part found after its connection broke: `same` = the service it is connected to, `adopted` = it moved to
 * another one, `foreign` = one runs that is not for this Drey, `silent` = one runs and does not answer, `none`.
 */
export type ServiceFollowOutcome = 'none' | 'silent' | 'same' | 'adopted' | 'foreign';

/** How long Drey waits for a part, in milliseconds. */
export const PLUGIN_PART_LIMITS_MS = {
  found: 10_000,
  prepare: 30_000,
  answers: 10_000,
  connect: 60_000,
  follow: 60_000,
  work: 5_000,
  waiting: 5_000,
  endWork: 60_000,
} as const;

export type PluginPartCall = keyof typeof PLUGIN_PART_LIMITS_MS;

/** A part of Drey Service as the plugin registers it. */
export interface PluginServicePart {
  /** The id of the {@link ServicePart} the entry exports: small letters, digits and hyphens, a letter first, at most 64 characters. */
  readonly id: string;
  /** The absolute path of the file that exports `servicePart`; it lies in the plugin's folder. */
  readonly entry: string;
  /**
   * The folders whose files count as the part's build, as the part itself names them. What lies in the folder of `entry`
   * counts without being named; any other file the part reads or starts has to be in one of these, or a changed one does
   * not bring a new service.
   */
  readonly stamped?: readonly string[];
  /** The settings that never lie in the file; the part names the same ones. */
  readonly secrets?: readonly SecretSetting[];
  /**
   * The part's `ServicePart.ownsHome`, said here too, so that the settings `prepare` writes lie where the part
   * reads them. One part may, and the home remembers which: the first that asks for a home nobody has used. Any other is
   * left out of the service, also while that part is not there, and its `start` rejects with the reason.
   */
  readonly ownsHome?: true;
  /**
   * With `ownsHome`: keys the part has kept in the home since before homes remembered their owner. A home without that
   * note and with settings in it goes to the part that names one of them, never to another. One that ends with a dot stands for every key that
   * begins so.
   */
  readonly homeKeys?: readonly string[];
  /** What Drey says of the part's work, in the part's words; what it does not say comes in Drey's own. */
  readonly words?: {
    /** So many pieces of its work still run: a sentence, for the question at quit. */
    work?(count: number): string;
    /** So many pieces of work wait to start: a sentence, for the same question. */
    waiting?(count: number): string;
    /** What keeps the service running after Drey: a sentence, under Settings, Drey Service. */
    stays?(): string;
  };
  /** A running service was found, before it is used or hands over to a new one. */
  found?(service: ServiceView): Promise<void>;
  /**
   * Before a start, with no service running: the last word on the settings the part begins with. Null when there is
   * nothing to start the service for yet. A rejection ends the start with its reason. The settings can be written until
   * it answers, not after.
   */
  prepare(settings: ServicePartSettings): Promise<ServiceStartPlan | null>;
  /** Whether the part can be talked to in this service; without it, whether the service answers. */
  answers?(service: ServiceView): Promise<boolean>;
  /** The service is up: connect, and hand over the settings Drey keeps. Called at every start, also for a service that ran already. */
  connect(service: ServiceView): Promise<void>;
  /** The connection to the service broke and one runs: look whether it is still this part's. */
  follow?(): Promise<ServiceFollowOutcome>;
  /** The pieces of work that end when the service ends; Drey asks before it quits. */
  work?(): Promise<number>;
  /** The pieces of work the service would start next by itself, without Drey; Drey asks about them before it quits (SDK 1.220). */
  waiting?(): Promise<number>;
  /** Ends that work, because the owner quits Drey and its service. */
  endWork?(): Promise<void>;
  /**
   * SDK 1.298. The owner quits Drey and the part has no `work`, so he was not asked: ends what this Drey has in the service
   * besides, and nothing of another Drey. Not called before an update, whose Drey comes back. Its limit is that of `endWork`.
   */
  endIdle?(): Promise<void>;
  /** SDK 1.298. False: the part has nothing to do before Drey runs, so it keeps no start of the service with Windows. */
  readonly startsWithWindows?: false;
  /** For tests, refused in an installed Drey: this program answers in place of the service. */
  readonly standIn?: ServiceView;
}

/**
 * How a part stands with the service:
 *
 * - `connecting`: a start or an adoption runs;
 * - `ready`: the part is connected;
 * - `unset`: there is nothing to start the service for;
 * - `failed`: the last start failed (`reason`), or the service broke off again and again (`gaveUp`).
 */
export interface ServiceStanding {
  readonly state: 'connecting' | 'ready' | 'unset' | 'failed';
  /** The failed start's own words; null when there are none. */
  readonly reason: string | null;
  /** Drey brought the service back until its limit and leaves it now. */
  readonly gaveUp: boolean;
}

/** The plugin's hold on the service for its part; the part leaves Drey with the plugin. */
export interface ServiceLink {
  /** The folder of the service: its lock, its settings, its log. */
  readonly home: string;
  readonly standing: ServiceStanding;
  onChanged(listener: () => void): () => void;
  /**
   * Adopts a running service, has an older one hand over, or starts one, and connects the parts. `nothing` when no
   * part has anything to start it for. Rejects with the reason of the failure. It waits until every plugin is active:
   * do not wait for it in `activate`.
   */
  start(): Promise<'ready' | 'nothing'>;
  /** The running service, or null. */
  live(): Promise<ServiceView | null>;
  /** Whether a start of this Drey would use the running service as it is. */
  adoptable(service: ServiceView): Promise<boolean>;
  /** The part moved to this service by itself. */
  adopted(service: ServiceView): void;
  /** Asks the running service to hand its work over and leave; true when it agreed, or none runs any more. `why` is for the log. */
  handOver(reason: HandoverReason, why: string): Promise<boolean>;
  /** Resolves once no start is under way, whatever came of it. */
  settled(): Promise<void>;
  /** The part's own connection to the service is gone: Drey looks what became of the service. */
  lost(): void;
  /**
   * Values of the owner's preferences for the service that a plugin kept before Drey kept them itself, by the keys of
   * `SERVICE_PREF_KEYS`. True once the service's settings hold them for good; a service that boots is waited for.
   */
  takePreferences(values: Readonly<Record<string, unknown>>): Promise<boolean>;
}

export interface PluginServiceApi {
  /** Puts the part into the service from its next start on. An id that is taken or not usable is refused with an error. */
  register(part: PluginServicePart): ServiceLink;
}
