import type { ReleaseSource } from './release-lookup';

/**
 * The slice of `NsisUpdater` the service drives — a structural seam so
 * specs can hand in a fake without electron-updater's machinery, and the folder of the
 * owner's own versions can stand in its place (`electron/own-versions/`).
 */
export interface UpdaterHandle extends ReleaseSource {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: { info: (m: string) => void; warn: (m: string) => void; error: (m: string) => void } | null;
  on(event: 'download-progress', listener: (progress: { percent: number }) => void): unknown;
  on(event: 'update-downloaded', listener: (info: { version: string }) => void): unknown;
  on(event: 'error', listener: (err: Error) => void): unknown;
  downloadUpdate(): Promise<unknown>;
  /** Runs when Drey ends, which waits for it. */
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void | Promise<void>;
}
