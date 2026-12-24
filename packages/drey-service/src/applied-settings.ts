import { SERVICE_PREF_DEFAULTS, type ServicePrefs } from '../../../shared/service-settings';
import type { ServicePartSettings } from '../../../shared/plugin-api/service-part';
import type { LogThreshold } from './service-log';
import { ServiceSettingsReader } from './service-settings-reader';
import type { ServiceMode } from './service-status';

export interface AppliedSettingsDeps {
  readonly config: ServicePartSettings;
  readonly log: (message: string, level?: 'info' | 'warn') => void;
  readonly setLogLevel: (level: LogThreshold) => void;
  /** A new idle span; absent when the start fixed it. */
  readonly setIdleMs?: (ms: number) => void;
  /** Applies start with Windows. */
  readonly applyAutostart?: (on: boolean) => Promise<void>;
}

/** Settings → Background service as it is in force: the mode, start with Windows, the log level, the idle span. */
export class AppliedSettings {
  prefs: ServicePrefs = SERVICE_PREF_DEFAULTS;
  mode: ServiceMode = 'with-drey';
  private autostartApplied: boolean | null = null;
  /** Why start with Windows is not as the owner wants it; null when it is. */
  autostartError: string | null = null;
  /** The wish Windows refused last: the look every few seconds does not repeat it. */
  private autostartFailed: boolean | null = null;
  private readonly reader: ServiceSettingsReader;

  constructor(private readonly deps: AppliedSettingsDeps) {
    this.reader = new ServiceSettingsReader(() => deps.config);
  }

  get autostart(): boolean {
    return this.autostartApplied === true;
  }

  /** `asked`: the owner changed something, so a start with Windows that failed before is tried again. */
  async apply(asked = false): Promise<void> {
    this.prefs = await this.reader.read();
    const mode: ServiceMode = this.prefs.enabled ? 'background' : 'with-drey';
    if (mode !== this.mode) {
      this.deps.log(mode === 'background' ? 'the background service is on: it outlives Drey' : 'the background service is off: it ends with Drey');
      this.mode = mode;
    }
    this.deps.setLogLevel(this.prefs.logLevel);
    this.deps.setIdleMs?.(this.prefs.idleMinutes * 60_000);
    const autostart = this.prefs.enabled && this.prefs.autostart;
    if (asked || autostart !== this.autostartFailed) {
      await this.applyAutostart(autostart);
    }
  }

  /** The service runs with other parts than before: the start with Windows names them, so it is written again. */
  async partsChanged(): Promise<void> {
    this.autostartApplied = this.autostartApplied === true ? null : this.autostartApplied;
    await this.apply(true);
  }

  private async applyAutostart(on: boolean): Promise<void> {
    this.autostartError = null;
    this.autostartFailed = null;
    if (on === this.autostartApplied) {
      return;
    }
    try {
      await this.deps.applyAutostart?.(on);
      this.autostartApplied = on;
      this.deps.log(`start with Windows: ${on ? 'on' : 'off'}`);
    } catch (error) {
      this.autostartFailed = on;
      this.autostartError = `start with Windows could not be ${on ? 'registered' : 'removed'}: ${String(error)}`;
      this.deps.log(this.autostartError, 'warn');
    }
  }
}
