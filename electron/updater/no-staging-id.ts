import type { AppUpdater } from 'electron-updater';

/**
 * The update check names no installation: the public `requestHeaders` blank the staging id electron-updater sends
 * with it for staged rollouts, which Drey does not do. The library still writes the id to `.updaterId` in the
 * user data; no public option and no documented method stops that.
 */
export function withoutStagingId<T extends AppUpdater>(updater: T): T {
  updater.requestHeaders = { ...updater.requestHeaders, 'x-user-staging-id': '' };
  return updater;
}
