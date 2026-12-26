/** What a start of Drey does with everything that can lie on the disk: the column *Drey starts* of `docs/architecture/capabilities/updating/own-versions/states.md`. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VersionBench } from '../../test-support/own-versions';
import { statesOf } from '../../test-support/own-versions-states';
import { onlyUnreadable, versionDisk, type VersionDisk } from './version-files';

vi.mock('electron', () => ({ app: { getPath: () => '', getVersion: () => '0.0.0' }, dialog: {}, shell: {}, safeStorage: {}, BrowserWindow: { getAllWindows: () => [] } }));

const [OLD, NEW] = ['0.10.0-rc.1', '0.10.0-rc.2'];
let bench: VersionBench;
let works: boolean;
let disk: VersionDisk;

beforeEach(() => {
  bench = new VersionBench();
  bench.installPlugin('1.1.0-rc.1');
  [works, disk] = [false, versionDisk];
  vi.spyOn(Object.getPrototypeOf(bench.home) as typeof bench.home, 'helperWorks').mockImplementation(() => Promise.resolve(works));
});
afterEach(() => {
  vi.restoreAllMocks();
  bench.dispose();
});

const file = (name: string): string => path.join(bench.home.folder, name);
const damage = (name: string): void => fs.writeFileSync(file(name), '{');
const change = (name: string): void => fs.writeFileSync(path.join(bench.home.packages, name, 'main', 'index.js'), 'x');
const full = (): Promise<never> => Promise.reject(Object.assign(new Error('no space'), { code: 'ENOSPC' }));

/** Up to the end of the old Drey. */
async function handOver(): Promise<void> {
  const receipt = bench.make({ drey: NEW, crew: '1.1.0-rc.2' });
  const { versions } = bench.drives();
  await versions.begin();
  await versions.prepare(receipt);
  await versions.install(receipt);
}

async function installerRan(): Promise<void> {
  await handOver();
  bench.drey = NEW;
}

async function newer(): Promise<void> {
  await installerRan();
  await bench.drives().settle();
  await bench.drives().versions.up();
  await bench.drives().versions.begin();
}

async function backRan(): Promise<void> {
  await newer();
  bench.settings('second');
  await bench.drives().versions.goBack();
  bench.drey = OLD;
}

async function backOnFullDisk(): Promise<void> {
  await backRan();
  disk = { ...versionDisk, copy: (from, to) => (to.includes('put-aside') ? versionDisk.copy(from, to) : full()), write: (to, text) => (to.endsWith('state.json') ? full() : versionDisk.write(to, text)) };
}

interface Outcome {
  readonly settled: string;
  /** The causes of the boxes that ask; each is answered with *Start as it is*. */
  readonly asked?: readonly string[];
  /** The text of the box after the start. */
  readonly told?: string;
  readonly drey: string;
  readonly crew: string;
  readonly settings: 'first' | 'second' | 'third';
  /** Whether the version that runs counts as the one that worked; null: the notes cannot be read. */
  readonly runningWorked: boolean | null;
  readonly changeStays?: true;
  readonly reported?: true;
  readonly nothingWritten?: true;
}

const OLD_RUNS = { drey: OLD, crew: '1.1.0-rc.1', settings: 'first', runningWorked: true } as const;
const NEW_RUNS = { drey: NEW, crew: '1.1.0-rc.2', settings: 'first', runningWorked: false } as const;

const STATES: Readonly<Record<string, readonly [lay: () => Promise<void>, Outcome]>> = {
  'never-chosen': [() => Promise.resolve(), { settled: 'nothing', ...OLD_RUNS, nothingWritten: true }],
  'worked': [() => bench.drives().versions.begin(), { settled: 'nothing', ...OLD_RUNS }],
  'newer': [newer, { settled: 'nothing', ...NEW_RUNS }],
  'notes-unreadable': [async () => (await newer(), damage('state.json')), { settled: 'nothing', ...NEW_RUNS, runningWorked: null }],
  'way-back-unreadable': [async () => (await newer(), damage('way-back.json')), { settled: 'nothing', ...NEW_RUNS }],
  'install-not-begun': [handOver, { settled: 'dropped', told: 'own_versions.problem.not_installed', ...OLD_RUNS }],
  'install-underway': [async () => (await handOver(), void (works = true)), { settled: 'underway', ...OLD_RUNS, runningWorked: null, changeStays: true }],
  'install-ran': [installerRan, { settled: 'done', ...NEW_RUNS, reported: true }],
  'install-cancelled': [async () => (await handOver(), bench.home.dropChange()), { settled: 'nothing', ...OLD_RUNS }],
  'package-changed': [async () => (await installerRan(), change('crew-1.1.0-rc.2')), { settled: 'dropped', told: 'own_versions.problem.came_without', ...NEW_RUNS, crew: '1.1.0-rc.1', reported: true }],
  'back-ran': [backRan, { settled: 'done', ...OLD_RUNS, reported: true }],
  'back-package-changed': [async () => (await backRan(), change('crew-1.1.0-rc.1')), { settled: 'dropped', told: 'own_versions.problem.back_without', ...OLD_RUNS, crew: '1.1.0-rc.2', runningWorked: false, reported: true }],
  'back-ran-notes-damaged': [async () => (await backRan(), damage('state.json')), { settled: 'done', ...OLD_RUNS, reported: true }],
  'stuck': [async () => (await backRan(), fs.rmSync(path.join(bench.home.settingsOf((await bench.home.change())!.to), 'copy.json'))), { settled: 'as_it_is', asked: ['own_versions.cause.lost_settings'], ...OLD_RUNS, settings: 'second', runningWorked: false, reported: true }],
  'stuck-disk-full': [backOnFullDisk, { settled: 'as_it_is', asked: ['own_versions.cause.full'], ...OLD_RUNS, settings: 'second', runningWorked: null, changeStays: true, reported: true }],
  'stuck-then-space': [async () => (await backOnFullDisk(), await start(), void (disk = versionDisk), bench.settings('third')), { settled: 'done', ...OLD_RUNS, reported: true }],
  'change-and-notes-unreadable': [async () => (await installerRan(), damage('state.json')), { settled: 'as_it_is', asked: ['own_versions.cause.unread'], ...NEW_RUNS, crew: '1.1.0-rc.1', runningWorked: null, changeStays: true, reported: true }],
  'change-unreadable': [async () => (await installerRan(), damage('change.json')), { settled: 'as_it_is', asked: ['own_versions.cause.unread'], ...NEW_RUNS, crew: '1.1.0-rc.1', reported: true }],
};

