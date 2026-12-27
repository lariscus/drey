import { beforeEach, describe, expect, it } from 'vitest';
import { dayNoteInstead } from '../daily';
import type { VaultStatus } from '../plugin-api/vault-types';
import type { VaultCallOptions, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

/** A project beside a notes folder: whoever writes a day's note writes it into the notes folder. */
const DAY = 'daily/2026/12/2026-12-27.md';
const THERE = 'journal/2026/12/2026-12-27.md';
const HOME = { vaultId: 'notes', dir: 'journal' };

let files: Map<string, string>;
let chosen: boolean;

const status = (id: string, active: boolean): VaultStatus => ({ id, name: id, path: `C:/${id}`, exists: true, active });
const vault = {
  listVaults: () => [status('project', true), status('notes', false)],
  getActiveVaultId: () => 'project',
  readFile: (path: string, id: string) => {
    const content = files.get(`${id}:${path}`);
    return content === undefined ? Promise.reject(Object.assign(new Error('gone'), { code: 'ENOENT' })) : Promise.resolve({ content, modifiedMs: 1 });
  },
  writeFile: (path: string, content: string, id: string) => {
    files.set(`${id}:${path}`, content);
    return Promise.resolve(2);
  },
  realPath: (path: string) => Promise.resolve(path),
  entryExists: () => Promise.resolve(false),
};
const deps = {
  vault,
  getTaskProvider: () => null,
  getConfig: () => ({ mcp: { yolo: true } }),
  announce: () => undefined,
  dayNotes: {
    home: () => (chosen ? HOME : null),
    elsewhere: ({ vaultId, path }: { vaultId: string; path: string }) => (chosen && vaultId === 'project' ? dayNoteInstead(path, { vaultId, dir: 'daily' }, HOME) : null),
  },
} as unknown as VaultToolDeps;

const call = async (name: string, args: Record<string, unknown>, options?: VaultCallOptions): Promise<string> =>
  (await new VaultTools(deps).call(name, args, options)).content.map(({ text }) => text).join('\n');
const writeTool = (options?: VaultCallOptions): string => new VaultTools(deps).list(options).find(({ name }) => name === 'vault_write')!.description;

describe('daily notes of a tool call', () => {
  beforeEach(() => {
    files = new Map();
    chosen = true;
  });

  it.each([DAY, 'daily/2026-12-27.md', 'Daily/2026-12/2026-12-27.md'])('writes a new note of a day named %s into the notes folder and says so', async (path) => {
    expect(await call('vault_write', { path, content: 'x\n', mode: 'append' })).toContain(`notes:${THERE}`);
    expect([...files.keys()]).toEqual([`notes:${THERE}`]);
  });

  it('reads and changes the note there under the name the model first used', async () => {
    files.set(`notes:${THERE}`, 'one\n');
    expect(await call('vault_read', { path: DAY })).toContain('1: one');
    await call('vault_edit', { path: DAY, edits: [{ old_text: 'one', new_text: 'two' }] });
    expect([...files]).toEqual([[`notes:${THERE}`, 'two\n']]);
  });

  it('goes on with a note the project has for the day, and leaves every other path alone', async () => {
    files.set(`project:${DAY}`, 'old\n');
    await call('vault_write', { path: DAY, content: 'new\n', mode: 'append' });
    await call('vault_write', { path: 'daily/ideas.md', content: 'x', mode: 'create' });
    expect([...files]).toEqual([[`project:${DAY}`, 'old\nnew\n'], ['project:daily/ideas.md', 'x']]);
  });

  it('writes nothing, and does not name the folder, when the call does not reach it', async () => {
    const answer = await call('vault_write', { path: DAY, content: 'x', mode: 'create' }, { scope: ['project'] });
    expect(answer).toMatch(/^Error: new daily notes are not kept in this folder/);
    expect(answer).not.toContain('journal');
    expect(files.size).toBe(0);
  });

  it('names the place at the tool only while a notes folder is chosen and in reach', () => {
    expect(writeTool()).toContain('Daily notes go to vault "notes": journal/<year>/<month>/<YYYY-MM-DD>.md.');
    expect(writeTool({ scope: ['project'] })).not.toContain('Daily notes go to');
    chosen = false;
    expect(writeTool()).not.toContain('Daily notes go to');
  });

  it('stays in the project while no notes folder is chosen', async () => {
    chosen = false;
    await call('vault_write', { path: DAY, content: 'x', mode: 'create' });
    expect([...files.keys()]).toEqual([`project:${DAY}`]);
  });
});
