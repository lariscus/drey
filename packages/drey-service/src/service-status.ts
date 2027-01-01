/** What `GET /status` answers (req-164; `settings` and `logFolder` since req-165). Types only. */
import type { ServicePrefs } from '../../../shared/service-settings';
import type { ComponentRecord } from './service-lock';
import type { SleepVerdict } from './sleep';

/** `service.enabled`: background (outlives Drey) or with Drey. */
export type ServiceMode = 'background' | 'with-drey';

/** A part of the running service, for a Drey that does not have it: whose it is, and whether it has something to do. */
export interface ServicePartStanding {
  readonly id: string;
  /** The file it was loaded from, or was to be; null for one built into the service. */
  readonly entry: string | null;
  /** Its reason to keep the service; null when it has none, or did not start. */
  readonly holds: string | null;
}

export interface ServiceStatus {
  readonly pid: number;
  readonly build: string;
  readonly startedAt: string;
  readonly vaultPath: string;
  readonly components: Readonly<Record<string, ComponentRecord>>;
  /** The parts that did not start, each a failed row among the components under its own id. */
  readonly notStarted: readonly string[];
  readonly parts: readonly ServicePartStanding[];
  /** What holds the service now, or that nothing does. */
  readonly sleep: SleepVerdict;
  readonly dreyClients: number;
  /** A part has work that another Drey shows or comes back for. */
  readonly waitsForDrey: boolean;
  readonly mode: ServiceMode;
  /** Settings → Background service as the service applies it. */
  readonly settings: ServicePrefs;
  /** The folder of the per-component log files. */
  readonly logFolder: string;
  /** A tray icon process runs. */
  readonly trayRunning: boolean;
}

export type ShutdownReply = { readonly ok: true } | { readonly ok: false; readonly error: string };
