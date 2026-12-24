import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { pluginBuildFile } from './plugin-build-file.mjs';
import { mergeCatalogs, pluginStringsText } from './plugin-strings.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('the strings a built plugin ships (req-936)', () => {
  it('merges the extra catalogs into the plugin\'s own', () => {
    expect(mergeCatalogs({ 'tickets.a': 'A' }, [['crew', { 'ticket.b': 'B' }]])).toEqual({ 'tickets.a': 'A', 'ticket.b': 'B' });
  });

  it('fails loudly on a key in two catalogs, naming both', () => {
    expect(() => mergeCatalogs({ 'ticket.b': 'own' }, [['crew.en.json', { 'ticket.b': 'crew' }]])).toThrow(
      'Message key ticket.b is in both strings.en.json and crew.en.json',
    );
    expect(() => mergeCatalogs({}, [['one', { 'ticket.b': 'x' }], ['two', { 'ticket.b': 'y' }]])).toThrow('in both one and two');
  });

  it('ships a plugin with the catalogs its build file names, and one without any byte for byte', () => {
    const plugins = readdirSync(path.join(ROOT, 'plugins')).map((name) => path.join(ROOT, 'plugins', name)).filter((dir) => existsSync(path.join(dir, 'strings.en.json')));
    expect(plugins.length).toBeGreaterThan(0);
    for (const dir of plugins) {
      const own = readFileSync(path.join(dir, 'strings.en.json'), 'utf8');
      const more = pluginBuildFile(dir).catalogs.map((file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8')));
      const shipped = pluginStringsText(ROOT, dir);
      if (more.length === 0) expect(shipped, dir).toBe(own);
      else expect(JSON.parse(shipped), dir).toEqual(Object.assign(JSON.parse(own), ...more));
    }
  });
});
