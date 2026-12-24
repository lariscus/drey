import { promises as fsp } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AppUpdater } from 'electron-updater';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getVersion: () => '0.6.0', quit: () => undefined, isPackaged: true },
  dialog: { showMessageBox: () => Promise.resolve({ response: 2 }) },
  shell: { openExternal: () => Promise.resolve() },
}));

import { DEFAULT_APP_CONFIG } from '../../shared/app-config';
import type { AppConfigStore } from '../app-config';
import { linuxUpdaterClass, runsFromAppImage } from './linux-install';
import { UpdateService, type UpdaterHandle } from './update-service';

/** The release a check finds, without a network. */
class Release {
  readonly isUseMultipleRangeRequest = false;
  setRequestHeaders(): void {}
  getLatestVersion(): Promise<object> {
    return Promise.resolve({ version: '0.7.0', files: [], path: '', sha512: '', releaseDate: '2026-12-22' });
  }
}

const same = (p: string): string => p;

describe('a Linux install and its updater (the real electron-updater classes)', () => {
  let userData = '';
  let inherited: string | undefined;

  beforeEach(async () => {
    userData = await fsp.mkdtemp(path.join(os.tmpdir(), 'drey-updater-'));
    inherited = process.env['APPIMAGE'];
    delete process.env['APPIMAGE'];
  });

  afterEach(async () => {
    if (inherited !== undefined) {
      process.env['APPIMAGE'] = inherited;
    }
    await fsp.rm(userData, { recursive: true, force: true });
  });

  it('a .deb install hears of a new release', async () => {
    const adapter = { version: '0.6.0', name: 'drey', isPackaged: true, appUpdateConfigPath: '', userDataPath: userData, baseCachePath: userData, whenReady: () => Promise.resolve(), relaunch: () => undefined, quit: () => undefined, onQuit: () => undefined };
    const Updater = linuxUpdaterClass(runsFromAppImage({}, '/opt/Drey/drey', same)) as unknown as new (options: null, app: object) => AppUpdater;
    const updater = new Updater(null, adapter);
    updater.setFeedURL({ provider: 'custom', updateProvider: Release } as never);
    const service = new UpdateService({
      getMainWindow: () => null,
      quitThen: () => undefined,
      appConfig: { get: () => DEFAULT_APP_CONFIG, patch: () => DEFAULT_APP_CONFIG, onChange: () => () => undefined } as unknown as AppConfigStore,
      createUpdater: () => updater as unknown as UpdaterHandle,
      notifyOnly: () => true,
      pluginsStoppedBy: () => Promise.resolve([]),
    });
    await service.checkManually();
    expect(service.status().error).toBe(null);
    expect(service.status()).toMatchObject({ phase: 'available', availableVersion: '0.7.0' });
  });

  it('is an AppImage only when it runs from the mount the variables name', () => {
    const env = { APPIMAGE: '/home/me/Other.AppImage', APPDIR: '/tmp/.mount_OtherX' };
    expect(runsFromAppImage(env, '/tmp/.mount_OtherX/drey', same)).toBe(true);
    expect(runsFromAppImage(env, '/opt/Drey/drey', same)).toBe(false);
    expect(runsFromAppImage(env, '/tmp/.mount_OtherX2/drey', same)).toBe(false);
    expect(runsFromAppImage({ APPIMAGE: env.APPIMAGE }, '/opt/Drey/drey', same)).toBe(false);
    expect(runsFromAppImage({}, '/opt/Drey/drey', same)).toBe(false);
  });
});
