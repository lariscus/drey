/**
 * The settings of Drey Service (req-165, board 8c) and the status the
 * Settings page draws from: pure types and parsing, shared by Drey's main
 * process, the service itself and the renderer's Settings → Background
 * service page.
 *
 * Every value is a key of the service's settings file, its one place. The
 * running service writes it; while none runs, Drey does.
 */

import type { ServiceSettingsRow } from './plugin-api/service-view';

export type ServiceLogLevel = 'quiet' | 'normal' | 'detailed';

export const SERVICE_LOG_LEVELS: readonly ServiceLogLevel[] = ['quiet', 'normal', 'detailed'];

export interface ServicePrefs {
  /** `service.enabled`: the service outlives Drey. */
  readonly enabled: boolean;
  /** `service.autostart`: starts with Windows (only meaningful while `enabled`). */
  readonly autostart: boolean;
  /** `service.idleMinutes`: how long nothing holds the service before it leaves. */
  readonly idleMinutes: number;
  /** `service.trayIcon`: the taskbar icon is shown. */
  readonly trayIcon: boolean;
  /** `service.load.heavySeats`: heavy tasks at once. */
  readonly heavySeats: number;
  /** `service.load.lowPriority`: heavy tasks run behind everything else. */
  readonly lowPriority: boolean;
  /** `service.load.quietHours`: `22:00 – 07:00`, or empty for none. */
  readonly quietHours: string;
  /** `service.logLevel`. */
  readonly logLevel: ServiceLogLevel;
}

/** The answer to a change: what holds now, and why the change was not stored or start with Windows not switched (null when all is done). */
export interface ServicePrefsReply {
  readonly prefs: ServicePrefs;
  readonly error: string | null;
}

export const SERVICE_PREF_DEFAULTS: ServicePrefs = {
  enabled: false,
  autostart: false,
  idleMinutes: 15,
  trayIcon: true,
  heavySeats: 2,
  lowPriority: true,
  quietHours: '',
  logLevel: 'normal',
};

/** The config key of every preference. */
export const SERVICE_PREF_KEYS: Readonly<Record<keyof ServicePrefs, string>> = {
  enabled: 'service.enabled',
  autostart: 'service.autostart',
  idleMinutes: 'service.idleMinutes',
  trayIcon: 'service.trayIcon',
  heavySeats: 'service.load.heavySeats',
  lowPriority: 'service.load.lowPriority',
  quietHours: 'service.load.quietHours',
  logLevel: 'service.logLevel',
};

export const IDLE_MINUTES_MAX = 24 * 60;
export const HEAVY_SEATS_MAX = 16;

/** A whole number in `[min, max]`, or null (not a number, a fraction, out of range). */
export function wholeNumberIn(value: unknown, min: number, max: number): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value.trim()) : value;
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

const CLOCK = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/**
 * A quiet-hours span as the board writes it, `22:00 – 07:00` (a hyphen or
 * an en dash between the times is accepted, hours may omit the leading
 * zero). The empty string means no span. Anything else is null.
 */
export function parseQuietHours(text: unknown): string | null {
  if (typeof text !== 'string') {
    return null;
  }
  const trimmed = text.trim();
  if (trimmed === '') {
    return '';
  }
  const parts = trimmed.split(/\s*[–-]\s*/);
  if (parts.length !== 2) {
    return null;
  }
  const times = parts.map((part) => CLOCK.exec(part.trim()));
  if (times.some((m) => m === null)) {
    return null;
  }
  const clock = (m: RegExpExecArray): string => `${m[1].padStart(2, '0')}:${m[2]}`;
  const [from, to] = times as [RegExpExecArray, RegExpExecArray];
  return clock(from) === clock(to) ? null : `${clock(from)} – ${clock(to)}`;
}

/** The preferences out of a key reader (the plugin config), every missing or malformed value its default. */
export function servicePrefsOf(read: (key: string) => unknown): ServicePrefs {
  const bool = (key: keyof ServicePrefs): boolean => {
    const value = read(SERVICE_PREF_KEYS[key]);
    return typeof value === 'boolean' ? value : (SERVICE_PREF_DEFAULTS[key] as boolean);
  };
  const quiet = parseQuietHours(read(SERVICE_PREF_KEYS.quietHours));
  const level = read(SERVICE_PREF_KEYS.logLevel);
  const enabled = bool('enabled');
  return {
    enabled,
    autostart: enabled && bool('autostart'),
    idleMinutes: wholeNumberIn(read(SERVICE_PREF_KEYS.idleMinutes), 1, IDLE_MINUTES_MAX) ?? SERVICE_PREF_DEFAULTS.idleMinutes,
    trayIcon: bool('trayIcon'),
    heavySeats: wholeNumberIn(read(SERVICE_PREF_KEYS.heavySeats), 1, HEAVY_SEATS_MAX) ?? SERVICE_PREF_DEFAULTS.heavySeats,
    lowPriority: bool('lowPriority'),
    quietHours: quiet ?? SERVICE_PREF_DEFAULTS.quietHours,
    logLevel: SERVICE_LOG_LEVELS.includes(level as ServiceLogLevel) ? (level as ServiceLogLevel) : SERVICE_PREF_DEFAULTS.logLevel,
  };
}

