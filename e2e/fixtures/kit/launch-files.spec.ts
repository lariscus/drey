import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installPlugins, registerVaults, writeAppConfig } from './launch-files';

describe('what a launch finds on disk', () => {
  let root: string;
  const json = (name: string): unknown => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-launch-files-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('registers the seeded vault under the name of its folder', () => {
    registerVaults(root, path.join(root, 'vault'), {}, root);
    expect(json('vault-config.json')).toEqual({ version: 2, vaults: [{ id: 'v-main', name: 'vault', path: path.join(root, 'vault') }], activeVaultId: 'v-main' });
  });

  it('writes extra vaults beside it; one without files is registered and not there', () => {
    registerVaults(root, path.join(root, 'vault'), { work: { 'a/b.md': 'x' }, gone: {} }, root);
    expect(json('vault-config.json')).toMatchObject({ vaults: [{ name: 'main' }, { id: 'v-work' }, { id: 'v-gone' }] });
    expect(fs.readFileSync(path.join(root, 'vault-work', 'a', 'b.md'), 'utf8')).toBe('x');
    expect(fs.existsSync(path.join(root, 'vault-gone'))).toBe(false);
  });

  it('installs a plugin where a user installs it, and leaves the sample plugin off', () => {
    installPlugins(root, { mine: { 'plugin.json': '{}' } });
    writeAppConfig(root, { editor: { fontFamily: 'mono' } });
    expect(fs.existsSync(path.join(root, 'plugins', 'mine', 'plugin.json'))).toBe(true);
    const config = json('app-config.json') as { editor: unknown; plugins: { disabled: string[] } };
    expect(config.editor).toEqual({ fontFamily: 'mono' });
    expect(config.plugins.disabled).toContain('sample');
  });
});
