import { prefEntriesOf } from '../../packages/drey-service/src/shell-keys';
import type { ServiceLock } from '../../packages/drey-service/src/service-lock';
import { SERVICE_PREF_KEYS, servicePrefsOf, type ServicePrefs, type ServicePrefsReply } from '../../shared/service-settings';
import { callService } from './service-calls';
import type { ServiceHome } from './service-home';
import { messageOf, type Log } from './service-types';

export interface ServicePreferencesDeps {
  readonly home: ServiceHome;
  /** Start with Windows, while no service runs that would switch it itself. */
  readonly autostart: (on: boolean) => Promise<void>;
  readonly log: Log;
}

type Entries = readonly (readonly [string, unknown])[];
type Stored = Readonly<Record<string, unknown>>;
/** What came of a change: why it was not stored, and why Windows did not take the start of a stored one. */
type Taken = { readonly error: string | null; readonly autostart: string | null };

const DONE: Taken = { error: null, autostart: null };

/** The preferences a running service itself changes too (the tray, `--autostart`): it is ahead of a plugin's copy. */
const SERVICE_WRITES: readonly string[] = [SERVICE_PREF_KEYS.enabled, SERVICE_PREF_KEYS.autostart];

/**
 * The owner's preferences for the service (Settings, Drey Service). They have one place, the service's settings file.
 * The running service writes it; without one Drey does, and no service can start meanwhile.
 */
export class ServicePreferences {
  /** The changes that are not over yet. */
  private readonly changes = new Set<Promise<unknown>>();
  /** Drey ends and has waited for them once. */
  private givenUp = false;

  constructor(private readonly deps: ServicePreferencesDeps) {}

  /** As the file holds them now. Rejects while the file cannot be read. */
  async read(): Promise<ServicePrefs> {
    const stored = await this.stored();
    return servicePrefsOf((key) => stored[key]);
  }

  /** Stores what is valid in the change; answers what holds after it, and why the change does not. */
  async write(change: unknown): Promise<ServicePrefsReply> {
    const entries = prefEntriesOf(change);
    const { error, autostart } = entries.length === 0 ? DONE : await this.store(() => entries);
    return { prefs: await this.read(), error: error ?? autostart };
  }

  /** Drey ends: whether every change was over within `waitMs`. Only the first call waits. */
  async finish(waitMs: number): Promise<boolean> {
    if (this.changes.size === 0) {
      return true;
    }
    if (this.givenUp) {
      return false;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), waitMs)));
    const over = await Promise.race([Promise.allSettled([...this.changes]).then(() => true), late]);
    clearTimeout(timer);
    this.givenUp = !over;
    return over;
  }

  /**
   * Values a plugin kept before; true once the service's settings hold them for good, so that the plugin can forget its
   * own. An older Drey gave them to the service at each start, so without a running service the plugin's copy is the
   * owner's last choice. A running one may have changed two of them since.
   */
  async take(values: Readonly<Record<string, unknown>>): Promise<boolean> {
    const { error } = await this.store((stored, running) => {
      const own = Object.fromEntries(Object.entries(values).filter(([key]) => !(running && SERVICE_WRITES.includes(key) && stored[key] !== undefined)));
      const change = Object.fromEntries(Object.entries(SERVICE_PREF_KEYS).filter(([, key]) => own[key] !== undefined).map(([field, key]) => [field, own[key]]));
      return prefEntriesOf(change).filter(([key, value]) => stored[key] !== value);
    });
    return error === null;
  }

  private async store(entriesFor: (stored: Stored, running: boolean) => Entries): Promise<Taken> {
    const change = this.change(entriesFor);
    this.changes.add(change);
    try {
      const taken = await change;
      if (taken.error !== null) {
        this.deps.log(`a preference was not stored: ${taken.error}`, 'warn');
      }
      if (taken.autostart !== null) {
        this.deps.log(`start with Windows was not switched: ${taken.autostart}`, 'warn');
      }
      return taken;
    } finally {
      this.changes.delete(change);
    }
  }

  private async change(entriesFor: (stored: Stored, running: boolean) => Entries): Promise<Taken> {
    let autostart: boolean | null = null;
    const done = await this.deps.home.change({
      running: async (service) => this.tell(service, entriesFor(await this.stored(), true)),
      stopped: async (): Promise<Taken> => {
        const entries = entriesFor(await this.stored(), false);
        if (entries.length > 0) {
          await this.deps.home.settings().setMany(entries);
        }
        const switched = entries.find(([key]) => key === SERVICE_PREF_KEYS.autostart);
        autostart = switched === undefined ? null : switched[1] === true;
        return DONE;
      },
    });
    if (done === null) {
      return { error: 'Drey Service is starting, or it hangs, and did not answer in time', autostart: null };
    }
    return autostart === null ? done : { ...done, autostart: await this.deps.autostart(autostart).then(() => null, messageOf) };
  }

  /** The running service stores the change itself; an older one may leave some of it out. */
  private async tell(service: ServiceLock, entries: Entries): Promise<Taken> {
    if (entries.length === 0) {
      return DONE;
    }
    const fields = Object.entries(SERVICE_PREF_KEYS).flatMap(([field, key]) => entries.filter(([one]) => one === key).map(([, value]) => [field, value]));
    const reply = await callService(service, '/settings', Object.fromEntries(fields));
    if (!reply.ok) {
      return { error: reply.error, autostart: null };
    }
    const after = await this.stored();
    const stored = entries.every(([key, value]) => after[key] === value);
    const switched = entries.some(([key]) => key === SERVICE_PREF_KEYS.autostart);
    return {
      error: stored ? null : 'the running Drey Service is of an older version and does not know this setting',
      autostart: stored && switched && reply.error !== '' ? reply.error : null,
    };
  }

  private stored(): Promise<Stored> {
    return this.deps.home.settings().all();
  }
}
