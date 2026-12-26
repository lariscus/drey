import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Cut, cutAfter, VersionBench } from '../../test-support/own-versions';
import type { HelperOrder } from './helper-order';

vi.mock('electron', () => ({ app: { getPath: () => '', getVersion: () => '0.0.0' }, dialog: {}, shell: {}, safeStorage: {}, BrowserWindow: { getAllWindows: () => [] } }));

let bench: VersionBench;
beforeEach(() => {
  bench = new VersionBench();
  bench.installPlugin('1.1.0-rc.1');
});
afterEach(() => bench.dispose());

const order = (file: string): HelperOrder => JSON.parse(fs.readFileSync(file, 'utf8')) as HelperOrder;

/** Installs a version all the way: offered, copied, handed to the helper, and settled by the Drey that starts. */
async function install(made: { drey?: string; crew?: string }, handedOver = (): unknown => undefined): Promise<void> {
  const receipt = bench.make(made);
  const { versions } = bench.drives();
  await versions.begin();
  expect((await versions.find()).receipt?.name).toBe(receipt.name);
  await versions.prepare(receipt);
  expect(await versions.install(receipt)).toBe(true);
  handedOver();
  bench.drey = made.drey ?? bench.drey;
  expect(await bench.drives().settle()).toBe('done');
  await bench.drives().versions.begin();
}

