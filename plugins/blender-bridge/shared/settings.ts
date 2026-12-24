/**
 * The plugin's settings (Settings → Blender, req-638), one config file per
 * plugin, read through `normalize` so a hand-edited value never breaks it.
 */

export interface BridgeSettings {
  readonly host: string;
  readonly port: number;
  /** The Blender program for Open in Blender and headless renders; '' = look in Program Files. */
  readonly blender: string;
  /** Seconds between live images while *Live image* is on (board open point 2). */
  readonly liveSeconds: number;
}

export const LIVE_INTERVALS: readonly number[] = [5, 10, 30];

export const DEFAULT_BRIDGE_SETTINGS: BridgeSettings = { host: 'localhost', port: 9876, blender: '', liveSeconds: 5 };

export function normalizeBridgeSettings(raw: Partial<Record<keyof BridgeSettings, unknown>>): BridgeSettings {
  const host = typeof raw.host === 'string' && /^[A-Za-z0-9.:[\]-]{1,253}$/.test(raw.host.trim()) ? raw.host.trim() : DEFAULT_BRIDGE_SETTINGS.host;
  const port = typeof raw.port === 'number' && Number.isInteger(raw.port) && raw.port > 0 && raw.port < 65536 ? raw.port : DEFAULT_BRIDGE_SETTINGS.port;
  const blender = typeof raw.blender === 'string' ? raw.blender.trim() : '';
  const liveSeconds = typeof raw.liveSeconds === 'number' && LIVE_INTERVALS.includes(raw.liveSeconds) ? raw.liveSeconds : DEFAULT_BRIDGE_SETTINGS.liveSeconds;
  return { host, port, blender, liveSeconds };
}