/** Drey as `main.ts` starts it: it settles, begins when *My versions* is chosen, and is up. */
async function start(chosen = true, waits = true): Promise<{ readonly settled: string; readonly asked: readonly string[]; readonly told: string | null }> {
  const asked: string[] = [];
  const settled = await bench.drives(disk).settlement.settleOrAsk((cause) => Promise.resolve(asked.push(cause) < 9 ? 'as_it_is' : 'again'));
  if (settled === 'underway') return { settled, asked, told: null };
  const { versions } = bench.drives(disk);
  await versions.belonging();
  if (chosen) await versions.begin().catch(() => undefined); // told as `resting`
  const problem = await versions.takeProblem().catch(onlyUnreadable);
  works = waits; // the helper of a change goes on until it hears that Drey is up
  await versions.up();
  works = false;
  return { settled, asked, told: problem === false ? null : (problem?.text ?? null) };
}

const reports = (): readonly string[] => (fs.existsSync(bench.home.folder) ? fs.readdirSync(bench.home.folder).filter((name) => name === 'up.json') : []);

describe('a start of Drey', () => {
  it('is tested with every state the page names', () => {
    expect(Object.keys(STATES)).toEqual(statesOf('Drey starts'));
  });

  it.each(Object.entries(STATES))('goes on: %s', async (name, [lay, wanted]) => {
    await lay();
    reports().forEach((one) => fs.rmSync(file(one)));
    const before = ['state.json', 'change.json'].map((one) => (fs.existsSync(file(one)) ? fs.readFileSync(file(one), 'utf8') : null));
    const packages = fs.existsSync(bench.home.packages) ? fs.readdirSync(bench.home.packages) : [];
    expect(await start(name !== 'never-chosen', wanted.reported === true)).toEqual({ settled: wanted.settled, asked: wanted.asked ?? [], told: wanted.told ?? null });
    const state = await bench.drives().versions.state().catch(onlyUnreadable);
    expect({ crew: bench.pluginVersion(), settings: bench.words()[0], drey: bench.drey }).toEqual({ crew: wanted.crew, settings: wanted.settings, drey: wanted.drey });
    expect(state === false ? null : state.running.id === state.worked.id).toBe(wanted.runningWorked);
    expect([fs.existsSync(file('change.json')), reports().length > 0]).toEqual([wanted.changeStays === true, wanted.reported === true]);
    if (state === false) {
      expect([fs.readFileSync(file('state.json'), 'utf8'), fs.readdirSync(bench.home.packages)]).toEqual([before[0], packages]);
    }
    expect(fs.existsSync(bench.home.folder)).toBe(wanted.nothingWritten !== true);
  });

  it('after a way back without the old notes does not ask again, and keeps what was left of them', async () => {
    await STATES['back-ran-notes-damaged']![0]();
    await start();
    expect(await start()).toEqual({ settled: 'nothing', asked: [], told: null });
    expect(fs.readFileSync(file('state-damaged.json'), 'utf8')).toBe('{');
    expect((await bench.drives().versions.state()).left).toEqual([`drey-${NEW}`]);
  });

  it('after a full disk puts the settings of now aside beside the older ones', async () => {
    await STATES['stuck-then-space']![0]();
    await start();
    const aside = fs.readdirSync(bench.home.putAside).map((name) => fs.readFileSync(path.join(bench.home.putAside, name, 'drey', 'app-config.json'), 'utf8'));
    expect(aside.map((text) => (JSON.parse(text) as { word: string }).word).sort()).toEqual(['second', 'third']);
  });
});