describe('an own version', () => {
  it('of both programs comes in as one, and both go back as one with the settings of then', async () => {
    await install({ drey: '0.10.0-rc.2', crew: '1.1.0-rc.2' });
    expect(bench.pluginVersion()).toBe('1.1.0-rc.2');
    expect(bench.words()).toEqual(['first', 'first', 'first', 'first']);
    bench.settings('second');

    const { versions } = bench.drives();
    const { running, worked, possible } = await versions.wayBack();
    expect([running.label, worked.label, possible]).toEqual(['Drey 0.10.0-rc.2', 'Drey 0.10.0-rc.1', true]);
    await versions.checkWayBack();
    expect(await versions.goBack()).toBe(true);
    expect(fs.readFileSync(order(bench.home.changeFile).installer!.path, 'utf8')).toBe('installer of rc.1');

    bench.drey = '0.10.0-rc.1';
    expect(await bench.drives().settle()).toBe('done');
    expect(bench.pluginVersion()).toBe('1.1.0-rc.1');
    expect(bench.words()).toEqual(['first', 'first', 'first', 'first']);
    const [aside] = fs.readdirSync(bench.home.putAside);
    expect(fs.readFileSync(path.join(bench.home.putAside, aside!, 'drey', 'app-config.json'), 'utf8')).toContain('second');
    const state = await bench.drives().versions.state();
    expect(state.left).toEqual(['drey-0.10.0-rc.2']);
    expect(state.running.id).toBe(state.worked.id);
  });

  it('of a plugin alone needs no installer, in and back', async () => {
    bench.setupVersion = null;
    await install({ crew: '1.1.0-rc.2' });
    const wayBack = order(bench.home.wayBack);
    expect([wayBack.installer, wayBack.change?.to.plugins['crew']?.version]).toEqual([null, '1.1.0-rc.1']);
    expect(await bench.drives().versions.goBack()).toBe(true);
    expect(order(bench.home.changeFile).installer).toBeNull();
    expect(await bench.drives().settle()).toBe('done');
    expect(bench.pluginVersion()).toBe('1.1.0-rc.1');
  });

  it('goes back to the last one that was accepted, not to the one before', async () => {
    await install({ drey: '0.10.0-rc.2' });
    await bench.drives().versions.accept();
    await install({ drey: '0.10.0-rc.3' });
    await install({ drey: '0.10.0-rc.4' });
    expect((await bench.drives().versions.wayBack()).worked.label).toBe('Drey 0.10.0-rc.2');
    expect(fs.readdirSync(bench.home.packages).filter((name) => name.endsWith('.exe')).sort()).toEqual(['drey-0.10.0-rc.2-setup.exe', 'drey-0.10.0-rc.4-setup.exe']);
  });

  it('has no way back without the installer of the version that worked, and the helper is told so', async () => {
    bench.setupVersion = '0.9.0';
    let told: HelperOrder | null = null;
    await install({ drey: '0.10.0-rc.2' }, () => (told = order(bench.home.changeFile)));
    expect((await bench.drives().versions.wayBack()).possible).toBe(false);
    expect(order(bench.home.wayBack).change).toBeNull();
    expect(told!.words['backTo']).toBeUndefined();
  });

  it('is not taken when its file is not the one of the receipt, and nothing of it stays', async () => {
    for (const receipt of [bench.make({ drey: '0.10.0-rc.2' }), bench.make({ crew: '1.1.0-rc.2' })]) {
      fs.appendFileSync(path.join(bench.folder, receipt.parts[0]!.file), 'more');
      const { versions } = bench.drives();
      await versions.begin();
      const before = fs.readdirSync(bench.home.packages);
      await expect(versions.prepare(receipt)).rejects.toThrow(receipt.parts[0]!.version);
      expect(fs.readdirSync(bench.home.packages)).toEqual(before);
    }
  });

  it('is checked again before it goes in: changed copies stop the change, before Drey ends and when it starts', async () => {
    const receipt = bench.make({ crew: '1.1.0-rc.2' });
    const { versions } = bench.drives();
    await versions.begin();
    await versions.prepare(receipt);
    expect(await versions.install(receipt)).toBe(true);
    fs.writeFileSync(path.join(bench.home.packages, 'crew-1.1.0-rc.2', 'main', 'index.js'), 'other');
    expect(await bench.drives().settle()).toBe('dropped');
    expect(bench.pluginVersion()).toBe('1.1.0-rc.1');
    expect(await bench.drives().versions.takeProblem()).toEqual({ text: 'own_versions.problem.changed_file', partly: false });
    expect(await bench.drives().versions.takeProblem()).toBeNull();
  });

  it('does not begin when the kept installer was changed on the way back', async () => {
    await install({ drey: '0.10.0-rc.2' });
    fs.writeFileSync(path.join(bench.home.packages, 'drey-0.10.0-rc.1-setup.exe'), 'other');
    const { versions } = bench.drives();
    await expect(versions.checkWayBack()).rejects.toThrow('0.10.0-rc.1');
    await expect(versions.goBack()).rejects.toThrow('0.10.0-rc.1');
    expect(await bench.home.change()).toBeNull();
  });

  it('leaves no change when the helper does not start', async () => {
    const receipt = bench.make({ drey: '0.10.0-rc.2' });
    const { versions } = bench.drives();
    await versions.prepare(receipt);
    bench.helperStarts = false;
    expect(await versions.install(receipt)).toBe(false);
    expect(await bench.drives().settle()).toBe('nothing');
  });

  it('keeps the names of what was changed for a helper that cannot compare, and no value', async () => {
    await install({ drey: '0.10.0-rc.2' });
    fs.writeFileSync(path.join(bench.userData, 'app-config.json'), JSON.stringify({ word: 'first', editor: { textSize: 1717 }, llm: { apiKeys: { openai: 'typed' } } }));
    await bench.drives().versions.noteChanged();
    const kept = fs.readFileSync(bench.home.changedSettings, 'utf8');
    expect(JSON.parse(kept)).toMatchObject({ text: 'You changed one since then:\nText size\nKeys and passwords you changed go back too: API key.' });
    expect(kept).not.toMatch(/1717|typed/);
  });

  it('reports that it is up to a helper at work, and else to nobody', async () => {
    await install({ drey: '0.10.0-rc.2' });
    const report = path.join(bench.home.folder, 'up.json');
    await bench.drives().versions.up();
    expect(fs.existsSync(report)).toBe(false);
    const works = vi.spyOn(Object.getPrototypeOf(bench.home) as typeof bench.home, 'helperWorks').mockResolvedValue(true);
    await bench.drives().versions.up();
    works.mockRestore();
    expect(fs.existsSync(report)).toBe(true);
  });

  it('is not the first version to go back to when it is an ordinary update that came after the choice was left', async () => {
    bench.setupVersion = null;
    await bench.drives().versions.begin(); // chosen once, and no installer is kept
    [bench.drey, bench.setupVersion] = ['0.11.0', '0.11.0'];
    await bench.drives().versions.state();
    expect((await bench.home.state())!.running.drey).toBe('0.10.0-rc.1');
    await bench.drives().versions.begin();
    const { running, worked } = await bench.drives().versions.state();
    expect([running.label, worked.label, worked.installer?.file]).toEqual(['Drey 0.11.0', 'Drey 0.11.0', 'drey-0.11.0-setup.exe']);
  });

  it('gives way to what is really installed: another way of installing changed it', async () => {
    await install({ drey: '0.10.0-rc.2' });
    bench.drey = '0.11.0';
    const { running, worked } = await bench.drives().versions.state();
    expect([running.label, running.receipt, worked.label]).toEqual(['Drey 0.11.0', null, 'Drey 0.10.0-rc.1']);
  });
});

