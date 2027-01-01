/**
 * What Drey Service runs (SDK 1.209). The service is a shell: one background process per service home with a lock
 * file, a log, a control port, sleep and the handover to a newer build. The work in it comes as parts, each with the
 * few calls below. A part is built into Drey ({@link ServicePart} handed over in code) or shipped by a plugin as a
 * service entry of its own, a CommonJS file that exports `servicePart`.
 *
 * The version gate is the plugins': `apiVersion` must equal `PLUGIN_API_VERSION.major`.
 *
 * What the shell promises (the limits: `packages/drey-service/src/part-calls.ts`, a spec for each):
 *
 * - Order: the parts start side by side; then the control port and the lock are up; then each part gets `ready`, and
 *   after that a `tick` every few seconds, never two at once. They stop in reverse order.
 * - Handover: every part is asked `canHandOver`, and only when all agree each is told `handOver`. Should one fail after
 *   that, all that were told get `takeBack` and the service serves on. After a handover only `stop` follows.
 * - Quit: `endWork`, then `stop`.
 * - Failure: a call that throws or rejects is logged and never keeps another part from its turn. A part that fails to
 *   start is shown as failed and tried again at the next start of the service.
 * - Limits: each call has one. After it the shell logs the part and goes on without its answer; at `stop` it exits.
 * - Idle: the service leaves once no Drey is connected and no part gives a reason in `keepsAlive`. A part whose answer
 *   fails counts as one that has a reason.
 */
import type { ServicePartView } from './service-view';
import type { AgentSkills } from './skills';
import type { WorkspaceReadRules } from './workspace-types';

/** `sleeping` rests and wakes on demand; `external` is served by another process. */
export type ServiceComponentRowState = 'starting' | 'running' | 'sleeping' | 'stopped' | 'failed' | 'external';

/** One component of a part as `service.lock`, `GET /status`, the settings page and the service window show it. */
export interface ServiceComponentRow {
  readonly state: ServiceComponentRowState;
  /** One line for the owner: why it sleeps, why it failed, where it listens. */
  readonly detail: string | null;
  /** The loopback port when it listens on one of its own. */
  readonly port?: number;
  /** The bearer token of that port, when it is not the service's. */
  readonly token?: string;
  readonly pid?: number;
  readonly build?: string;
  /** How many it serves now, where the number is worth showing. */
  readonly count?: number;
}

/** Why the shell itself hands over: a newer build asked for it, or the service restarts. */
export const SHELL_HANDOVER_REASONS = ['newer-build', 'restart'] as const;

/** Why a part's work is handed to a successor: one of the shell's own, or a word between a part and who asks. */
export type HandoverReason = string;

/** A reason from the wire: one lower-case word, hyphens allowed; null for anything else (an older client sends none). */
export function parseHandoverReason(value: unknown): HandoverReason | null {
  return typeof value === 'string' && /^[a-z][a-z-]{0,39}$/.test(value) ? value : null;
}

export type ServiceReply = { readonly ok: true } | { readonly ok: false; readonly error: string };

export const COMPONENT_ACTIONS = ['start', 'stop', 'restart'] as const;
export type ComponentAction = (typeof COMPONENT_ACTIONS)[number];

/** The answer to a component action; `record` is the component's row after it, where the part has one to give. */
export type ComponentReply = { readonly ok: true; readonly record?: ServiceComponentRow } | { readonly ok: false; readonly error: string };

/** A part's own section of the service's settings. What the part names in `secrets` is kept in memory only, whoever sets it. */
export interface ServicePartSettings {
  get<T>(key: string): Promise<T | undefined>;
  /** Every key of the section, a copy. */
  all(): Promise<Readonly<Record<string, unknown>>>;
  set<T>(key: string, value: T): Promise<void>;
  /** Several keys in one write: a reader sees all of them or none. */
  setMany(entries: readonly (readonly [string, unknown])[]): Promise<void>;
  delete(key: string): Promise<void>;
  /** Whether this process has been given one of the part's own `secrets`. */
  secretsReceived(): boolean;
}

/** The rules one vault answers to; `source` is the name its folder has in them (`main`: the main folder). */
export interface NotesRight {
  readonly source: string;
  readonly pia: WorkspaceReadRules;
}

/** What a reader may read. To be handed on whole to what decides or reads: a part does not judge by its fields. */
export interface NotesAccess {
  /** By vault id, as this reader reads them. */
  readonly vaults: Readonly<Record<string, NotesRight>>;
  /** The same as the owner set them, where they differ for this reader. */
  readonly privateRights?: Readonly<Record<string, NotesRight>>;
  readonly readsPrivate?: true;
  /** The patterns of files nobody reads, by vault id. */
  readonly neverRead?: Readonly<Record<string, readonly { readonly deny: readonly unknown[]; readonly at?: string; readonly within?: string }[]>>;
  /** SDK 1.226 (ADR-0152): the folders that hold text from others, by vault id. They close nothing; a read there is remembered. */
  readonly foreign?: Readonly<Record<string, NotesRight>>;
  /** Folders that must not be moved, by vault id. */
  readonly unmovable?: Readonly<Record<string, readonly string[]>>;
  /** What counts for a vault that `vaults` does not name; absent: it is not gated. */
  readonly unnamed?: NotesRight;
}