/**
 * A change request from the page, validated field by field: only known
 * fields with a valid value survive, anything else is dropped (the page
 * repaints from the stored values). Switching the service off also
 * switches start with Windows off, as the service itself reads it.
 */
export function servicePatchOf(raw: unknown): Partial<ServicePrefs> {
  const p = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const out: { -readonly [K in keyof ServicePrefs]?: ServicePrefs[K] } = {};
  for (const key of ['enabled', 'autostart', 'trayIcon', 'lowPriority'] as const) {
    if (typeof p[key] === 'boolean') {
      out[key] = p[key];
    }
  }
  const idle = wholeNumberIn(p['idleMinutes'], 1, IDLE_MINUTES_MAX);
  if (idle !== null) {
    out.idleMinutes = idle;
  }
  const seats = wholeNumberIn(p['heavySeats'], 1, HEAVY_SEATS_MAX);
  if (seats !== null) {
    out.heavySeats = seats;
  }
  const quiet = 'quietHours' in p ? parseQuietHours(p['quietHours']) : null;
  if (quiet !== null) {
    out.quietHours = quiet;
  }
  if (SERVICE_LOG_LEVELS.includes(p['logLevel'] as ServiceLogLevel)) {
    out.logLevel = p['logLevel'] as ServiceLogLevel;
  }
  if (out.enabled === false) {
    out.autostart = false;
  }
  return out;
}

/** A component's state as the service's lock records it. */
export type ServiceComponentState = 'starting' | 'running' | 'sleeping' | 'stopped' | 'failed' | 'external';

export const SERVICE_COMPONENT_STATES: readonly ServiceComponentState[] = ['starting', 'running', 'sleeping', 'stopped', 'failed', 'external'];

/** One component of a part of the service; a part that did not start is one row under its own name. */
export interface ServiceComponentStatus {
  readonly name: string;
  readonly state: ServiceComponentState;
  /** One line for the owner: where it listens, why it failed. */
  readonly detail: string | null;
  /** The row its part wants, in the part's words; null: none. Absent: the part does not say, the component goes by its name. */
  readonly row?: (ServiceSettingsRow & { readonly label: string }) | null;
}

/** The running service, or `running: false`. */
export interface ServiceStatusReply {
  readonly running: boolean;
  /** Whether this Drey has a part that runs in the service; without one there is nothing to start it for. */
  readonly hasParts: boolean;
  /** The service home (`~/.drey-engine`): where `service.log` lives. */
  readonly home: string;
  /** The folder of the per-component log files (`<home>/logs`, req-165); empty while unknown. */
  readonly logFolder: string;
  /** ISO time the service process started; null while it is not running. */
  readonly startedAt: string | null;
  /** The runs a quit would end (starting, running, stopping). */
  readonly liveRuns: number;
  /** Why the running service, an older one, did not hand over to this Drey's; null when it is this Drey's own. */
  readonly deferred: string | null;
  /** Why a part of this Drey is not connected to the service; null when none failed. */
  readonly unconnected: string | null;
  /** What keeps the service running after Drey, in the words of its parts; null when none says it. */
  readonly stays: string | null;
  readonly components: readonly ServiceComponentStatus[];
}

export const SERVICE_STOPPED: ServiceStatusReply = {
  running: false,
  hasParts: false,
  home: '',
  logFolder: '',
  startedAt: null,
  liveRuns: 0,
  deferred: null,
  unconnected: null,
  stays: null,
  components: [],
};

/** A component action the page can ask for. */
export type ServiceAction = 'restart' | 'stop' | 'start';

/** The status item's buttons: the service's actions, and opening its window (req-165). */
export type StatusAction = ServiceAction | 'open';

export type ServiceControlRequest =
  | { readonly target: 'service'; readonly action: ServiceAction }
  | { readonly target: 'component'; readonly name: string; readonly action: ServiceAction }
  /** *Open Drey Service…*: the service opens its window (req-165). */
  | { readonly target: 'window'; readonly action: 'open' };

export type ServiceControlReply = { readonly ok: true } | { readonly ok: false; readonly error: string };

/** What the page asked for, or null when it is not one of the calls that exist. */
export function serviceControlRequestOf(raw: unknown): ServiceControlRequest | null {
  const { target, name, action } = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if (target === 'window') {
    return action === 'open' ? { target, action } : null;
  }
  if (action !== 'restart' && action !== 'stop' && action !== 'start') {
    return null;
  }
  if (target === 'component') {
    return typeof name === 'string' && /^[a-z][a-z0-9-]*$/.test(name) ? { target, name, action } : null;
  }
  return target === 'service' ? { target, action } : null;
}
