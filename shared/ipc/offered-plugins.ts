/** IPC contract, the publisher's own plugins that Drey offers (ADR-0233). The window names a plugin by its id and nothing else. */

export interface OfferedPlugin {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** The version on the list, and the bytes of its package. */
  readonly version: string;
  readonly size: number;
  /** What lies in the folder of the plugins now; it runs from the next start on. */
  readonly installed: { readonly version: string; readonly offByDefault: boolean } | null;
  /** What a press does; null when there is nothing to do, or the list cannot be reached. */
  readonly act: 'install' | 'update' | null;
  /** Why a press would lead to nothing; null when it would not. */
  readonly blocked: { readonly newerDrey: boolean; readonly reason: string } | null;
  /** Installed, updated or removed since Drey started. */
  readonly waits: boolean;
}

/** The installation that runs. */
export interface OfferedPluginRun {
  readonly id: string;
  /** While it is `installing` it can no longer be stopped. */
  readonly phase: 'downloading' | 'installing';
  /** The bytes that are here; null until the first ones are. */
  readonly loaded: number | null;
}

export interface OfferedPluginsView {
  readonly plugins: readonly OfferedPlugin[];
  readonly run: OfferedPluginRun | null;
  /** The last installation that failed, until the next press. */
  readonly failed: { readonly id: string; readonly message: string } | null;
}

export interface OfferedPluginsIpc {
  /** What is known without asking anybody. */
  getOfferedPlugins(): Promise<OfferedPluginsView>;
  /** Reads the list anew; the answer comes over `onOfferedPluginsChanged`. */
  lookForOfferedPlugins(): Promise<void>;
  /** Installs or updates a plugin of the list; refuses any other id. Its course comes over `onOfferedPluginsChanged`. */
  installOfferedPlugin(id: string): Promise<void>;
  cancelOfferedPlugin(): Promise<void>;
  onOfferedPluginsChanged(listener: (view: OfferedPluginsView) => void): () => void;
}
