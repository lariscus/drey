import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pluginBuildFile, watchedForPlugins } from './plugin-build-file.mjs';

describe("a plugin's build file", () => {
  let root;
  const plugin = (id, text) => {
    const dir = path.join(root, 'plugins', id);
    mkdirSync(dir, { recursive: true });
    if (text !== undefined) writeFileSync(path.join(dir, 'build.json'), text);
    return dir;
  };

  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'drey-build-file-'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('a plugin without one needs nothing from outside its folder', () => {
    expect(pluginBuildFile(plugin('git'))).toEqual({ sources: [], watch: [], catalogs: [], copy: [] });
  });

  it('fills the lists that are not named and refuses one the build does not know', () => {
    expect(pluginBuildFile(plugin('acme', '{"sources":["packages/acme/src"]}'))).toEqual({ sources: ['packages/acme/src'], watch: [], catalogs: [], copy: [] });
    expect(() => pluginBuildFile(plugin('odd', '{"copies":[]}'))).toThrow('copies');
  });

  it('collects what the dev loop watches over all plugins', () => {
    plugin('git');
    plugin('acme', '{"watch":["packages/acme/src/words"]}');
    expect(watchedForPlugins(root)).toEqual(['packages/acme/src/words']);
  });
});
