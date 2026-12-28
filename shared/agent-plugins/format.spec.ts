import { describe, expect, it } from 'vitest';
import { readManifest, readServers, withFolders } from '.';

const schema = (file: 'plugin' | 'mcp', version = '1.1.0') => `https://agent-plugins.org/schemas/${version}/${file}.schema.json`;
const manifest = (fields: object) => readManifest(JSON.stringify({ $schema: schema('plugin'), name: 'tides', ...fields }));
const servers = (mcpServers: object, version?: string) => readServers(JSON.stringify({ $schema: schema('mcp', version), mcpServers }), '1.1.0');
const one = (entry: object) => {
  const read = servers({ a: { type: 'stdio', command: 'node', ...entry } });
  return read.kind === 'refused' ? read.finding : (read.findings[0] ?? read.value[0]);
};

describe('plugin.json', () => {
  it('is read in both versions, and an unknown field is named and passed over', () => {
    expect(manifest({ $schema: schema('plugin', '1.0.0'), displayName: ' Tide\ntable ', icon: 'x' })).toEqual({
      kind: 'read',
      value: { form: '1.0.0', name: 'tides', title: 'Tide table' },
      findings: [{ at: 'plugin.json: icon', reason: 'unknown-field' }],
    });
  });

  it.each([
    ['a plugin of Drey, which names no form', { $schema: undefined }, '$schema', 'version'],
    ['a later version', { $schema: schema('plugin', '2.0.0') }, '$schema', 'version'],
    ['a name with two hyphens', { name: 'a--b' }, 'name', 'form'],
    ['a name that ends with a dot', { name: 'a.' }, 'name', 'form'],
    ['a field of another kind', { keywords: 'tides' }, 'keywords', 'form'],
  ])('refuses %s', (_, fields, field, reason) => {
    expect(manifest(fields)).toEqual({ kind: 'refused', finding: { at: `plugin.json: ${field}`, reason } });
  });
});

describe('mcp.json', () => {
  it('leaves a broken entry out by its name and keeps the others', () => {
    const read = servers({ b: { type: 'streamable-http', url: 'https://tides.example/mcp', headers: { 'X-Key': 'open' } }, a: { type: 'stdio', command: './run', port: 1 }, c: { type: 'sse', url: 'https://x.example' } });
    expect(read).toEqual({
      kind: 'read',
      value: [{ name: 'b', kind: 'http', url: 'https://tides.example/mcp', headers: { 'X-Key': 'open' } }],
      findings: [
        { at: 'mcp.json: a.port', reason: 'unknown-field' },
        { at: 'mcp.json: c.type', reason: 'transport' },
      ],
    });
  });

  it('has to name the version of its plugin.json', () => {
    expect(servers({}, '1.0.0')).toMatchObject({ kind: 'refused', finding: { reason: 'version' } });
  });

  it.each([
    ['two words as a command', { command: 'node x' }, 'command'],
    ['a command above the package', { command: './../x' }, 'command'],
    ['a full path as a command', { command: 'C:\\x.exe' }, 'command'],
    ['a folder of its own choice', { cwd: '/tmp' }, 'cwd'],
    ['a folder above the package', { cwd: '${PLUGIN_ROOT}/..' }, 'cwd'],
    ['the names the client sets', { env: { PLUGIN_DATA: 'x' } }, 'env'],
  ])('refuses %s', (_, entry, field) => {
    expect(one(entry)).toEqual({ at: `mcp.json: a.${field}`, reason: 'form' });
  });

  it('refuses an entry that would look different from what it is', () => {
    for (const sign of ['\u202e', '\u3164', '\u034f', '\u{e0101}']) {
      expect(one({ args: [`safe${sign}txt`] })).toEqual({ at: 'mcp.json: a', reason: 'hidden-signs' });
    }
  });

  it.each([
    ['http://tides.example/mcp', 'refused'],
    ['http://127.0.0.1:9/mcp', 'read'],
  ])('%s is %s', (url, outcome) => {
    const read = servers({ a: { type: 'streamable-http', url } });
    expect(read.kind === 'read' && read.value.length === 1 ? 'read' : 'refused').toBe(outcome);
  });

  it('puts the folders in once', () => {
    expect(withFolders('${PLUGIN_ROOT}:${PLUGIN_DATA}', { root: 'r${PLUGIN_DATA}', data: 'd' })).toBe('r${PLUGIN_DATA}:d');
  });
});
