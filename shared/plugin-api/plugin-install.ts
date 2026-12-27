/** `ctx.plugins` (SDK 1.264, ADR-0197): the answers about an installed plugin package. */

export type PluginInstallFailure =
  | 'not-a-zip'
  | 'no-manifest'
  | 'invalid-manifest'
  | 'api-version'
  | 'missing-entry'
  | 'builtin-collision'
  | 'unsafe-entry'
  | 'too-large'
  | 'io';

/** The answer to `ctx.plugins.install`. */
export type PluginInstallAnswer =
  | {
      /** It is on the disk and runs from the next start. */
      readonly status: 'installed';
      readonly id: string;
      readonly name: string;
      readonly version: string;
      /** The version that was there, null for a new plugin. */
      readonly replaced: string | null;
    }
  /** The user did not press *Install*. */
  | { readonly status: 'refused' }
  /** Drey does not take the package, or could not put it in place. `message` is a sentence for the user. */
  | { readonly status: 'failed'; readonly reason: PluginInstallFailure; readonly message: string };

/** A plugin the user installed. */
export interface InstalledPlugin {
  readonly name: string;
  /** The version on the disk. */
  readonly version: string;
  /** The version that runs now; null when none does. */
  readonly running: string | null;
  /** It was installed or updated since Drey started. */
  readonly restartWaiting: boolean;
}
