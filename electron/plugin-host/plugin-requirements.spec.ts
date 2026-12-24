import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateManifest, type PluginManifest } from '../../shared/plugin-api';
import { hostVersions, pluginsStoppedBy, unmetRequirement } from './plugin-requirements';

const HOST = { sdk: { major: 2, minor: 3 }, drey: '0.9.1' };
const plugin = (requires?: { sdk: string; drey?: string }, apiVersion = Number(requires?.sdk.split('.')[0] ?? 2)): PluginManifest => ({
  id: 'x',
  name: 'Crew',
  version: '1.0.0',
  apiVersion,
  ...(requires !== undefined ? { requires } : {}),
});

describe('what a plugin needs of this Drey', () => {
  it('runs with its major from its minor on', () => {
    expect(unmetRequirement(plugin({ sdk: '2.0' }), HOST)).toBeNull();
    expect(unmetRequirement(plugin({ sdk: '2.3' }), HOST)).toBeNull();
    expect(unmetRequirement(plugin(), HOST)).toBeNull();
  });

  it('says which SDK is needed and which is there', () => {
    expect(unmetRequirement(plugin({ sdk: '2.4' }), HOST)).toBe('Crew needs plugin SDK 2.4. This Drey has 2.3.');
    expect(unmetRequirement(plugin({ sdk: '2.10' }), HOST)).toBe('Crew needs plugin SDK 2.10. This Drey has 2.3.');
    expect(unmetRequirement(plugin({ sdk: '3.0' }), HOST)).toBe('Crew needs plugin SDK 3.0. This Drey has 2.3.');
    expect(unmetRequirement(plugin({ sdk: '1.208' }), HOST)).toBe('Crew was made for plugin SDK 1.208 and does not run with 2.3, which this Drey has.');
    expect(unmetRequirement(plugin(undefined, 1), HOST)).toBe('Crew was made for plugin SDK 1.0 and does not run with 2.3, which this Drey has.');
  });

  it('compares Drey versions part by part; a pre-release counts as its release', () => {
    for (const drey of ['0.9', '0.9.1', '0.8.12']) {
      expect(unmetRequirement(plugin({ sdk: '2.0', drey }), HOST)).toBeNull();
    }
    expect(unmetRequirement(plugin({ sdk: '2.0', drey: '0.10' }), HOST)).toBe('Crew needs Drey 0.10. This is Drey 0.9.1.');
    expect(unmetRequirement(plugin({ sdk: '2.0', drey: '0.10' }), { ...HOST, drey: '0.10.0-nightly.3' })).toBeNull();
  });

  it('names the plugins a newer Drey would stop, not those that do not run now either', () => {
    const plugins = [plugin({ sdk: '2.1' }), { ...plugin({ sdk: '1.4' }), name: 'Old' }];
    expect(pluginsStoppedBy(plugins, HOST, { sdk: { major: 3, minor: 0 }, drey: '0.10.0-dev.1' })).toEqual(['Crew']);
    expect(pluginsStoppedBy(plugins, HOST, { sdk: { major: 2, minor: 4 }, drey: '0.10.0-dev.1' })).toEqual([]);
  });

  it('every plugin of this repository runs with this Drey', () => {
    const root = path.join(__dirname, '..', '..');
    const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string };
    for (const id of readdirSync(path.join(root, 'plugins'))) {
      const file = path.join(root, 'plugins', id, 'plugin.json');
      if (!existsSync(file)) continue;
      const read = validateManifest(JSON.parse(readFileSync(file, 'utf8')));
      expect('errors' in read ? read.errors : unmetRequirement(read.manifest, hostVersions(version)), id).toBeNull();
    }
  });
});
