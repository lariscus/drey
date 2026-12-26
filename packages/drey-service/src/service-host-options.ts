/** What `ServiceHost.start` takes (req-164, req-165): the home, the parts, the build, the spans and the seams. Types only. */
import type { ServicePart } from '../../../shared/plugin-api/service-part';
import type { PartLimits } from './part-calls';
import type { SharedSettings } from './part-settings';
import type { FailedPart } from './part-start';
import type { RuntimeUsers } from './runtime/runtime-users';
import type { LogSink } from './service-log';
import type { WindowSpawn } from './window-processes';

export interface ServiceHostOptions {
  readonly home: string;
  /** The vault the service is started for; null when no part needs one. */
  readonly vaultPath: string | null;
  /** The service's settings, the one store of the process (`config.json`). */
  readonly config: SharedSettings;
  /** What the service runs, started in this order. */
  readonly parts: readonly ServicePart[];
  /** The parts whose file did not load: shown as failed, like one that does not start. */
  readonly unloadedParts?: readonly FailedPart[];
  /** The file of each part that is not built in, by its id. */
  readonly partFiles?: Readonly<Record<string, string>>;
  /** A part was taken out ({@link ServiceHost.endPart}): neither the successor nor the start with Windows has it again. */
  readonly partEnded?: (id: string) => void;
  /** How long the shell waits for a part (`PART_LIMITS_MS`); a spec's are shorter. */
  readonly partLimits?: PartLimits;
  /** This build's stamp (`<builtAt>#<hash>`). */
  readonly build: string;
  /** The service's idle span at start. */
  readonly idleMs: number;
  /** `service.idleMinutes` applies live (the entry; a spec or `--idle-ms` keeps `idleMs` fixed). */
  readonly idleFromSettings?: boolean;
  /** Who runs from the runtime folder, the same object that `RuntimeCleaning` asks; without it one of the host's own, for a service that cleans nothing. */
  readonly runtimeUsers?: RuntimeUsers;
  /** Ends the process once the service has shut down; `process.exit` in the entry. */
  readonly exit: (code: number) => void;
  /** Mirrors every log line (the entry: stdout). */
  readonly stdout?: (line: string) => void;
  /** How often the host re-checks sleep and rewrites the lock; 5 s by default. */
  readonly tickMs?: number;
  /** Applies start with Windows (on = background mode and `service.autostart`); a spec leaves it out. */
  readonly applyAutostart?: (on: boolean) => Promise<void>;
  /** Starts the successor of an atomic restart (the entry: the same command again); a spec leaves it out. */
  readonly respawn?: () => void;
  /** Starts a window process (req-165); without it there is no tray and `/window/open` refuses. */
  readonly spawnWindow?: WindowSpawn;
  /** Test seams. */
  readonly now?: () => number;
  readonly logSink?: LogSink;
  readonly withDreyGraceMs?: number;
  readonly firstDreyWaitMs?: number;
}

/** The two spans of the with-Drey mode a spec may shorten (`ServiceStay`). */
export function staySpans(opts: ServiceHostOptions): { withDreyGraceMs?: number; firstDreyWaitMs?: number } {
  return {
    ...(opts.withDreyGraceMs === undefined ? {} : { withDreyGraceMs: opts.withDreyGraceMs }),
    ...(opts.firstDreyWaitMs === undefined ? {} : { firstDreyWaitMs: opts.firstDreyWaitMs }),
  };
}
