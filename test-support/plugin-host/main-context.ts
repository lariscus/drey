/** A `ctx` for the specs of a plugin's main side. */
import { i18n } from '../../shared/i18n';
import type { MainPluginContext, PluginManifest } from '../../shared/plugin-api';
import { memorySettings, strictHost, type HostParts, type Registration } from './strict-host';

export interface FakeMainHost {
  /** What `activate` gets. */
  readonly ctx: MainPluginContext;
  /** Calls a method the plugin registered with `ctx.ipc.handle`, as its window does. */
  invoke(method: string, payload?: unknown, windowId?: number): Promise<unknown>;
  /** What the plugin sent with `emit` and `emitTo`, in order; `windowId` only for the latter. */
  readonly emitted: readonly { readonly event: string; readonly data: unknown; readonly windowId?: number }[];
  /** The registrations and subscriptions that stand (`tools.register`, `save.onNoteSaved`, `vault.onChanged`, ...). */
  readonly registered: readonly Registration[];
  /** The plugin's `config.json`. */
  readonly settings: Map<string, unknown>;
  /** Another program holds `config.json` (`true`) or lets it go: a `get` then answers `undefined` and a `set` rejects. */
  holdSettings(held: boolean): void;
  readonly logged: readonly string[];
}

export function fakeManifest(over: Partial<PluginManifest> = {}): PluginManifest {
  return { id: 'fake', name: 'Fake', version: '1.0.0', apiVersion: 1, ...over };
}

/**
 * The fake answers `ipc`, `config`, `log`, `i18n` and the manifest itself and takes every registration. Everything else,
 * the vault and the model above all, comes from `given`: what a plugin does with it is what the spec is about.
 */
export function fakeMainContext(given: HostParts<MainPluginContext> = {}): FakeMainHost {
  const handlers = new Map<string, (payload: unknown, windowId: number) => unknown>();
  const emitted: { event: string; data: unknown; windowId?: number }[] = [];
  const registered: Registration[] = [];
  const settings = new Map<string, unknown>();
  const file = memorySettings(settings);
  const logged: string[] = [];
  const manifest = given.manifest === undefined ? fakeManifest() : fakeManifest(given.manifest);
  const own: HostParts<MainPluginContext> = {
    pluginId: manifest.id,
    app: { appVersion: '0.0.0' },
    config: file.settings,
    i18n,
    ipc: {
      handle: (method, fn) => {
        if (!handlers.has(method)) handlers.set(method, fn); // as the host: the first one stays
      },
      emit: (event, data) => void emitted.push({ event, data }),
      emitTo: (windowId, event, data) => void emitted.push({ event, data, windowId }),
    },
    log: (message) => void logged.push(message),
  };
  return {
    ctx: strictHost<MainPluginContext>(own, { ...given, manifest }, registered),
    invoke: async (method, payload, windowId = 1) => {
      const handler = handlers.get(method);
      if (handler === undefined) throw new Error(`the plugin does not handle "${method}"`);
      return handler(payload, windowId);
    },
    emitted,
    registered,
    settings,
    holdSettings: file.hold,
    logged,
  };
}
