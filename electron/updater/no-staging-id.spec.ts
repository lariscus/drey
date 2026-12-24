import { promises as fsp } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { HttpExecutor } from 'builder-util-runtime';
import { NsisUpdater } from 'electron-updater';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { withoutStagingId } from './no-staging-id';

/** Notes the headers of every request and sends none. */
class Recorder extends HttpExecutor<never> {
  readonly headers: Record<string, unknown>[] = [];

  createRequest(options: Parameters<HttpExecutor<never>['createRequest']>[0]): never {
    this.headers.push({ ...(options.headers as Record<string, unknown>) });
    throw new Error('no network in a spec');
  }
}

describe('the update check names no installation (the real electron-updater class)', () => {
  let userData = '';

  beforeEach(async () => {
    userData = await fsp.mkdtemp(path.join(os.tmpdir(), 'drey-updater-id-'));
  });

  afterEach(async () => {
    await fsp.rm(userData, { recursive: true, force: true });
  });

  it('sends no staging id', async () => {
    const adapter = { version: '0.6.0', name: 'drey', isPackaged: true, appUpdateConfigPath: '', userDataPath: userData, baseCachePath: userData, whenReady: () => Promise.resolve(), relaunch: () => undefined, quit: () => undefined, onQuit: () => undefined };
    const Updater = NsisUpdater as unknown as new (options: null, app: object) => NsisUpdater;
    const updater = new Updater(null, adapter);
    const executor = new Recorder();
    Object.assign(updater, { httpExecutor: executor });
    updater.logger = null;
    withoutStagingId(updater);
    updater.setFeedURL({ provider: 'generic', url: 'http://127.0.0.1:1/' });

    await expect(updater.checkForUpdates()).rejects.toThrow('no network in a spec');

    expect(executor.headers.length).toBeGreaterThan(0);
    for (const headers of executor.headers) {
      expect(headers['x-user-staging-id']).toBe('');
    }
  });
});
