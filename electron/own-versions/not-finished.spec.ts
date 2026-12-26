/** What cannot be read or finished: nothing is deleted, nothing counts as working, and a start always goes on. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VersionBench } from '../../test-support/own-versions';
import type { StuckAnswer } from './settle-change';
import { UnreadableError, versionDisk } from './version-files';

vi.mock('electron', () => ({ app: { getPath: () => '', getVersion: () => '0.0.0' }, dialog: {}, shell: {}, safeStorage: {}, BrowserWindow: { getAllWindows: () => [] } }));

const BOTH = { drey: '0.10.0-rc.2', crew: '1.1.0-rc.2' };
let bench: VersionBench;
beforeEach(() => {
  bench = new VersionBench();
  bench.installPlugin('1.1.0-rc.1');
});
afterEach(() => bench.dispose());

/** Up to the end of the old Drey. */
async function handOver(made: { drey?: string; crew?: string }): Promise<void> {
  const receipt = bench.make(made);
  const { versions } = bench.drives();
  await versions.begin();
  await versions.prepare(receipt);
  await versions.install(receipt);
  bench.drey = made.drey ?? bench.drey;
}

async function install(made: { drey?: string; crew?: string }): Promise<void> {
  await handOver(made);
  await bench.drives().settle();
  await bench.drives().versions.begin();
}

/** The new version ran with settings of its own, and the older Drey is back. */
async function wentBack(): Promise<void> {
  await install(BOTH);
  bench.settings('second');
  await bench.drives().versions.goBack();
  bench.drey = '0.10.0-rc.1';
}

/** A file that is there and cannot be read, as one that another program holds; the answer gives it back. */
function unreadable(file: string): () => void {
  fs.renameSync(file, `${file}.away`);
  fs.mkdirSync(file);
  return () => {
    fs.rmdirSync(file);
    fs.renameSync(`${file}.away`, file);
  };
}

const firstInstaller = (): string => path.join(bench.home.packages, 'drey-0.10.0-rc.1-setup.exe');

describe('a change that cannot be finished', () => {
  const full = { ...versionDisk, copy: () => Promise.reject(Object.assign(new Error('no space'), { code: 'ENOSPC' })) };

  it('is asked about with its cause, and tried again on the answer', async () => {
    await wentBack();
    const told: string[] = [];
    const ask = (cause: string): Promise<StuckAnswer> => Promise.resolve(told.push(cause) < 2 ? 'again' : 'as_it_is');
    expect(await bench.drives(full).settlement.settleOrAsk(ask)).toBe('as_it_is');
    expect(told).toEqual(['own_versions.cause.full', 'own_versions.cause.full']);
  });

  it('ends on the answer: what is there is noted, does not count as working, and can still go back', async () => {
    await wentBack();
    const copy = bench.home.settingsOf((await bench.home.change())!.to);
    fs.renameSync(path.join(copy, 'copy.json'), path.join(copy, 'gone'));
    const told: string[] = [];
    await bench.drives().settlement.settleOrAsk((cause) => Promise.resolve(told.push(cause) > 0 ? 'as_it_is' : 'again'));
    expect(told).toEqual(['own_versions.cause.lost_settings']);
    expect(await bench.home.change()).toBeNull();
    const { running, worked, unreported } = await bench.drives().versions.state();
    expect([running.drey, running.plugins['crew']!.version, worked.label]).toEqual(['0.10.0-rc.1', '1.1.0-rc.1', 'Drey 0.10.0-rc.1']);
    expect(running.id).not.toBe(worked.id);
    expect(unreported).not.toBeNull();
    fs.renameSync(path.join(copy, 'gone'), path.join(copy, 'copy.json'));
    expect((await bench.drives().versions.wayBack()).possible).toBe(true);
  });

  it('of an installation notes the plugin that is really there', async () => {
    await handOver(BOTH);
    const kept = path.join(bench.home.packages, 'crew-1.1.0-rc.2', 'main', 'index.js');
    const free = unreadable(kept);
    await bench.drives().settlement.settleOrAsk((cause) => Promise.resolve(cause === 'own_versions.cause.unread' ? 'as_it_is' : 'again'));
    free();
    const { running, worked } = await bench.drives().versions.state();
    expect([bench.pluginVersion(), running.drey, running.plugins['crew']!.version, worked.label]).toEqual(['1.1.0-rc.1', '0.10.0-rc.2', '1.1.0-rc.1', 'Drey 0.10.0-rc.1']);
  });
});

