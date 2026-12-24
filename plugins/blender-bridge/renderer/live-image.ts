// i18n: catalog
/**
 * *Live image* (board open point 2): off by default; while on, the picture
 * is refreshed every `liveSeconds` while the Blender panel is mounted and
 * Drey has focus.
 */
import { DEFAULT_BRIDGE_SETTINGS, normalizeBridgeSettings } from '../shared/settings';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';

export class LiveImage {
  private enabled = false;
  private mounted = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly api: DreyPluginApi,
    private readonly refresh: () => Promise<void>,
  ) {}

  get on(): boolean {
    return this.enabled;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  toggle(): void {
    this.enabled = !this.enabled;
    this.listeners.forEach((l) => l());
    this.sync();
  }

  setMounted(mounted: boolean): void {
    this.mounted = mounted;
    this.sync();
  }

  dispose(): void {
    this.mounted = false;
    this.sync();
  }

  private sync(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.enabled && this.mounted) {
      void this.schedule();
    }
  }

  private async schedule(): Promise<void> {
    const raw = await this.api.settings.get<number>('liveSeconds').catch(() => undefined);
    const seconds = normalizeBridgeSettings({ liveSeconds: raw }).liveSeconds || DEFAULT_BRIDGE_SETTINGS.liveSeconds;
    if (!(this.enabled && this.mounted) || this.timer !== null) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      const next = (): void => this.sync();
      if (document.hasFocus()) {
        void this.refresh().catch(() => undefined).finally(next);
      } else {
        next();
      }
    }, seconds * 1000);
  }
}
