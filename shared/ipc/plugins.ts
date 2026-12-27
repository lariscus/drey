/**
 * IPC contract, plugin part: the discovery report, the two generic
 * plugin channels (ADR-0044) and local plugin packages
 * (`shared/ipc-api.ts` is the barrel).
 */
import type { PluginInstallFailure } from '../plugin-api/plugin-install';
import type { PluginDescriptorForRenderer, PluginIpcEventPayload } from '../plugin-api/plugin-ipc';

/**
 * Result of `installPluginPackage`. `status: 'error'` carries a
 * ready-to-show message plus a machine-readable reason; the installer never
 * throws across the bridge.
 */
export type PluginInstallResult =
  | {
      readonly status: 'installed';
      readonly pluginId: string;
      readonly pluginName: string;
      /** True when a previous user install of the same id was replaced (its config.json is kept). */
      readonly upgraded: boolean;
    }
  | {
      readonly status: 'error';
      readonly reason: PluginInstallFailure;
      readonly message: string;
    };

/** A discovered plugin as Settings lists it. */
export interface PluginListing extends PluginDescriptorForRenderer {
  /** Set for a plugin of the development folder (`DREY_EXTRA_PLUGIN_DIR`). */
  readonly development?: {
    readonly folder: string;
    /** It stands in for the plugin of the same id that Drey ships. */
    readonly replacesBuiltin: boolean;
  };
}

/** What a plugin has in Drey Service. */
export type PluginInService = { readonly pluginId: string } & (
  | {
      /** The plugin is on in this Drey, or was when Drey started. */
      readonly state: 'runs';
      /** The pieces of its work that run now. */
      readonly work: number;
      /** The same in the plugin's words. */
      readonly words: string | null;
    }
  /** The plugin is switched off, and its part goes on: another Drey uses it, the owner kept it, or it has not ended. */
  | { readonly state: 'used' | 'kept' | 'left' }
);

/** Result of `uninstallPlugin`. */
export type PluginUninstallResult =
  | { readonly status: 'removed'; readonly pluginId: string }
  | {
      readonly status: 'error';
      readonly reason: 'builtin' | 'not-found' | 'io';
      readonly message: string;
    };

/** The plugin host as the renderer sees it. */
export interface PluginsIpc {
  // --- Plugin host (ADR-0044) ---------------------------------------------
  //
  // The renderer never talks to a plugin's IPC channels directly: it sees
  // the discovery report plus two generic primitives, and the plugin host
  // services build everything else on top.

  /** Every discovered plugin with its status (for the Settings → Plugins pane). */
  listPlugins(): Promise<PluginListing[]>;

  /** What the plugins run in Drey Service now, also those that are switched off. */
  pluginsInService(): Promise<readonly PluginInService[]>;

  /** Invokes `method` on `pluginId`'s registered main-process handler. */
  invokePlugin(pluginId: string, method: string, payload?: unknown): Promise<unknown>;

  /**
   * Local plugin packages. `pickPluginPackage` opens the native
   * .zip dialog (null when cancelled); `installPluginPackage` validates and
   * installs the path that was picked, once and no other; `uninstallPlugin` removes a user-installed id.
   * All three apply on the next start — the UI offers `relaunchApp`.
   */
  pickPluginPackage(): Promise<string | null>;
  installPluginPackage(zipPath: string): Promise<PluginInstallResult>;
  uninstallPlugin(pluginId: string): Promise<PluginUninstallResult>;
  /** Whether a plugin was installed or removed since Drey started, by the user or on a plugin's request. */
  isPluginChangePending(): Promise<boolean>;
  relaunchApp(): Promise<void>;

  /**
   * Subscribes to the single plugin event push. `pluginOnEvent` receives
   * every plugin's events; the renderer plugin host fans them out by
   * `pluginId`. Returns an unsubscribe.
   */
  onPluginEvent(listener: (event: PluginIpcEventPayload) => void): () => void;
}
