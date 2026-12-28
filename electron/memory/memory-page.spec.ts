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
  expect(await page.change({ about: 'project', private: false, id: entry.id }, { title: 'Missing folders', text: 'Look at them first.' })).toEqual({ ok: true });
  const [read] = await crew.read();
  expect((await ticks.honoured('w1', [read!.entry])).get(read!.entry)).toEqual(['reviewer']);
});
