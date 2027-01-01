import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildStamp, parseStamp } from '../../packages/drey-service/src/build-stamp';
import { processAlive } from '../../packages/drey-service/src/boot-claim';
import { readServiceLock, type ServiceLock } from '../../packages/drey-service/src/service-lock';
import { callService } from './service-calls';
import { ProcessLaunch } from './service-launch';
import { ServiceRuntime } from './service-runtime';

/**
 * The service from its own folder (ADR-0164), over the real service in Electron's real program. A path into Drey's
 * folder that somebody forgot shows only once that folder is gone, so here it goes.
 */
const windows = process.platform === 'win32';
const root = path.resolve(__dirname, '..', '..');

/** A part that reads a file of its plugin late, and starts its program again, as Crew's check of a command does. */
const PART = `
const { execFileSync } = require('node:child_process');
const { readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { word } = require('./helper');
exports.servicePart = {
  id: 'late', apiVersion: 1, componentNames: ['late'],
  shipped: { folder: path.join(__dirname, '..'), stamped: ['texts'] },
  start: async ({ dataFolder }) => {
    let looks = 0;
    return {
      components: () => ({ late: { state: 'running', detail: null } }),
      keepsAlive: () => null,
      handOver: async () => ({ ok: true }),
      stop: async () => undefined,
      tick: async () => {
        const said = execFileSync(process.execPath, ['-e', 'console.log(process.versions.electron)'], { encoding: 'utf8' }).trim();
        const text = readFileSync(path.join(__dirname, '..', 'texts', 'late.txt'), 'utf8');
        writeFileSync(path.join(dataFolder, 'looks.json'), JSON.stringify({ looks: ++looks, said, text, word }));
      },
    };
  },
};`;

let bundle = '';
let place = '';
let lock: ServiceLock | null;
const at = (...steps: string[]): string => path.join(place, ...steps);
const part = () => ({ id: 'late', entry: at('data', 'plugins', 'late', 'service', 'part.js'), stamped: [at('data', 'plugins', 'late', 'texts')], prepare: async () => null, connect: async () => undefined });

beforeAll(async () => {
  const { bundleService } = await import('../../scripts/bundle-service.mjs');
  bundle = mkdtempSync(path.join(os.tmpdir(), 'drey-bundle-'));
  await bundleService(root, path.join(bundle, 'service-entry.js'));
});
afterAll(() => rmSync(bundle, { recursive: true, force: true }));

beforeEach(async () => {
  place = mkdtempSync(path.join(os.tmpdir(), 'drey-runtime-'));
  lock = null;
  mkdirSync(at('Programs', 'drey', 'resources', 'app'), { recursive: true });
  copyFileSync(path.join(bundle, 'service-entry.js'), at('Programs', 'drey', 'resources', 'app', 'service-entry.js'));
  // A file read out of an archive leaves the archive open, and the installer could not replace it.
  const { createPackage } = await import('@electron/asar');
  await createPackage(at('Programs', 'drey', 'resources', 'app'), at('Programs', 'drey', 'resources', 'app.asar'));
  mkdirSync(at('data', 'plugins', 'late', 'service'), { recursive: true });
  mkdirSync(at('data', 'plugins', 'late', 'texts'));
  writeFileSync(at('data', 'plugins', 'late', 'service', 'part.js'), PART);
  writeFileSync(at('data', 'plugins', 'late', 'service', 'helper.js'), "exports.word = 'helped';");
  writeFileSync(at('data', 'plugins', 'late', 'texts', 'late.txt'), 'late text');
  mkdirSync(at('home'));
});
afterEach(async () => {
  if (lock !== null) {
    const { pid } = lock;
    await callService(lock, '/shutdown');
    await vi.waitFor(() => expect(processAlive(pid)).toBe(false), { timeout: 20_000 });
  }
  vi.unstubAllEnvs();
  rmSync(place, { recursive: true, force: true, maxRetries: 5 });
});