describe('what cannot be read is unknown', () => {
  it('a held installer stays the way back', async () => {
    await install({ drey: '0.10.0-rc.2' });
    bench.setupVersion = '0.10.0-rc.2';
    const free = unreadable(firstInstaller());
    await expect(bench.drives().versions.begin()).rejects.toThrow(UnreadableError);
    free();
    await bench.drives().versions.begin();
    expect([(await bench.drives().versions.wayBack()).possible, fs.existsSync(firstInstaller())]).toEqual([true, true]);
  });

  it.each([['another program holds them', null], ['they are damaged', '{'], ['another Drey wrote them', '{"format":2}']])('notes stop everything when %s, and nothing is deleted or called working', async (_, text) => {
    await install({ drey: '0.10.0-rc.2' });
    const notes = path.join(bench.home.folder, 'state.json');
    const before = fs.readFileSync(notes, 'utf8');
    const free = text === null ? unreadable(notes) : (fs.writeFileSync(notes, text), () => fs.writeFileSync(notes, before));
    const { versions } = bench.drives();
    for (const step of [versions.begin(), versions.accept(), versions.goBack(), versions.state()]) await expect(step).rejects.toThrow(UnreadableError);
    free();
    expect(fs.readFileSync(notes, 'utf8')).toBe(before);
    expect([(await bench.drives().versions.wayBack()).worked.label, fs.existsSync(firstInstaller())]).toEqual(['Drey 0.10.0-rc.1', true]);
  });

  it('settings stop the change before Drey ends: a copy without them would delete them on the way back', async () => {
    const receipt = bench.make({ drey: '0.10.0-rc.2' });
    const { versions } = bench.drives();
    await versions.prepare(receipt);
    const free = unreadable(path.join(bench.userData, 'plugins', 'crew', 'config.json'));
    // A folder can be looked at, only its bytes cannot be read.
    await expect(versions.install(receipt)).rejects.toThrow();
    free();
    expect(await bench.home.change()).toBeNull();
  });

  it('a plugin that is there and was not read does not fall out of the notes', async () => {
    await install({ crew: '1.1.0-rc.2' });
    const manifest = path.join(bench.userData, 'plugins', 'crew', 'plugin.json');
    const { versions } = bench.drives(versionDisk, []);
    await expect(versions.state()).rejects.toThrow(UnreadableError);
    expect(fs.existsSync(manifest)).toBe(true);
    expect((await bench.drives().versions.state()).running.label).toBe('Crew 1.1.0-rc.2');
  });
});

it('a version that waits for its answer keeps its files when the running one is marked as working', async () => {
  const receipt = bench.make(BOTH);
  const { versions } = bench.drives();
  await versions.begin();
  await versions.prepare(receipt);
  await versions.accept();
  await versions.begin();
  expect(await versions.install(receipt)).toBe(true);
});

it('going back without the package of a plugin returns the settings, does not count as working, and says so', async () => {
  await wentBack();
  fs.writeFileSync(path.join(bench.home.packages, 'crew-1.1.0-rc.1', 'main', 'index.js'), 'x');
  expect(await bench.drives().settle()).toBe('dropped');
  expect([bench.pluginVersion(), ...bench.words()]).toEqual(['1.1.0-rc.2', 'first', 'first', 'first', 'first']);
  const { versions } = bench.drives();
  const { running, worked } = await versions.state();
  expect(running.id).not.toBe(worked.id);
  expect(running.plugins['crew']!.version).toBe('1.1.0-rc.2');
  expect(await versions.takeProblem()).toEqual({ text: 'own_versions.problem.back_without', partly: true });
});
