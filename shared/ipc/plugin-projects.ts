/** IPC contract, *New plugin…*: the project of a new plugin in a workspace of its own (ADR-0197). */

/** What the dialog shows for a name. */
export interface NewPluginLook {
  /** The workspace folder it gets. */
  readonly folder: string;
  /** Why it cannot be made, as a sentence; null when it can. */
  readonly problem: string | null;
  /** The bytes that are fetched first; 0 when this computer has everything. */
  readonly download: number;
}

/** `total` 0: nothing is fetched, or all of it is here. */
export interface NewPluginProgress {
  readonly loaded: number;
  readonly total: number;
}

export type NewPluginResult =
  | { readonly status: 'made'; readonly workspaceId: string }
  /** Stopped by the user; nothing of it is left. */
  | { readonly status: 'stopped' }
  | { readonly status: 'failed'; readonly message: string };

export interface PluginProjectsIpc {
  /** `parent` null: the folder new workspaces are made in. */
  lookAtNewPlugin(name: string, parent: string | null): Promise<NewPluginLook>;
  /** Fetches what is missing, makes the project and its workspace. The caller opens it. */
  createPlugin(name: string, parent: string | null): Promise<NewPluginResult>;
  /** Ends a running `createPlugin`, which then answers `stopped`. */
  stopNewPlugin(): Promise<void>;
  onNewPluginProgress(listener: (progress: NewPluginProgress) => void): () => void;
}
