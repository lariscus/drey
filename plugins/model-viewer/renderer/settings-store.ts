/**
 * The plugin's settings in the renderer (req-637): read once, kept current,
 * written field by field. Open tabs and the file openers listen for
 * changes, so a new unit or info-card list applies without a restart.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { DEFAULT_SETTINGS, SETTING_KEYS, normalizeSettings, type ModelViewerSettings } from '../shared/settings';

type Listener = (settings: ModelViewerSettings) => void;

export class SettingsStore {
  private current: ModelViewerSettings = DEFAULT_SETTINGS;
  private readonly listeners = new Set<Listener>();
  readonly ready: Promise<void>;

  constructor(private readonly api: DreyPluginApi) {
    this.ready = this.load();
  }

  get value(): ModelViewerSettings {
    return this.current;
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async set<K extends keyof ModelViewerSettings>(key: K, value: ModelViewerSettings[K]): Promise<void> {
    this.current = normalizeSettings({ ...this.current, [key]: value });
    for (const listener of this.listeners) {
      listener(this.current);
    }
    await this.api.settings.set(SETTING_KEYS[key], this.current[key]);
  }

  private async load(): Promise<void> {
    const keys = Object.keys(SETTING_KEYS) as (keyof ModelViewerSettings)[];
    const values = await Promise.all(keys.map((key) => this.api.settings.get<unknown>(SETTING_KEYS[key]).catch(() => undefined)));
    const raw: Partial<Record<keyof ModelViewerSettings, unknown>> = {};
    keys.forEach((key, index) => {
      if (values[index] !== undefined) {
        raw[key] = values[index];
      }
    });
    this.current = normalizeSettings(raw);
    for (const listener of this.listeners) {
      listener(this.current);
    }
  }
}