/** An installed Drey: Electron's program under Drey's name, and what lies beside it. */
function install(leftOut?: (id: string) => void): ServiceRuntime {
  const electron = createRequire(__filename)('electron') as unknown as string;
  for (const [from, to] of [['electron.exe', 'drey.exe'], ['icudtl.dat', 'icudtl.dat'], ['v8_context_snapshot.bin', 'v8_context_snapshot.bin']] as const) {
    copyFileSync(path.join(path.dirname(electron), from), at('Programs', 'drey', to));
  }
  return runtime(leftOut);
}

function runtime(leftOut: (id: string) => void = () => undefined): ServiceRuntime {
  const app = at('Programs', 'drey', 'resources', 'app');
  return new ServiceRuntime({ home: at('home'), program: at('Programs', 'drey', 'drey.exe'), electronVersion: '1.2.3', entry: path.join(app, 'service-entry.js'), drey: `${app}.asar`, plugins: [at('data', 'plugins')], ownPlugins: path.join(app, 'plugins'), log: () => undefined, leftOut });
}

describe.runIf(windows)('the service in its own folder', () => {
  it('goes on when the folder of Drey and the one of the plugin are gone, and reads what it needs late', async () => {
    vi.stubEnv('DREY_SERVICE_TRAY', 'off');
    const said: string[] = [];
    const launch = new ProcessLaunch(at('home'), at('Programs', 'drey', 'resources', 'app', 'service-entry.js'), at('data', 'plugins'), (line) => said.push(line), install());
    vi.spyOn(process, 'cwd').mockReturnValue(at('Programs', 'drey'));
    await launch.spawn([part()], null);
    await vi.waitFor(async () => expect((lock = await readServiceLock(at('home')))).not.toBeNull(), { timeout: 40_000, interval: 200 });
    expect([said, lock!.components]).toEqual([[], { late: expect.objectContaining({ state: 'running' }) }]);
    const { entry, stamped } = part();
    const own = await buildStamp([{ entry: at('Programs', 'drey', 'resources', 'app', 'service-entry.js') }, { entry, folders: stamped, ofPlugin: true }]);
    expect(parseStamp(lock!.build!).hash).toBe(parseStamp(own).hash);
    expect((await callService(lock!, '/update')).ok).toBe(true);

    // Windows refuses this while a program stands in one of the folders or holds a file of it open.
    renameSync(at('Programs'), at('Programs gone'));
    renameSync(at('data'), at('data gone'));
    const looks = (): { readonly looks: number } => JSON.parse(readFileSync(at('home', 'parts', 'late', 'looks.json'), 'utf8')) as { looks: number };
    const before = existsSync(at('home', 'parts', 'late', 'looks.json')) ? looks().looks : 0;
    await vi.waitFor(() => expect(looks().looks).toBeGreaterThan(before + 1), { timeout: 30_000, interval: 250 });
    expect(looks()).toMatchObject({ said: expect.stringMatching(/^\d+\./), text: 'late text', word: 'helped' });
    expect(readdirSync(at('home', 'runtime', 'users'))).toEqual([`${lock!.pid}.json`]);
  });

  it('says which part of Drey it cannot copy, and goes without it', async () => {
    const entry = at('Programs', 'drey', 'resources', 'app', 'plugins', 'broken', 'service', 'part.js');
    mkdirSync(path.dirname(entry), { recursive: true });
    writeFileSync(entry, '');
    const left: string[] = [];
    expect((await install((id) => left.push(id)).prepare([{ ...part(), id: 'broken', entry, stamped: [] }])).parts).toEqual([]);
    expect(left).toEqual(['broken']);
  });

  it('has the rights of the home and none of the place it was copied from', async () => {
    const { execPath, entry } = await install().prepare([part()]);
    const rightsOf = (file: string): readonly string[] =>
      execFileSync('icacls.exe', [file], { encoding: 'utf8' }).split('\n').filter((line) => line.includes(':(')).map((line) => line.replace(file, '').trim());
    // What any new folder of the home gets: under an administrator's token Windows adds a right of the creator to it.
    mkdirSync(at('home', 'new'));
    expect(rightsOf(at('home', 'runtime'))).toEqual(rightsOf(at('home', 'new')));
    for (const file of [execPath, entry]) {
      const rights = rightsOf(file);
      expect(rights.length).toBeGreaterThan(0);
      expect(rights.filter((line) => !line.includes('(I)'))).toEqual([]);
    }
  });

  it('is copied once; what is damaged is copied anew, a changed plugin is another version, changed settings are none', async () => {
    const one = install();
    const first = await one.prepare([part()]);
    writeFileSync(path.join(path.dirname(first.entry), 'service-entry.js'), 'broken');
    writeFileSync(path.join(path.dirname(first.parts[0]!.entry), 'helper.js'), 'broken');
    writeFileSync(path.join(path.dirname(first.execPath), 'icudtl.dat'), '');
    expect(await one.prepare([part()])).toEqual(first);
    expect(readFileSync(first.entry)).toEqual(readFileSync(path.join(bundle, 'service-entry.js')));
    expect(readFileSync(path.join(path.dirname(first.parts[0]!.entry), 'helper.js'), 'utf8')).toContain('helped');
    writeFileSync(at('data', 'plugins', 'late', 'texts', 'late.txt'), 'other text');
    const next = await one.prepare([part()]);
    expect([next.entry, next.parts[0]!.entry === first.parts[0]!.entry]).toEqual([first.entry, false]);
    // Drey keeps the plugin's settings in the same folder: they are no version, and no copy of them is made.
    writeFileSync(at('data', 'plugins', 'late', 'config.json'), '{"a":1}');
    expect(await one.prepare([part()])).toEqual(next);
  });

  it('takes nothing of another place: a link in the plugin, a file outside it, a folder that leads away', async () => {
    const one = install();
    cpSync(at('data', 'plugins', 'late', 'texts'), at('outside'), { recursive: true });
    // First: Windows may hold the program of a runtime folder for a moment after it ran, and nothing ran from this one yet.
    symlinkSync(at('outside'), at('home', 'runtime'), 'junction');
    await expect(one.prepare([])).rejects.toThrow('leads to another place');
    rmSync(at('home', 'runtime'));
    await expect(one.prepare([{ ...part(), stamped: [at('outside')] }])).rejects.toThrow('not in its plugin');
    await expect(one.prepare([{ ...part(), entry: at('Programs', 'drey', 'resources', 'app', 'service-entry.js') }])).rejects.toThrow('plugin folder');
    symlinkSync(at('outside'), at('data', 'plugins', 'late', 'linked'), 'junction');
    await expect(one.prepare([part()])).rejects.toThrow('is a link');
  });

  it('leaves nothing behind when a copy breaks off', async () => {
    const one = install();
    rmSync(at('Programs', 'drey', 'icudtl.dat'));
    await expect(one.prepare([])).rejects.toThrow('icudtl.dat');
    expect(readdirSync(at('home', 'runtime'))).toEqual([]);
  });

  it("falls back to Drey's own folder and says so when it cannot be copied", async () => {
    vi.stubEnv('DREY_SERVICE_TRAY', 'off');
    const said: string[] = [];
    const one = install();
    writeFileSync(at('home', 'runtime'), 'in the way');
    const launch = new ProcessLaunch(at('home'), at('Programs', 'drey', 'resources', 'app', 'service-entry.js'), at('data', 'plugins'), (line) => said.push(line), one);
    const pid = (await launch.spawn([], null))!;
    expect(said).toEqual([expect.stringContaining("runs from Drey's own folder")]);
    await vi.waitFor(() => expect(readFileSync(at('home', 'service-start.log'), 'utf8')).toContain('there is no part to run'), { timeout: 20_000 });
    await vi.waitFor(() => expect(processAlive(pid)).toBe(false), { timeout: 20_000 });
  });
});
