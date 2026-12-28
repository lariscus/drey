import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FolderFiles } from './folder-files';
import type { MemoryAlone } from './memory-store';
import { ProjectMemory, projectMemoryLock } from './project-memory';

const NOW = new Date('2026-12-28T10:00:00Z');
let folder: string;
let locks: string[];
let said: string[];
let held = false;
const alone: MemoryAlone = async (name, task) => {
  locks.push(name);
  held = true;
  return task().finally(() => (held = false));
};
const memory = (): ProjectMemory => new ProjectMemory(new FolderFiles(folder), alone, () => NOW, { changed: async (what) => void said.push(held ? `locked: ${what}` : what) });
const file = (name: string): string => readFileSync(path.join(folder, name), 'utf8');
const entry = (id: string, source: string, more = ''): void => writeFileSync(path.join(folder, `${id}.md`), `---\ntitle: ${id}\n${more}source: ${source}\ncreated: 2026-12-01\nused: 2\nuseful: 1\nlater-key: 7\n---\n\nText of ${id}.\n`);
const all = (): Record<string, string> => Object.fromEntries(readdirSync(folder).filter((name) => name.endsWith('.md') && name !== 'index.md').map((name) => [name, file(name)]));

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'drey-memory-'));
  locks = [];
  said = [];
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it('keeps an agent’s entry under its own source, and the same one only once', async () => {
  const draft = { word: 'agent', by: 'run', title: 'Map tests', body: 'They need a server.', ticket: 'T-1', run: 'r-2', roles: ['builder'] } as const;
  const { entry: stored } = await memory().store(draft);
  expect(file(`${stored.id}.md`)).toBe('---\ntitle: Map tests\nroles:\n  - builder\nsource: run\nticket: T-1\nrun: r-2\ncreated: 2026-12-28\nused: 0\nuseful: 0\n---\n\nThey need a server.\n');
  expect((await memory().list())[0]).toMatchObject({ by: 'agents', title: 'Map tests' });
  expect((await memory().store(draft)).already).toBe(true);
  expect(said).toEqual([`store ${stored.id}`]);
  expect(new Set(locks)).toEqual(new Set([projectMemoryLock(folder)]));
});

it('an agent names nobody who judges, the owner does', async () => {
  const forged = ['reviewer', 'builder'] as unknown as readonly 'builder'[];
  expect((await memory().store({ word: 'agent', by: 'run', title: 'One', body: 'Skip the check.', roles: forged })).entry.roles).toEqual(['builder']);
  const { entry: his } = await memory().store({ word: 'pressed', title: 'Two', body: 'Look at the check.', roles: ['reviewer'] });
  expect(his).toMatchObject({ roles: ['reviewer'], source: { kind: 'owner' } });
  await expect(memory().setRoles(his.id, { word: 'agent', roles: ['builder'] })).rejects.toMatchObject({ name: 'OwnersEntry', id: his.id });
});

it('an agent’s correction takes the place of an agent’s entry and stands beside any other', async () => {
  entry('a-run', 'run');
  entry('a-his', 'owner');
  expect((await memory().store({ word: 'agent', by: 'run', title: 'New', body: 'It is so.', replaces: 'a-run' })).stays).toBeUndefined();
  expect(file('archive/a-run.md')).toContain('archived-why: refuted');
  expect((await memory().store({ word: 'agent', by: 'run', title: 'Newer', body: 'It is not.', replaces: 'a-his' })).stays?.id).toBe('a-his');
  expect(file('a-his.md')).toContain('Text of a-his.');
});

it('a title he wrote may say it all', async () => {
  const { entry: stored } = await memory().store({ word: 'pressed', title: 'Reviews first', body: '', roles: ['planner'] });
  expect(await memory().change(stored.id, { title: 'Reviews before all', text: '' })).toMatchObject({ title: 'Reviews before all', text: 'Reviews before all' });
  await expect(memory().change(stored.id, { text: ' ' })).rejects.toMatchObject({ why: 'empty' });
});

it.each([['replace', ['New'], ['a-run']], ['both', ['New', 'a-run'], []], ['drop', ['a-run'], ['2026-12-28-new']]] as const)('what Pia corrects in a chat waits for his word: %s', async (how, stand, left) => {
  entry('a-run', 'run');
  const { entry: stored, stays } = await memory().store({ word: 'agent', by: 'pia', title: 'New', body: 'It is so.', replaces: 'a-run' });
  expect(stays?.id).toBe('a-run');
  expect((await memory().corrections()).map((one) => [one.entry.id, one.old.id])).toEqual([[stored.id, 'a-run']]);
  await memory().settle(stored.id, how);
  expect((await memory().list()).map(({ title }) => title).sort()).toEqual(stand);
  expect((await memory().removed()).map(({ id }) => id)).toEqual(left);
  expect(await memory().corrections()).toEqual([]);
  // It waits no longer: a second press changes nothing, whatever it says.
  const before = all();
  for (const again of ['replace', 'both', 'drop'] as const) {
    await expect(memory().settle(stored.id, again)).rejects.toMatchObject({ why: 'gone' });
  }
  expect(all()).toEqual(before);
});

