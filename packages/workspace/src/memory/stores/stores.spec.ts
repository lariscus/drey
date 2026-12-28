import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FolderFiles } from './folder-files';
import type { MemoryAlone } from './memory-store';
import { OwnerMemory } from './owner-memory';
import { ProjectMemory } from './project-memory';

const NOW = new Date('2026-12-28T10:00:00Z');
const alone: MemoryAlone = (_name, task) => task();
let folder: string;
const file = (name: string): string => readFileSync(path.join(folder, name), 'utf8');
const put = (name: string, text: string): void => writeFileSync(path.join(folder, name), text);

beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'drey-memory-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('the lines about the owner', () => {
  const OLD = '# Memory\n\n- 2026-11-09 · you · never touch the generated client [pinned]\na line by hand\n- 2026-11-09 · T-0102 · ben/sonnet · run the own script\n';
  const memory = (): OwnerMemory => new OwnerMemory(new FolderFiles(folder), alone, () => NOW);

  it('keeps a sentence beside what stands there, byte for byte, and only once', async () => {
    put('memory.md', OLD);
    const { item } = await memory().keep('Ich arbeite freitags nie.', 'said');
    expect(file('memory.md')).toBe(`${OLD}- 2026-12-28 · — · you/conversation · Ich arbeite freitags nie.\n`);
    expect(item).toMatchObject({ about: 'owner', by: 'owner', text: 'Ich arbeite freitags nie.' });
    expect((await memory().keep('ich arbeite  freitags nie', 'said')).already).toBe(true);
    expect((await memory().list()).map(({ text }) => text)).toEqual(['never touch the generated client', 'Ich arbeite freitags nie.', 'run the own script', 'a line by hand']);
  });

  it('a line that left comes back as it was, the mark Always included', async () => {
    put('memory.md', OLD);
    const [pinned] = await memory().list();
    await memory().remove(pinned!.id, 'deleted');
    expect(file('memory-removed.md')).toContain('- 2026-12-28 deleted · 2026-11-09 · you · never touch the generated client [pinned]');
    expect((await memory().removed())[0]).toMatchObject({ id: pinned!.id, left: '2026-12-28' });
    await memory().restore(pinned!.id);
    expect((await memory().list())[0]).toEqual(pinned);
    const marked = file('memory.md');
    await memory().always(pinned!.id, false);
    expect(file('memory.md')).toBe(marked.replace(' [pinned]', ''));
    expect(await memory().always(pinned!.id, true)).toEqual(pinned);
    expect(file('memory.md')).toBe(marked);
    expect(await memory().removed()).toEqual([]);
  });

  it('keeps the rows of the lines that left it does not know', async () => {
    put('memory.md', OLD);
    put('memory-removed.md', '# Lines that left the memory\n\n- 2026-11-01 merged · a row of a later Drey\n- 2026-11-02 deleted · 2026-10-01 · you · old\n');
    await memory().remove((await memory().list())[1]!.id, 'replaced');
    expect(file('memory-removed.md')).toBe('# Lines that left the memory\n\n- 2026-11-01 merged · a row of a later Drey\n- 2026-11-02 deleted · 2026-10-01 · you · old\n- 2026-12-28 edited · 2026-11-09 · T-0102 · ben/sonnet · run the own script\n');
    expect(await memory().removed()).toHaveLength(2);
  });

  it('writes nothing over a file that is no UTF-8', async () => {
    writeFileSync(path.join(folder, 'memory.md'), Buffer.from([0x2d, 0x20, 0xfc, 0x0a]));
    await expect(memory().keep('Something new here.', 'said')).rejects.toMatchObject({ why: 'unreadable' });
    expect(readdirSync(folder)).toEqual(['memory.md']);
  });
});

describe('the entries of a project', () => {
  const RUN = '---\ntitle: Abnahme beim Kunden\nsource: run\nticket: T-0042\ncreated: 2026-12-01\nused: 4\nuseful: 1\nlater-key: 7\n---\n\nDie Abnahme ist am 15. Januar.\n';
  const memory = (): ProjectMemory => new ProjectMemory(new FolderFiles(folder), alone, () => NOW);

  it('replaces an agent’s entry and brings it back with every key it had', async () => {
    put('2026-12-01-abnahme.md', RUN);
    const { item } = await memory().keep('die abnahme ist jetzt am 29. januar', 'said');
    const old = await memory().remove('2026-12-01-abnahme', 'replaced', item.id);
    expect(item.id).toBe('2026-12-28-die-abnahme-ist-jetzt-am-29-januar');
    expect(file('index.md')).toContain(item.id);
    expect(file('index.md')).not.toContain('2026-12-01-abnahme');
    expect(file('archive/2026-12-01-abnahme.md')).toContain(`merged-into: ${item.id}`);
    await memory().restore(old.id);
    expect(file('2026-12-01-abnahme.md')).toBe(RUN.replace('later-key: 7\n', "later-key: 7\nbrought-back: 2026-12-28\n"));
    expect(await memory().removed()).toEqual([]);
  });

  it('keeps the old text of an entry he changes, and both come to stand when it is brought back', async () => {
    put('2026-12-01-abnahme.md', RUN);
    await memory().change('2026-12-01-abnahme', { title: 'Abnahme', text: 'Die Abnahme ist am 29. Januar.' });
    const [old] = await memory().removed();
    expect(old).toMatchObject({ text: 'Die Abnahme ist am 15. Januar.', left: '2026-12-28' });
    await memory().restore(old!.id);
    expect((await memory().list()).map(({ text }) => text).sort()).toEqual(['Die Abnahme ist am 15. Januar.', 'Die Abnahme ist am 29. Januar.']);
    expect(await memory().removed()).toEqual([]);
  });

  it('counts a read once a day', async () => {
    put('2026-12-01-abnahme.md', RUN);
    await memory().used(['2026-12-01-abnahme']);
    await memory().used(['2026-12-01-abnahme']);
    expect(file('2026-12-01-abnahme.md')).toContain('used: 5\nuseful: 1\nlast-used: 2026-12-28');
  });

  it('shows an entry whose header is broken and never writes over it', async () => {
    mkdirSync(path.join(folder, 'archive'));
    put('2026-12-01-broken.md', '---\ntitle: a: b: c\n---\n\nStill his words.\n');
    expect((await memory().list())[0]).toMatchObject({ text: 'Still his words.' });
    await expect(memory().remove('2026-12-01-broken', 'deleted')).rejects.toMatchObject({ why: 'unreadable' });
  });
});
