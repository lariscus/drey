import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildEnvironment } from './make-version.mjs';
import { packagesAmiss } from './own-versions/clean-copy.mjs';
import { sha256Of, VersionStore } from './own-versions/version-store.mjs';

let root = '';
let store;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'drey-make-version-'));
  store = new VersionStore({ folder: path.join(root, 'versions'), home: path.join(root, 'engine') });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

async function part(version = '0.10.0-rc.1') {
  const file = path.join(root, `drey-${version}-setup.exe`);
  writeFileSync(file, 'installer');
  return { id: 'drey', kind: 'program', name: 'Drey', version, ...(await store.takeIn(file)), commit: 'a'.repeat(40), changes: '', sdk: '1.238' };
}

describe('the store of made versions', () => {
  it('takes the file in and writes the receipt once', async () => {
    const made = { title: 'a', ticket: null, parts: [await part()], checks: [] };
    store.writeReceipt(made);
    expect(readdirSync(store.folder)).toEqual(['drey-0.10.0-rc.1-setup.exe']);
    expect(readdirSync(store.receiptsFolder)).toEqual(['drey-0.10.0-rc.1.json']);
    expect(store.receipts()).toEqual([expect.objectContaining(made)]);
    expect(() => store.writeReceipt(made)).toThrow('is there already');
    expect(() => store.writeReceipt({ ...made, parts: [{ ...made.parts[0], version: 'x' }] })).toThrow('format');
  });

  it('has the checks of every part in the receipt', async () => {
    store.writeReceipt({ title: 'a', ticket: null, parts: [{ ...(await part()), checks: ['of the part'] }], checks: ['of both'] });
    const [{ checks, parts }] = store.receipts();
    expect([checks, 'checks' in parts[0]]).toEqual([['of both', 'of the part'], false]);
  });

  it('stops at a receipt it cannot read: the counter would be wrong', () => {
    mkdirSync(store.receiptsFolder, { recursive: true });
    writeFileSync(path.join(store.receiptsFolder, 'drey-1.json'), '{}');
    expect(() => store.receipts()).toThrow('drey-1.json');
  });

  it('takes the part of another command only when its file is the one it describes', async () => {
    writeFileSync(path.join(root, 'crew-1.1.0-rc.1.zip'), 'package');
    const crew = { id: 'crew', kind: 'plugin', file: 'crew-1.1.0-rc.1.zip', size: 7, sha256: await sha256Of(path.join(root, 'crew-1.1.0-rc.1.zip')) };
    const file = path.join(root, 'part.json');
    writeFileSync(file, JSON.stringify(crew));
    expect(await store.takePart(file)).toEqual(crew);
    writeFileSync(file, JSON.stringify({ ...crew, sha256: 'b'.repeat(64) }));
    await expect(store.takePart(file)).rejects.toThrow('is not the file');
  });

  it('makes one version at a time, and gets past a command that was ended', async () => {
    const lock = path.join(store.own, 'making.lock');
    await store.alone(async () => {
      expect(readFileSync(lock, 'utf8')).toBe(String(process.pid));
      await expect(store.alone(async () => undefined)).rejects.toThrow('being made');
    });
    expect(existsSync(lock)).toBe(false);
    writeFileSync(lock, '2147483646');
    expect(await store.alone(async () => 'made')).toBe('made');
  });
});

describe('the build of a version', () => {
  it('has no network and nothing of the Drey that runs around it', () => {
    const env = buildEnvironment({ Path: 'C:\\x', DREY_SERVICE: 'on', ELECTRON_RUN_AS_NODE: '1', https_proxy: 'http://real', HOME: 'h' }, path.join('n', 'node.exe'));
    expect(env).toMatchObject({ HOME: 'h', PATH: `n${path.delimiter}C:\\x`, HTTPS_PROXY: 'http://127.0.0.1:9' });
    expect(Object.keys(env).filter((name) => /DREY|ELECTRON|^https_proxy|^Path$/.test(name))).toEqual([]);
  });

  it('is refused with packages other than those of the commit', () => {
    const lock = { packages: { '': {}, 'node_modules/a': { version: '1.0.0' }, 'node_modules/b': { version: '2.0.0' }, 'node_modules/c': { version: '1.0.0', optional: true }, 'node_modules/d': { link: true, resolved: 'packages/d' } } };
    const installed = { 'node_modules/a': '1.0.0', 'node_modules/b': '2.1.0' };
    expect(packagesAmiss(lock, (place) => installed[place] ?? null)).toEqual(['node_modules/b is 2.1.0, the commit names 2.0.0']);
    expect(packagesAmiss(lock, () => null)).toHaveLength(2);
  });
});
