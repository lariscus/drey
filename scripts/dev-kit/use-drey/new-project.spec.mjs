import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeManifest } from '../manifest.mjs';
import { useDrey } from './command.mjs';

const PLATFORM = 'test-x64';
let root;
let kit;

const put = (name, text) => {
  mkdirSync(path.dirname(path.join(kit, name)), { recursive: true });
  writeFileSync(path.join(kit, name), text);
};
const made = (name) => readFileSync(path.join(root, 'new', name), 'utf8');
const start = (id, name, folder = 'new') => useDrey({ project: root, args: [kit, '--new', folder, '--id', id, '--name', name], kits: path.join(root, 'kits'), platform: PLATFORM });

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'new-project-')));
  kit = path.join(root, 'kit');
  put('use-drey.mjs', '// the command');
  put('starter/README.md', '# {{name}}\n');
  put('starter/plugin/plugin.json', '{ "id": "{{id}}", "name": "{{name}}", "sdk": "{{sdk}}" }');
  put('starter/plugin/a.ts', "const key = '{{key}}.title'; const name = '{{name}}';");
  writeManifest(kit, { drey: '1.0.0', sdk: '1.264', platform: PLATFORM, electron: '1.0.0' });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('use:drey <kit> --new', () => {
  it('writes the starter under the given name, with the command itself', () => {
    expect(start('word-count', 'Word count')[0]).toContain('Word count is in');
    expect(JSON.parse(made('plugin/plugin.json'))).toEqual({ id: 'word-count', name: 'Word count', sdk: '1.264' });
    expect(made('plugin/a.ts')).toBe("const key = 'word_count.title'; const name = 'Word count';");
    expect(made('tools/use-drey.mjs')).toBe('// the command');
  });

  it('writes a name with quotes so that every file still says it', () => {
    const name = `Tom's "best" \\ {{id}} $&`;
    start('best', name);
    expect(JSON.parse(made('plugin/plugin.json')).name).toBe(name);
    expect(new Function(`${made('plugin/a.ts')}; return name;`)()).toBe(name);
    expect(made('README.md')).toBe(`# ${name}\n`);
  });

  it('refuses a folder with something in it, an id Drey would refuse and a kit without a starter', () => {
    expect(() => start('best', 'Best', 'kit')).toThrow('is not empty');
    expect(() => start('Best!', 'Best')).toThrow('needs a kit, a folder, an id');
    expect(() => useDrey({ project: root, args: [kit, '--new', 'new', '--id', 'best'], platform: PLATFORM })).toThrow('needs a kit, a folder, an id');
    rmSync(path.join(kit, 'starter'), { recursive: true });
    writeManifest(kit, { drey: '1.0.0', sdk: '1.264', platform: PLATFORM, electron: '1.0.0' });
    expect(() => start('best', 'Best')).toThrow('holds no starter');
    expect(existsSync(path.join(root, 'new'))).toBe(false);
  });
});
