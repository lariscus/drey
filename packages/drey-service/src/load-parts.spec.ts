import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { serviceLaunchCommand } from './launch';
import { loadParts } from './load-parts';
import { pluginFoldersOf } from './plugin-folders';
import { copiedPartsFolder } from './runtime/runtime-folders';
import { parseServiceArgs } from './service-args';
import { fakePart } from './service-part.fake';

const root = mkdtempSync(path.join(os.tmpdir(), 'drey-parts-'));
const plugins = path.join(root, 'plugins');
mkdirSync(plugins);
const inside = (name: string): string => path.join(plugins, name);
['one.js', 'broken.js'].forEach((name) => writeFileSync(inside(name), ''));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('the parts of plugins', () => {
  it('are named on the command line, once each, and read back in order', () => {
    const parts = [{ id: 'one', entry: path.resolve('D:/plugins/one/a=b.js') }, { id: 'two', entry: path.resolve('D:/plugins/two/service.js') }];
    const { args } = serviceLaunchCommand({ entry: 'D:/app/service-entry.js', home: 'C:/Users/me/.drey-engine', vaultPath: null, execPath: 'D:/app/Drey.exe', parts, plugins: 'D:/other data/plugins' });
    expect(parseServiceArgs(args.slice(1))).toMatchObject({ parts, plugins: path.resolve('D:/other data/plugins') });
    const nameless = parseServiceArgs(['--part', 'D:/plugins/three/service.js']).parts;
    expect(loadParts(nameless, { folders: ['D:/plugins'] }).failed).toMatchObject([{ id: 'part', reason: '--part takes <id>=<file>' }]);
    expect(parseServiceArgs([]).parts).toEqual([]);
  });

  it('a file that exports the part of that name is one, any other is named in the refusal', () => {
    const part = fakePart('one', []);
    const reason = (exported: unknown): string | undefined => loadParts([{ id: 'one', entry: inside('one.js') }], { folders: [plugins], load: () => exported }).failed[0]?.reason;
    expect(reason({ servicePart: part })).toBeUndefined();
    for (const exported of [undefined, null, {}, { servicePart: { id: 'one' } }]) {
      expect(reason(exported)).toContain('one.js exports no service part');
    }
    expect(reason({ servicePart: fakePart('two', []) })).toContain('exports the part "two"');
  });

  it('one that does not load is named with its reason, and the others load', () => {
    const part = fakePart('one', []);
    const load = (file: string): unknown => {
      if (file.endsWith('broken.js')) {
        throw new Error('Unexpected token');
      }
      return { servicePart: part };
    };
    expect(loadParts([{ id: 'crew', entry: inside('broken.js') }, { id: 'one', entry: inside('one.js') }], { folders: [plugins], load })).toEqual({
      loaded: [{ part, entry: inside('one.js') }],
      failed: [{ id: 'crew', entry: inside('broken.js'), reason: 'Unexpected token' }],
    });
  });

  it('only a file below a plugin folder is loaded, wherever a link points', () => {
    const outside = path.join(root, 'outside');
    mkdirSync(outside);
    writeFileSync(path.join(outside, 'one.js'), '');
    symlinkSync(outside, path.join(plugins, 'linked'), 'junction');
    const loads: string[] = [];
    const rules = { folders: [plugins], load: (file: string) => (loads.push(file), { servicePart: fakePart('one', []) }) };
    for (const entry of [path.join(outside, 'one.js'), path.join(plugins, 'linked', 'one.js'), path.join(plugins, '..', 'outside', 'one.js')]) {
      expect(loadParts([{ id: 'one', entry }], rules).failed[0]?.reason).toContain('does not lie in a plugin folder');
    }
    expect(loads).toEqual([]);
  });

  it('a copy comes from the folder for copies in the home and nowhere else, and not once its plugin is gone', () => {
    const home = path.join(root, 'home');
    const copy = path.join(home, 'runtime', 'parts', 'one', 'ab12', 'one.js');
    mkdirSync(path.dirname(copy), { recursive: true });
    const beside = path.join(home, 'runtime', 'one.js');
    [copy, beside].forEach((file) => writeFileSync(file, ''));
    const outside = path.join(root, 'elsewhere');
    mkdirSync(outside);
    writeFileSync(path.join(outside, 'one.js'), '');
    symlinkSync(outside, path.join(home, 'runtime', 'parts', 'linked'), 'junction');
    const rules = { folders: [copiedPartsFolder(home)!], load: () => ({ servicePart: fakePart('one', []) }) };
    const reason = (entry: string, from = inside('one.js')): string | undefined => loadParts([{ id: 'one', entry, from }], rules).failed[0]?.reason;
    expect(reason(copy)).toBeUndefined();
    expect(reason(beside)).toContain('does not lie in a plugin folder');
    expect(reason(path.join(home, 'runtime', 'parts', 'linked', 'one.js'))).toContain('does not lie in a plugin folder');
    expect(reason(copy, inside('removed.js'))).toContain('its plugin is gone');
  });

  it('a folder for copies that is a link to another place is none', () => {
    const home = path.join(root, 'linked home');
    mkdirSync(path.join(home, 'runtime'), { recursive: true });
    symlinkSync(plugins, path.join(home, 'runtime', 'parts'), 'junction');
    expect(copiedPartsFolder(home)).toBeNull();
  });

  it('one that says it owns the service home is loaded: whether another has it, the start decides', () => {
    const load = (): unknown => ({ servicePart: fakePart('old', [], {}, { ownsHome: true }) });
    expect(loadParts([{ id: 'old', entry: inside('one.js') }], { folders: [plugins], load }).loaded).toHaveLength(1);
  });
});

describe('the plugin folders', () => {
  it('are the build, the plugins in the data of Drey, and the extra folder of a checkout', () => {
    expect(pluginFoldersOf('B', null, { home: 'H', env: { APPDATA: 'A', DREY_EXTRA_PLUGIN_DIR: 'X' }, platform: 'win32' })).toEqual(['B', path.join('A', 'drey', 'plugins'), 'X']);
    expect(pluginFoldersOf('B', null, { home: 'H', env: {}, platform: 'linux' })).toEqual(['B', path.join('H', '.config', 'drey', 'plugins')]);
    expect(pluginFoldersOf('B', 'N', { home: 'H', env: { APPDATA: 'A' }, platform: 'win32' })).toEqual(['B', 'N']);
  });
});