describe('a Drey started while a change is under way', () => {
  beforeEach(async () => {
    const receipt = bench.make({ drey: '0.10.0-rc.2', crew: '1.1.0-rc.2' });
    const { versions } = bench.drives();
    await versions.prepare(receipt);
    await versions.install(receipt);
  });

  it('neither takes the change over nor drops it while the helper works', async () => {
    const works = vi.spyOn(Object.getPrototypeOf(bench.home) as typeof bench.home, 'helperWorks').mockResolvedValue(true);
    expect(await bench.drives().settle()).toBe('underway');
    works.mockRestore();
    expect(await bench.home.change()).not.toBeNull();
    expect(bench.pluginVersion()).toBe('1.1.0-rc.1');
  });

  it('goes on as it was when the helper is gone and nothing was installed', async () => {
    expect(await bench.drives().settle()).toBe('dropped');
    expect(bench.pluginVersion()).toBe('1.1.0-rc.1');
    expect(await bench.home.change()).toBeNull();
  });

  it('settles it once, and a second start finds nothing', async () => {
    bench.drey = '0.10.0-rc.2';
    expect([await bench.drives().settle(), await bench.drives().settle()]).toEqual(['done', 'nothing']);
  });
});

/** Each of these goes through a whole change some forty times on the disk; the limit is only for a computer that is busy. */
describe('a cut between any two steps', { timeout: 60_000 }, () => {
  const MOST = 60;

  /** Runs `step` with a cut after 0, 1, 2 … steps until it comes through; after each cut `check` looks. */
  async function atEveryStep(prepare: () => Promise<void>, step: (cut: number) => Promise<unknown>, check: () => Promise<void>): Promise<number> {
    for (let cut = 0; cut < MOST; cut += 1) {
      bench.dispose();
      bench = new VersionBench();
      bench.installPlugin('1.1.0-rc.1');
      await prepare();
      const whole = await step(cut).then(() => true, (error: unknown) => {
        if (!(error instanceof Cut)) throw error;
        return false;
      });
      await check();
      if (whole) return cut;
    }
    throw new Error('it never came through');
  }

  const onlyWholeFiles = (): void => bench.words().forEach((word) => expect(['first', 'second']).toContain(word));

  it('of an installation leaves the old version as it was, and the next try goes through', async () => {
    const cuts = await atEveryStep(
      async () => {
        await bench.drives().versions.begin();
      },
      async (cut) => {
        const receipt = bench.make({ drey: '0.10.0-rc.2', crew: '1.1.0-rc.2' });
        const { versions } = bench.drives(cutAfter(cut));
        await versions.prepare(receipt);
        await versions.install(receipt);
      },
      async () => {
        expect(['nothing', 'dropped']).toContain(await bench.drives().settle());
        expect([bench.pluginVersion(), ...bench.words()]).toEqual(['1.1.0-rc.1', 'first', 'first', 'first', 'first']);
        await install({ drey: '0.10.0-rc.3', crew: '1.1.0-rc.3' });
        expect((await bench.drives().versions.wayBack()).possible).toBe(true);
      },
    );
    expect(cuts).toBeGreaterThan(10);
  });

  it('of the start after an installation is made good by the next start', async () => {
    await atEveryStep(
      async () => {
        const receipt = bench.make({ drey: '0.10.0-rc.2', crew: '1.1.0-rc.2' });
        const { versions } = bench.drives();
        await versions.prepare(receipt);
        await versions.install(receipt);
        bench.drey = '0.10.0-rc.2';
      },
      (cut) => bench.drives(cutAfter(cut)).settle(),
      async () => {
        expect(['done', 'nothing']).toContain(await bench.drives().settle());
        expect([bench.pluginVersion(), ...bench.words()]).toEqual(['1.1.0-rc.2', 'first', 'first', 'first', 'first']);
        expect((await bench.drives().versions.state()).running.label).toBe('Drey 0.10.0-rc.2');
      },
    );
  });

  it('of the way back is made good by the next start, and the settings of now are kept whole', async () => {
    const cuts = await atEveryStep(
      async () => {
        await install({ drey: '0.10.0-rc.2', crew: '1.1.0-rc.2' });
        bench.settings('second');
        await bench.drives().versions.goBack();
        bench.drey = '0.10.0-rc.1';
      },
      (cut) => bench.drives(cutAfter(cut)).settle(),
      async () => {
        onlyWholeFiles();
        expect(['done', 'nothing']).toContain(await bench.drives().settle());
        expect([bench.pluginVersion(), ...bench.words()]).toEqual(['1.1.0-rc.1', 'first', 'first', 'first', 'first']);
        const [aside, ...more] = fs.readdirSync(bench.home.putAside);
        expect(more.filter((name) => !name.endsWith('.new'))).toEqual([]);
        for (const name of ['drey/app-config.json', 'service/config.json', 'plugins/crew/config.json']) {
          expect(fs.readFileSync(path.join(bench.home.putAside, aside!, name), 'utf8')).toBe('{"word":"second"}');
        }
      },
    );
    expect(cuts).toBeGreaterThan(8);
  });
});
