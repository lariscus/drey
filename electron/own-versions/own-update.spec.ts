import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const state = { shown: [] as Array<{ title: string; message: string; detail: string; buttons: string[] }>, answers: [] as number[] };
  const showMessageBox = (options: (typeof state.shown)[number]): Promise<{ response: number }> => {
    state.shown.push(options);
    return Promise.resolve({ response: state.answers.shift() ?? 1 });
  };
  return { ...state, showMessageBox };
});
vi.mock('electron', () => ({
  app: { getVersion: () => '0.10.0-rc.1', getPath: () => '' },
  dialog: { showMessageBox: mocks.showMessageBox },
  shell: {},
  safeStorage: {},
  BrowserWindow: { getAllWindows: () => [] },
}));
vi.mock('electron-updater', () => ({ NsisUpdater: class {} }));

import { DEFAULT_APP_CONFIG, type AppConfig, type UpdatesConfig } from '../../shared/app-config';
import { VersionBench } from '../../test-support/own-versions';
import type { AppConfigStore } from '../app-config';
import { UpdateService, type UpdaterHandle } from '../updater/update-service';
import { OwnVersionSource } from './own-version-source';
import type { RunningWork } from './version-words';

let bench: VersionBench;
let work: RunningWork;
let relaunched = 0;
let quits: Array<{ step: () => void; next: string | null }>;
let askedGitHub = 0;
const [INSTALL, , SKIP] = [0, 1, 2];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 25, 14, 20), toFake: ['Date'] });
  bench = new VersionBench();
  bench.installPlugin('1.1.0-rc.1');
  work = { agents: 0, agentsStay: false, answers: 0, programs: [] };
  [mocks.shown.length, mocks.answers.length, relaunched, quits, askedGitHub] = [0, 0, 0, [], 0];
});
afterEach(() => {
  bench.dispose();
  vi.useRealTimers();
});

function drey(updates: Partial<UpdatesConfig> = {}): { service: UpdateService; config: AppConfig; choose: (channel: UpdatesConfig['channel']) => void } {
  const config: AppConfig = { ...DEFAULT_APP_CONFIG, updates: { ...DEFAULT_APP_CONFIG.updates, channel: 'own', ...updates } };
  const listeners: Array<() => void> = [];
  const patch = (change: Partial<AppConfig>): void => {
    Object.assign(config, change);
    listeners.forEach((listener) => listener());
  };
  const github = { on: () => undefined, checkForUpdates: () => ((askedGitHub += 1), Promise.resolve(null)) };
  const { versions } = bench.drives();
  const own = new OwnVersionSource({ versions, folder: () => bench.folder, putAside: 'C:\\put-aside', work: () => Promise.resolve(work), relaunch: () => (relaunched += 1), log: () => undefined });
  const service = new UpdateService({
    getMainWindow: () => null,
    quitThen: (step, next) => quits.push({ step, next }),
    appConfig: { get: () => config, patch, onChange: (listener: () => void) => listeners.push(listener) } as unknown as AppConfigStore,
    pluginsStoppedBy: () => Promise.resolve([]),
    createUpdater: () => github as unknown as UpdaterHandle,
    notifyOnly: () => false,
    own,
  });
  return { service, config, choose: (channel) => patch({ updates: { ...config.updates, channel } }) };
}

/** Runs what waits behind the notice. */
const noticeShown = (count = 1): Promise<void> => vi.waitFor(() => expect(mocks.shown).toHaveLength(count));