/** Who asks over folders: `agent`, a model without the owner's trust; `owner`, his paired device (*Private* is open to him). */
export type NotesFolderReader = 'agent' | 'owner';

/** A folder of a workspace: `folder` inside the source at `root` ('' = the whole source); `real` and `leadsTo`: where links lead. */
export interface NotesFolder {
  readonly workspace: string;
  readonly root: string;
  readonly real?: string;
  readonly folder: string;
  readonly leadsTo?: readonly string[];
}

/** What a reader without a workspace of its own may read of the folders of all workspaces, their lists added up. */
export interface NotesFolders {
  /** Closed to the reader, with everything inside, each by the workspace named. For an agent the conversation records are among them: all while a folder is *Private* or may be, else those of a workspace that cannot be checked now. */
  readonly closed: readonly NotesFolder[];
  /** Folders with a mark of their own: who cannot write the lists must not move them. */
  readonly marked: readonly NotesFolder[];
  /** The patterns of files nobody reads, by the folder they are written for; they hold in a folder inside it and around it too. */
  readonly neverRead: readonly { readonly workspace: string; readonly root: string; readonly real?: string; readonly patterns: readonly string[] }[];
  /** The workspaces whose lists could not be read, and why: their folders are closed. */
  readonly unread: readonly { readonly id: string; readonly name: string; readonly reason?: string; readonly marks: boolean; readonly neverRead: boolean; readonly folders: readonly string[] }[];
  /** The first workspace with a *Private* folder, or one that may have it: what conversations were told must not reach an agent. */
  readonly privateIn?: string;
}

/** Notes, by Drey's one read point (ADR-0141). */
export interface ServicePartNotes {
  /**
   * What a reader may read, from the access lists as they are now: ask at every read, keep nothing. `mayReadPrivate`
   * is the owner's switch of the connection that reads (`readsPrivate`), false for every other reader. Undefined: there
   * is no workspace and no gate. Rejects when Drey has not sent the lists yet or they
   * cannot be read, and then nothing may be read.
   */
  access(mayReadPrivate: boolean): Promise<NotesAccess | undefined>;
  /** The same for a reader that no workspace speaks for (ADR-0130): an `agent`, or something shown on a paired device. Rejects as {@link access} does. */
  folders(reader: NotesFolderReader): Promise<NotesFolders>;
  /**
   * What the owner's paired device may read of his notes: *Private* is open to him, *Deny* is not. By the lists as Drey
   * sent them last, whatever the workspace file says since (ADR-0141). Undefined and rejects as {@link access} does.
   */
  device(): Promise<NotesAccess | undefined>;
}

export type ServiceLogLevelName = 'debug' | 'info' | 'warn' | 'error';

/** What the shell gives a part. */
export interface ServicePartContext {
  /** The folder the part keeps its data in. The shell has made it. */
  readonly dataFolder: string;
  readonly settings: ServicePartSettings;
  /** One line of the service's log; `component` is one of the part's `componentNames`, any other name is written as the part's id. */
  readonly log: (component: string, message: string, level?: ServiceLogLevelName) => void;
  /** The folder of the files the part ships with; null for a part built into Drey that names none. */
  readonly shippedFiles: string | null;
  readonly notes: ServicePartNotes;
  /** SDK 1.299 (ADR-0235): the owner's skills for an agent, read and judged by the service itself, also while Drey is closed. */
  readonly skills: AgentSkills;
  /** The bearer token Drey reads from `service.lock`: for a port the part opens for Drey. */
  readonly token: string;
  /** The vault the service was started for; never null for a part with `needsVault`. */
  readonly vault: string | null;
  /** The stamp of the running build. */
  readonly build: string;
  /** Whether work may start by itself now: the background service is on, or a Drey is there. */
  readonly mayWork: () => boolean;
  /** A component changed its state: the shell writes `service.lock` again. */
  readonly changed: () => void;
  /** Hands everything over to a fresh service of the same build. */
  readonly restart: () => Promise<ServiceReply>;
  /**
   * SDK 1.240. A process the part started, and that outlives the service, runs from these files until it ends: no update and no
   * cleaning takes their versions away before. `files` names everything it runs from: its program (`process.execPath`
   * when that is the service's own) and every script.
   *
   * Ask right after its start, and again when the part meets such a process at a later start of the service: the process
   * belongs to the Drey that asked last with these files. Asked again, other files are added and the same ones are noted once. False: the
   * files lie where an update replaces them (the service runs from Drey's own folder), one of them or the process is
   * gone, or it could not be noted. This call keeps nothing then, and the part does without such a process. Never rejects.
   *
   * The process writes nothing into the folder it runs from: a version is never changed. When that Drey is uninstalled,
   * it is ended if its program lies in the service's `runtime` folder. A part that needs this names `requires.sdk` 1.240
   * in its manifest.
   */
  readonly keepFiles: (pid: number, files: readonly string[]) => Promise<boolean>;
}