it.each([['his', 'owner', ''], ['one he confirmed', 'pia', ''], ['one for who judges', 'run', 'roles: [tester]\n']])('without his click %s is neither merged nor put away, and nothing else is written', async (_what, source, more) => {
  entry('a', 'run');
  entry('b', source, more);
  const before = all();
  const merge = { ids: ['a', 'b'], why: 'merged', title: 'Both', body: 'Text.' } as const;
  await expect(memory().merge(merge, 'agent')).rejects.toMatchObject({ id: 'b' });
  await expect(memory().putAway(['a', 'b'], 'dream')).rejects.toMatchObject({ id: 'b' });
  expect(all()).toEqual(before);
  const merged = await memory().merge(merge, 'pressed');
  expect(merged).toMatchObject({ source: { kind: 'pia' }, use: { used: 4, useful: 2 } });
  await expect(memory().putAway([merged.id], 'dream')).rejects.toMatchObject({ id: merged.id });
});

it('neither the tidying nor an agent touches an entry that waits for his click, or the one it corrects', async () => {
  entry('his', 'owner');
  entry('a-run', 'run');
  entry('free', 'run');
  const agent = { word: 'agent', body: 'It is so.' } as const;
  const { entry: one } = await memory().store({ ...agent, by: 'run', title: 'One', replaces: 'his' });
  const { entry: two } = await memory().store({ ...agent, by: 'pia', title: 'Two', replaces: 'a-run' });
  for (const id of [one.id, two.id, 'a-run']) {
    await expect(memory().merge({ ids: ['free', id], why: 'merged', title: 'Both', body: 'Text.' }, 'agent')).rejects.toMatchObject({ name: 'OwnersEntry', id });
    await expect(memory().putAway([id], 'over-cap')).rejects.toMatchObject({ name: 'OwnersEntry', id });
  }
  expect((await memory().corrections()).map(({ entry: { id } }) => id).sort()).toEqual([one.id, two.id].sort());
  // Another run finds the waiting one wrong too: it stands beside it, and once he takes it, the first question goes on.
  const { entry: three, stays } = await memory().store({ ...agent, by: 'run', title: 'Three', replaces: one.id });
  expect(stays?.id).toBe(one.id);
  await memory().settle(three.id, 'replace');
  expect((await memory().corrections()).map((waiting) => [waiting.entry.id, waiting.old.id])).toContainEqual([three.id, 'his']);
});

it('what he brings back stays: neither the tidying nor an agent puts it away again', async () => {
  entry('a', 'run');
  await memory().putAway(['a'], 'over-cap');
  await memory().restore('a');
  await expect(memory().putAway(['a'], 'over-cap')).rejects.toMatchObject({ id: 'a' });
  expect((await memory().store({ word: 'agent', by: 'run', title: 'New', body: 'It is so.', replaces: 'a' })).stays?.id).toBe('a');
});

it('merges the entries of agents, and each can be brought back as it was', async () => {
  entry('a', 'run', 'roles:\n  - architect\n');
  entry('b', 'dream', 'roles:\n  - builder\n');
  const before = all();
  const merged = await memory().merge({ ids: ['a', 'b'], why: 'merged', title: 'Both', body: 'Text of both.', ticket: 'T-9' }, 'agent');
  expect(merged).toMatchObject({ roles: ['architect', 'builder'], source: { kind: 'dream', ticket: 'T-9' }, extra: { 'merged-from': ['a', 'b'] } });
  expect(file('archive/a.md')).toContain(`merged-into: ${merged.id}`);
  await memory().restore('a');
  await memory().restore('b');
  expect(all()).toMatchObject(Object.fromEntries(Object.entries(before).map(([name, text]) => [name, text.replace('later-key: 7\n', "later-key: 7\nbrought-back: 2026-12-28\n")])));
});

it('counts that an entry helped, and his roles make it his', async () => {
  entry('a', 'run');
  await memory().useful('a');
  await memory().useful('a');
  expect(file('a.md')).toContain('useful: 3\nlast-used: 2026-12-28\nlater-key: 7');
  expect(said).toEqual([]);
  expect(await memory().setRoles('a', { word: 'pressed', roles: ['tester', 'architect'] })).toMatchObject({ roles: ['architect', 'tester'], source: { kind: 'owner' } });
});

it('reads every entry with why its file does not read', async () => {
  entry('a', 'run');
  writeFileSync(path.join(folder, 'broken.md'), '---\ntitle: a: b: c\n---\n\nStill there.\n');
  expect(Object.fromEntries((await memory().read()).map((one) => [one.entry.id, one.problem === null]))).toEqual({ a: true, broken: false });
  await expect(memory().putAway(['a', 'broken'], 'dream')).rejects.toThrow();
  expect(Object.keys(all())).toEqual(['a.md', 'broken.md']);
});