describe('*My versions*', () => {
  it('asks once, with what is in the version and what ends, and GitHub nothing', async () => {
    bench.make({ drey: '0.10.0-rc.2', crew: '1.1.0-rc.2' }, { title: 'Comment on a plan', ticket: 'T-0412', madeAt: new Date(2026, 11, 25, 14, 12).toISOString(), part: { changes: 'comments in the margin' } });
    work = { agents: 1, agentsStay: false, answers: 1, programs: ['A program is running in the terminal. It ends when Drey closes.'] };
    await drey().service.runStartupCheck();
    await noticeShown();
    expect(mocks.shown).toEqual([
      expect.objectContaining({
        title: 'Drey update',
        message: 'Drey 0.10.0-rc.2 is ready to install',
        detail: [
          'You made it at 14:12 from “Comment on a plan” (T-0412).',
          'Drey: comments in the margin\nCrew 1.1.0-rc.2: comments in the margin',
          'One session is running. It hands over before Drey closes and goes on in the new version.',
          'An answer is being written. It ends when Drey closes.\nA program is running in the terminal. It ends when Drey closes.',
          'You can go back to Drey 0.10.0-rc.1 at any time.',
        ].join('\n\n'),
        buttons: ['Install and restart', 'Later', 'Skip this version'],
      }),
    ]);
    expect(askedGitHub).toBe(0);
    expect(quits).toEqual([]);
  });

  it('says in Settings that the running version cannot come back when its installer is not on this computer', async () => {
    const noWayBack = async (): Promise<string | null | undefined> => (await bench.drives().versions.begin(), (await drey().service.own?.view())?.noWayBack);
    bench.setupVersion = null;
    expect(await noWayBack()).toBe('You cannot go back to Drey 0.10.0-rc.1: its installer is not on this computer.');
    bench.setupVersion = bench.drey;
    expect(await noWayBack()).toBeNull();
  });

  it('installs only on the answer, once Drey has ended; the stamp of the service goes along only for Drey alone', async () => {
    bench.make({ drey: '0.10.0-rc.2' });
    mocks.answers.push(INSTALL);
    const { service } = drey();
    await service.checkManually();
    await vi.waitFor(() => expect(quits).toHaveLength(1));
    expect(quits[0]!.next).toBe('a'.repeat(16));
    expect(await bench.home.change()).toBeNull();
    quits[0]!.step();
    await service.finishQuit();
    expect((await bench.home.change())?.to.label).toBe('Drey 0.10.0-rc.2');

    await bench.home.dropChange(); // the installer was cancelled
    bench.make({ drey: '0.10.0-rc.3', crew: '1.1.0-rc.2' });
    mocks.answers.push(INSTALL);
    await drey().service.checkManually();
    await vi.waitFor(() => expect(quits).toHaveLength(2));
    expect(quits[1]!.next).toBeNull();
  });

  it('keeps silent at the start about a skipped version and one he went back from; a look of his own finds them', async () => {
    bench.make({ crew: '1.1.0-rc.2' });
    mocks.answers.push(SKIP);
    const { service, config, choose } = drey();
    expect(await service.ownReady()).toMatchObject({ label: 'Crew 1.1.0-rc.2', skipped: false });
    await service.checkManually();
    await vi.waitFor(() => expect(config.updates.skippedVersion).toBe('Crew 1.1.0-rc.2'));
    await service.runStartupCheck();
    expect([mocks.shown.length, service.status().phase]).toEqual([1, 'available']);
    expect(await service.ownReady()).toMatchObject({ label: 'Crew 1.1.0-rc.2', skipped: true });
    choose('stable');
    expect(await service.ownReady()).toBeNull();

    await bench.home.saveState({ ...(await bench.home.state())!, left: ['crew-1.1.0-rc.2'] });
    const next = drey();
    await next.service.runStartupCheck();
    expect(mocks.shown).toHaveLength(1);
    expect(await next.service.ownReady()).toMatchObject({ skipped: true });
    await next.service.checkManually();
    await noticeShown(2);
  });

  it('says plainly when the file is not the one that was made, and offers nothing', async () => {
    const receipt = bench.make({ drey: '0.10.0-rc.2' });
    fs.appendFileSync(path.join(bench.folder, receipt.parts[0]!.file), 'more');
    const status = await drey().service.checkManually();
    expect(status.phase).toBe('error');
    expect(mocks.shown).toEqual([expect.objectContaining({ message: 'The version could not be prepared.', detail: 'Drey 0.10.0-rc.2 is not the file that was made: its checksum is another one. Nothing was changed.' })]);
  });

  it('says that there is no way back to a version whose installer is not here', async () => {
    bench.setupVersion = null;
    bench.make({ drey: '0.10.0-rc.2' });
    await drey().service.checkManually();
    await noticeShown();
    expect(mocks.shown[0]!.detail).toContain('You cannot go back to Drey 0.10.0-rc.1: its installer is not on this computer.');
  });

  it('forgets what it found when another choice is made', async () => {
    bench.make({ drey: '0.10.0-rc.2' });
    const { service, choose } = drey();
    await service.checkManually();
    await noticeShown();
    choose('stable');
    expect(service.status()).toMatchObject({ phase: 'idle', availableVersion: null, channel: 'stable' });
    await service.checkManually();
    expect(askedGitHub).toBe(1);
  });

  it('starts Drey again when the helper did not begin, and the next start says so', async () => {
    bench.make({ drey: '0.10.0-rc.2' });
    mocks.answers.push(INSTALL);
    const { service } = drey();
    await service.checkManually();
    await vi.waitFor(() => expect(quits).toHaveLength(1));
    bench.helperStarts = false;
    quits[0]!.step();
    await service.finishQuit();
    expect(relaunched).toBe(1);
    expect(await bench.drives().versions.takeProblem()).toEqual({ text: 'The installation could not be started. Nothing was changed.', partly: false });
  });
});