/**
 * Where the service window asks for the sessions of a part, a loopback API behind a bearer token:
 *
 * - `GET /status?view=window`: `{ runs }`, a `ServiceSession` for each;
 * - `GET /events`: server-sent events, `line` with `{ runId, event }`; any other says that a session or the view changed;
 * - `GET /stream/<id>`, `GET /instruction/<id>`, `GET /attach/<id>`: one session's events so far, what it was told, and
 *   the command that opens it in a terminal;
 * - `POST /send`, `/interrupt`, `/resume`, `/stop` with `{ runId }`: the actions on it.
 */
export interface ServicePartSessions {
  /** Null while no session can run. */
  endpoint(): { readonly port: number; readonly token: string } | null;
}

/** A part that has started. */
export interface RunningServicePart {
  /** The rows of the part's components, in display order; a name that is not in `componentNames` is left out. */
  components(): Readonly<Record<string, ServiceComponentRow>>;
  /** Why the background service must stay for this part, or null while it may leave. */
  keepsAlive(): { readonly reason: string } | null;
  /**
   * SDK 1.298. True while the part has work that a Drey which vanished comes back for. A service that follows Drey out
   * stays that long after a Drey that did not quit, and its work with it. Nothing new starts meanwhile (`mayWork`).
   */
  waitsForDrey?(): boolean;
  /**
   * Whether the running work can be handed over now. Changes nothing. A refusal keeps the service, which serves on and
   * is asked again later. Without it the part is always able to.
   */
  canHandOver?(): Promise<ServiceReply>;
  /** Leaves the running work to a successor. A refusal here is a failure: the parts told so far get {@link takeBack}. */
  handOver(reason: HandoverReason | null): Promise<ServiceReply>;
  /** The handover did not come about: take the work up again now, whatever `mayWork` says. Also told when nothing was handed over. */
  takeBack?(): Promise<void>;
  /**
   * Ends the running work, before {@link stop}, when it is not handed over: the owner quits the service, or it follows
   * Drey out. Work that is handed over and that nobody has taken up counts as running.
   */
  endWork?(): Promise<void>;
  /** Closes ports and files. The work has been handed over or ended by then. */
  stop(): Promise<void>;
  /** The service can be reached now: take up what a predecessor left. */
  ready?(): Promise<void>;
  /** The shell's look every few seconds. */
  tick?(): Promise<void>;
  /** The owner's preferences for the service changed; whoever changed them gets the answer after this. */
  preferencesChanged?(): Promise<void>;
  /** An action on one of the part's components; without it every action is refused. */
  control?(component: string, action: ComponentAction): Promise<ComponentReply>;
  /** The Dreys connected to a port of this part. The shell counts those connected to it; this is for a Drey older than that. */
  dreyClients?(): number;
  readonly sessions?: ServicePartSessions;
  /** What the window, the icon's menu and the settings show of the part, in its own words. Changes nothing. */
  view?(): Promise<ServicePartView>;
  /**
   * The owner chose an entry of `ServicePartView.menu`, by its id. The shell has looked it up in the part's view first: it
   * is there, and one with `confirm` was asked and confirmed. Whether it is possible now is the part's to say, also for
   * an entry that was not enabled: refuse it with the reason.
   */
  choose?(entry: string): Promise<ServiceReply>;
}

/** A secret among the settings: the whole value of `key`, or only its field `field`. */
export interface SecretSetting {
  readonly key: string;
  readonly field?: string;
}

/** A part as Drey or a plugin hands it over. */
export interface ServicePart {
  /** Lower-case letters, digits and hyphens, a letter first, at most 64 characters; unique in the service. */
  readonly id: string;
  readonly apiVersion: number;
  /** The names of its components, lower-case letters only and unique in the service: in the lock, the status and the log. */
  readonly componentNames: readonly string[];
  /**
   * The files it ships with beside its code. A change in one of the `stamped` folders (below `folder`) is a new build
   * and brings the handover, like a change of the code.
   */
  readonly shipped?: { readonly folder: string; readonly stamped: readonly string[] };
  /** The settings that are kept in memory only, never in the file: Drey hands them over again at every connection. */
  readonly secrets?: readonly SecretSetting[];
  /** The service does not start without a vault. */
  readonly needsVault?: true;
  /**
   * Only for the part that is older than the contract: its data folder is the service home itself and its settings
   * carry no prefix, since both lie on the owners' disks that way. One part of a service may, and the
   * home remembers its id: another one that asks for it does not start, whichever came first and also while the owner
   * is not there. The plugin says the same in `PluginServicePart.ownsHome`.
   */
  readonly ownsHome?: true;
  /**
   * A part that fails here, or takes longer than the shell's limit, does not stop the service: the shell and the other
   * parts run on, the part is shown as failed with its reason, and the next start of the service tries it again. A
   * start that ends after the limit is told {@link RunningServicePart.handOver} and `stop`, never `endWork`: what a
   * predecessor left running stays for the next start.
   */
  start(context: ServicePartContext): Promise<RunningServicePart>;
}
