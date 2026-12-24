import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyModules, missingPackages } from './slot-build.mjs';

let root;

function pkg(dir, name, files = {}) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name }));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'slot-build-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

/** req-1012: a slot shares nothing with the checkout it was built from. */
describe('a slot of the live home', () => {
  it('copies its packages as real files: it still starts after the checkout ran npm ci or moved on', () => {
    const source = path.join(root, 'checkout');
    pkg(path.join(source, 'node_modules', 'yaml'), 'yaml', { 'dist/index.js': 'yaml 1' });
    pkg(path.join(source, 'node_modules', '@scope', 'lib'), '@scope/lib', { 'index.js': 'lib 1' });
    pkg(path.join(source, 'packages', 'engine'), '@drey/engine');
    symlinkSync(path.join(source, 'packages', 'engine'), path.join(source, 'node_modules', '@scope', 'engine'), 'junction');
    const slot = path.join(root, 'slot');
    const copied = copyModules({ source, rels: ['@scope/engine', '@scope/lib', 'yaml', path.join('yaml', 'dist')], into: slot });
    expect(copied).toBe(2);
    rmSync(source, { recursive: true, force: true });
    expect(readFileSync(path.join(slot, 'node_modules', 'yaml', 'dist', 'index.js'), 'utf8')).toBe('yaml 1');
    expect(readFileSync(path.join(slot, 'node_modules', '@scope', 'lib', 'index.js'), 'utf8')).toBe('lib 1');
    expect(existsSync(path.join(slot, 'node_modules', '@scope', 'engine'))).toBe(false);
  });

  it('names every runtime package it lacks, and Electron without its binary', () => {
    const slot = path.join(root, 'slot');
    mkdirSync(slot, { recursive: true });
    writeFileSync(path.join(slot, 'package.json'), JSON.stringify({ dependencies: { yaml: '1', '@scope/lib': '1' } }));
    pkg(path.join(slot, 'node_modules', 'yaml'), 'yaml');
    pkg(path.join(slot, 'node_modules', 'electron'), 'electron');
    expect(missingPackages(slot)).toEqual(['@scope/lib', 'electron (its binary)']);
    pkg(path.join(slot, 'node_modules', '@scope', 'lib'), '@scope/lib');
    mkdirSync(path.join(slot, 'node_modules', 'electron', 'dist'), { recursive: true });
    writeFileSync(path.join(slot, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron'), '');
    expect(missingPackages(slot)).toEqual([]);
  });
});
