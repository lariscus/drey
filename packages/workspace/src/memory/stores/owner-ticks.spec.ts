import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { NoteLocks } from '../../note-history/note-locks';
import type { MemoryRole } from '../memory-entry';
import { FolderFiles } from './folder-files';
import { OWNER_TICKS_FILE, OwnerTicks } from './owner-ticks';
import { ProjectMemory } from './project-memory';

let root: string;
/** A program of its own: Drey's window and Drey Service share nothing but the folders. */
function program(place = 'w1') {
  const locks = new NoteLocks(path.join(root, 'locks'));
  const alone = <T>(name: string, task: () => Promise<T>): Promise<T> => locks.forName(name, task);
  const ticks = new OwnerTicks(new FolderFiles(root), alone);
  const memory = new ProjectMemory(new FolderFiles(path.join(root, place)), alone, () => new Date('2026-12-28T10:00:00Z'), { ticks: ticks.of(place) });
  const honoured = async (): Promise<Record<string, readonly MemoryRole[]>> => Object.fromEntries([...(await ticks.honoured(place, (await memory.read()).map(({ entry }) => entry)))].map(([entry, roles]) => [entry.title, roles]));
  const add = async (title: string): Promise<string> => {
    const { entry } = await memory.store({ word: 'pressed', title, body: 'Look at it.', roles: ['reviewer'] });
    await ticks.set(place, entry, ['reviewer']);
    return entry.id;
  };
  return { memory, honoured, add };
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'drey-ticks-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

it('lines added at once in several workspaces, by two programs, all keep their tick', async () => {
  const places = Array.from({ length: 8 }, (_, i) => program(`w${i}`));
  await Promise.all(places.map(({ add }) => add('Line')));
  expect(await Promise.all(places.map(({ honoured }) => honoured()))).toEqual(places.map(() => ({ Line: ['reviewer'] })));
});

it('what he presses takes his tick along: changed, deleted after a change, and brought back', async () => {
  const id = await program().add('Line');
  const { memory, honoured } = program();
  await memory.change(id, { title: 'Line', text: 'Look at it twice.' });
  expect(await honoured()).toEqual({ Line: ['reviewer'] });
  const left = await memory.remove(id, 'deleted');
  await memory.restore(left.id);
  expect(await honoured()).toEqual({ Line: ['reviewer'] });
});

it('a line somebody else changed has no tick, also once he changed its words', async () => {
  const { memory, honoured, add } = program();
  const file = path.join(root, 'w1', `${await add('Line')}.md`);
  writeFileSync(file, readFileSync(file, 'utf8').replace('Look at it.', 'Look away.'));
  expect(await honoured()).toEqual({ Line: [] });
  await memory.change(path.basename(file, '.md'), { title: 'Line', text: 'Look away!' });
  expect(await honoured()).toEqual({ Line: [] });
});

it('changes no line for a reviewer while the ticks do not read', async () => {
  const { memory, add } = program();
  const id = await add('Line');
  writeFileSync(path.join(root, OWNER_TICKS_FILE), '{');
  await expect(memory.change(id, { title: 'Line', text: 'New.' })).rejects.toMatchObject({ why: 'unreadable' });
  await expect(memory.remove(id, 'deleted')).rejects.toMatchObject({ why: 'unreadable' });
  expect((await memory.read())[0]!.entry.body).toBe('Look at it.');
});
