import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { MEMORY_DIR } from '../../packages/workspace/src/memory/memory-entry';
import { FolderFiles } from '../../packages/workspace/src/memory/stores/folder-files';
import { OwnerTicks } from '../../packages/workspace/src/memory/stores/owner-ticks';
import { ProjectMemory } from '../../packages/workspace/src/memory/stores/project-memory';
import { MemoryPage } from './memory-page';
import { MemoryPlaces } from './memory-places';

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'drey-memory-page-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('a line for the reviewer alone still reaches him after a change in the settings', async () => {
  const alone = <T>(_name: string, task: () => Promise<T>): Promise<T> => task();
  const now = (): Date => new Date('2026-12-28T10:00:00Z');
  const ticks = new OwnerTicks(new FolderFiles(path.join(root, 'home')), alone);
  const crew = new ProjectMemory(new FolderFiles(path.join(root, MEMORY_DIR)), alone, now);
  const { entry } = await crew.store({ word: 'pressed', title: 'Missing folders', body: 'Look at them.', roles: ['reviewer'] });
  await ticks.set('w1', entry, ['reviewer']);
  const project = { id: 'w1', name: 'Cookbook', folder: root, vaultId: 'v1', right: 'open' as const };
  const page = new MemoryPage(new MemoryPlaces({ root: () => null, project: () => project, alone, now, ticks }), () => undefined);
  expect(await page.change({ about: 'project', project: 'w1', private: false, id: entry.id }, { title: 'Missing folders', text: 'Look at them first.' })).toEqual({ ok: true });
  const [read] = await crew.read();
  expect((await ticks.honoured('w1', [read!.entry])).get(read!.entry)).toEqual(['reviewer']);
});

it('what waits for his word stands in one list, and each kind goes back to where it lies', async () => {
  const alone = <T>(_name: string, task: () => Promise<T>): Promise<T> => task();
  const now = (): Date => new Date('2026-12-28T10:00:00Z');
  const crew = new ProjectMemory(new FolderFiles(path.join(root, MEMORY_DIR)), alone, now);
  const correct = async (title: string) => {
    const { entry: old } = await crew.store({ word: 'pressed', title: `${title} by hand`, body: 'Always.' });
    return (await crew.store({ word: 'agent', by: 'run', title: `${title} by script`, body: 'It does it.', replaces: old.id })).entry.id;
  };
  const [release, backup] = [await correct('Release'), await correct('Back up')];
  const project = { id: 'w1', name: 'Cookbook', folder: root, vaultId: 'v1', right: 'open' as const };
  const did: unknown[] = [];
  const crewCard = {
    list: async () => [{ id: 'l-1', text: 'Tests before the interface.', from: 'Chat with Pia', date: '2026-12-27' }],
    settle: async (id: string, keep: boolean) => (did.push([id, keep]), keep ? null : 'The file is locked.'),
    changed: () => undefined,
  };
  const page = new MemoryPage(new MemoryPlaces({ root: () => null, project: () => project, alone, now }), () => void did.push('changed'), () => crewCard);

  const waiting = await page.waiting();
  expect(waiting).toContainEqual({ kind: 'proposed', id: 'l-1', private: false, title: 'Tests before the interface.', text: '', from: 'Chat with Pia', date: '2026-12-27' });
  expect(waiting).toContainEqual({ kind: 'correction', id: release, project: 'w1', private: false, title: 'Release by script', text: 'It does it.', replaces: 'Release by hand', date: '2026-12-28' });
  expect(waiting).toHaveLength(3);
  expect((await page.list()).flatMap(({ lines }) => lines.map(({ title }) => title)).sort()).toEqual(['Back up by hand', 'Release by hand']);

  const correction = { kind: 'correction', project: 'w1', private: false } as const;
  expect(await page.settle({ ...correction, id: release }, true)).toEqual({ ok: true });
  expect(await page.settle({ ...correction, id: release }, false)).toEqual({ ok: false, why: 'gone' }); // kept: Drop on the same row takes nothing away
  expect(await page.settle({ ...correction, id: backup }, false)).toEqual({ ok: true });
  expect((await crew.list()).map(({ title }) => title).sort()).toEqual(['Back up by hand', 'Release by script']);
  expect(did).toEqual(['changed', 'changed']);
  expect(await page.settle({ kind: 'proposed', id: 'l-1', private: false }, true)).toEqual({ ok: true });
  expect(await page.settle({ kind: 'proposed', id: 'l-1', private: false }, false)).toEqual({ ok: false, why: 'other', reason: 'The file is locked.' });
  expect(await page.settle({ ...correction, id: release }, true)).toEqual({ ok: false, why: 'gone' });
});

it('without a plugin that keeps such lines, and with one that fails, the corrections still stand there', async () => {
  const places = new MemoryPlaces({ root: () => null, project: () => null, alone: (_name, task) => task(), now: () => new Date() });
  expect(await new MemoryPage(places, () => undefined).waiting()).toEqual([]);
  const broken = { list: () => Promise.reject(new Error('no engine')), settle: async () => null, changed: () => undefined };
  expect(await new MemoryPage(places, () => undefined, () => broken).waiting()).toEqual([]);
});

it('a press reaches the project its line was shown for, whichever is in front by now', async () => {
  const alone = <T>(_name: string, task: () => Promise<T>): Promise<T> => task();
  const now = (): Date => new Date('2026-12-28T10:00:00Z');
  const folderOf = (id: string): string => path.join(root, id);
  const memoryOf = (id: string) => new ProjectMemory(new FolderFiles(path.join(folderOf(id), MEMORY_DIR)), alone, now);
  let front = 'a';
  const project = (id = front) => (id === 'gone' ? null : { id, name: id, folder: folderOf(id), vaultId: id, right: 'open' as const });
  const page = new MemoryPage(new MemoryPlaces({ root: () => null, project, alone, now }), () => undefined);
  const { entry: old } = await memoryOf('a').store({ word: 'pressed', title: 'By hand', body: 'Always.' });
  await memoryOf('a').store({ word: 'agent', by: 'run', title: 'By script', body: 'It does it.', replaces: old.id });
  await memoryOf('b').store({ word: 'pressed', title: 'By script', body: 'His own.' });
  const [waiting] = await page.waiting();
  const [line] = (await page.list()).flatMap(({ lines }) => lines);
  front = 'b';
  expect(await page.settle({ ...waiting!, project: 'gone' }, false)).toEqual({ ok: false, why: 'gone' });
  expect(await page.settle(waiting!, false)).toEqual({ ok: true });
  expect(await page.change(line!, { title: 'By hand', text: 'Mostly.' })).toEqual({ ok: true });
  expect((await memoryOf('a').list()).map(({ title, text }) => [title, text])).toEqual([['By hand', 'Mostly.']]);
  expect((await memoryOf('b').list()).map(({ title }) => title)).toEqual(['By script']);
});