describe('*Go back*', () => {
  async function installed(): Promise<void> {
    const receipt = bench.make({ drey: '0.10.0-rc.2', crew: '1.1.0-rc.2' }, { ticket: 'T-0412' });
    const { versions } = bench.drives();
    await versions.prepare(receipt);
    await versions.install(receipt);
    bench.drey = '0.10.0-rc.2';
    await bench.drives().settle();
  }

  it('says what stays, what returns, which settings that are, and quits only on the answer', async () => {
    await installed();
    fs.writeFileSync(path.join(bench.userData, 'app-config.json'), JSON.stringify({ word: 'first', editor: { fontFamily: 'serif', textSize: 17 }, llm: { apiKeys: { openai: 'typed' } } }));
    const { service } = drey();
    await service.goBack();
    expect(mocks.shown).toEqual([expect.objectContaining({ message: 'Go back to Drey 0.10.0-rc.1?', buttons: ['Go back and restart', 'Cancel'] })]);
    const { detail } = mocks.shown[0]!;
    expect(detail.split('\n\n').map((part) => part.replace(/\d\d:\d\d today/g, '<then>').replace(/Dec 25, 2026, \d\d:\d\d|\d\d:\d\d(?=:)/g, '<then>'))).toEqual([
      'It ran until <then>, with Crew 1.1.0-rc.1.',
      'Stays as it is now: notes, tickets, chats and unsaved text.',
      'Goes back to <then>: settings. You changed two since then:\nEditor font, Text size\nKeys and passwords you changed go back too: API key.',
      'Your settings of now are kept in C:\\put-aside. To get one back, look it up there and set it again.',
      'T-0412 stays open. Drey 0.10.0-rc.2 stays in the folder.',
    ]);
    expect(detail).not.toContain('typed');
    expect(quits).toEqual([]);

    mocks.answers.push(INSTALL);
    await service.goBack();
    quits[0]!.step();
    await service.finishQuit();
    expect([quits[0]!.next, (await bench.home.change())?.kind]).toEqual([null, 'back']);
  });

  it('is refused in a sentence when the kept files were changed', async () => {
    await installed();
    fs.writeFileSync(path.join(bench.home.packages, 'drey-0.10.0-rc.1-setup.exe'), 'other');
    await drey().service.goBack();
    expect(mocks.shown).toEqual([expect.objectContaining({ message: 'You cannot go back to Drey 0.10.0-rc.1: its kept files are gone or changed.', buttons: ['OK'] })]);
    expect(quits).toEqual([]);
  });
});
