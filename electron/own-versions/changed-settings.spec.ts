import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changedSince, type ChangedSettings } from './changed-settings';
import { SettingsCopy } from './settings-copy';
import { versionDisk } from './version-files';

let root = '';
beforeEach(() => (root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-changed-'))));
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const write = (file: string, value: unknown): void => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), JSON.stringify(value));
};
/** Seals a key as the system does: other bytes at each save. */
let salt = 0;
const seal = (plain: string): string => `enc:v1:${Buffer.from(`${salt++}:${plain}`).toString('base64')}`;
const cipher = { decrypt: (sealed: Uint8Array) => Buffer.from(sealed).toString('utf8').replace(/^\d+:/, '') };

async function changed(before: Record<string, unknown>, now: Record<string, unknown>): Promise<ChangedSettings> {
  const places = { userData: path.join(root, 'data'), serviceHome: path.join(root, 'engine') };
  for (const [file, value] of Object.entries(before)) write(file, value);
  await new SettingsCopy(places, versionDisk).take(path.join(root, 'copy'));
  for (const [file, value] of Object.entries(now)) write(file, value);
  return changedSince({ copy: path.join(root, 'copy'), places, cipher, nameOfPlugin: (id) => (id === 'terminal' ? 'Terminal' : id) });
}

const CONFIG = 'data/app-config.json';

describe('the settings changed since a copy', () => {
  it('are named as Settings names them', async () => {
    const config = { version: 1, editor: { fontFamily: 'sans', textSize: 16 }, updates: { skippedVersion: null }, mcp: { keys: [{ name: 'a', key: seal('x'), lastUsed: null }] } };
    expect(await changed({ [CONFIG]: config }, { [CONFIG]: { ...config, editor: { fontFamily: 'serif', textSize: 17 }, updates: { skippedVersion: 'Drey 0.10.0-rc.3' }, mcp: { keys: [{ ...config.mcp.keys[0], lastUsed: '2026-12-25' }] } } })).toEqual({
      settings: ['Editor font', 'Text size'],
      keys: [],
    });
  });

  it('of a plugin and of Drey Service carry the name of theirs', async () => {
    const was = { 'data/plugins/terminal/config.json': { confirmClose: true }, 'engine/config.json': { 'service.idleMinutes': 5 } };
    expect(await changed(was, { 'data/plugins/assistant/config.json': { promptsSeeded: ['v'] }, 'data/plugins/terminal/config.json': { confirmClose: false }, 'engine/config.json': { 'service.idleMinutes': 9 } })).toEqual({ settings: ['Drey Service: Idle minutes', 'Terminal: Confirm close'], keys: [] });
  });

  it('name a changed key by itself, not one that was only sealed again, and never a value', async () => {
    const llm = (key: string): object => ({ llm: { apiKeys: { anthropic: seal(key) } }, tools: { webSearch: { apiKeys: { brave: seal('same') } } } });
    const found = await changed({ [CONFIG]: llm('old-key') }, { [CONFIG]: llm('new-key') });
    expect(found).toEqual({ settings: [], keys: ['API key'] });
    expect(JSON.stringify(found)).not.toMatch(/old-key|new-key|enc:v1/);
  });

  it('copy a sealed key as it lies there', async () => {
    const sealed = seal('secret');
    await changed({ [CONFIG]: { llm: { apiKeys: { anthropic: sealed } } } }, {});
    expect(fs.readFileSync(path.join(root, 'copy', 'drey', 'app-config.json'), 'utf8')).toBe(JSON.stringify({ llm: { apiKeys: { anthropic: sealed } } }));
  });
});
