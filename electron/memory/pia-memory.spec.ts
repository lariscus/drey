import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryPage } from './memory-page';
import { MemoryPlaces, type MemoryProject } from './memory-places';
import { PiaMemory } from './pia-memory';

const OPEN = { mayReadPrivate: false };
const LOCAL = { mayReadPrivate: true };
let root: string;
let project: MemoryProject | null;
let changed: ReturnType<typeof vi.fn<() => void>>;
let memory: PiaMemory;
let page: MemoryPage;
const project0 = (): string => path.join(root, 'cookbook', '.drey', 'memory');
const texts = async (query: string, reader = OPEN): Promise<readonly string[]> => (await memory.search(query, reader)).map(({ text }) => text);
const keep = (text: string, about: 'owner' | 'project', more: { private?: boolean; replaces?: string } = {}, reader = OPEN) => memory.keep({ text, about, words: 'said', private: false, ...more }, reader);

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'drey-pia-'));
  project = { id: 'w1', name: 'Cookbook', folder: path.join(root, 'cookbook'), right: 'open' };
  changed = vi.fn<() => void>();
  const places = new MemoryPlaces({ root: () => root, project: () => project, alone: (_name, task) => task(), now: () => new Date('2026-12-28T10:00:00Z') });
  memory = new PiaMemory({ places, changed, log: () => undefined });
  page = new MemoryPage(places, changed);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("Pia's memory", () => {
  it('keeps a line about him beside the workspaces and one about the project in its folder, and gives both to the next chat', async () => {
    await keep('ich arbeite freitags nie', 'owner');
    await keep('updates gehn nur per usb stick', 'project');
    expect(readFileSync(path.join(root, '.drey', 'pia', 'memory.md'), 'utf8')).toContain('ich arbeite freitags nie');
    expect(existsSync(path.join(project0(), '2026-12-28-updates-gehn-nur-per-usb-stick.md'))).toBe(true);
    expect(await memory.standing(OPEN)).toEqual({ owner: ['ich arbeite freitags nie'], ownerMore: 0, project: { name: 'Cookbook', titles: ['updates gehn nur per usb stick'], more: 0 }, private: 0 });
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('a corrected line takes the place of the old one, and Undo turns it round', async () => {
    await keep('Die Abnahme beim Kunden ist am 15. Januar 2027.', 'project');
    const sentence = 'der kunde hat angerufen, die abnahme ist jetzt am 29. januar';
    const { replaced } = await memory.older(sentence, '', OPEN);
    // The model says it is about him; the old line knows better.
    const reply = await keep(sentence, 'owner', { replaces: replaced!.id });
    expect(reply).toMatchObject({ ok: true, line: { about: 'project', text: sentence }, old: { text: 'Die Abnahme beim Kunden ist am 15. Januar 2027.' } });
    expect(await texts('abnahme')).toEqual([sentence]);
    if (reply.ok) {
      expect(await memory.undo(reply.change)).toMatchObject({ ok: true });
      expect(await texts('abnahme')).toEqual(['Die Abnahme beim Kunden ist am 15. Januar 2027.']);
      expect(await memory.undo(reply.change)).toMatchObject({ ok: false, why: 'gone' });
    }
  });

  it('gives what a private chat kept only to a model that may read private things, and writes nothing of it into the project', async () => {
    await keep('das gehalt von anna steigt im mai', 'project', { private: true }, LOCAL);
    await keep('ich suche eine neue stelle', 'owner', { private: true }, LOCAL);
    expect(existsSync(project0())).toBe(false);
    expect(await texts('')).toEqual([]);
    expect((await memory.standing(OPEN))?.private).toBe(0);
    expect(await memory.standing(LOCAL)).toMatchObject({ owner: [], project: { titles: [] }, private: 2 });
    expect(await memory.search('gehalt', LOCAL)).toMatchObject([{ private: true, about: 'project' }]);
    expect((await page.list()).map(({ about, lines }) => [about, lines.map((line) => line.private)])).toEqual([['owner', [true]], ['project', [true]]]);
  });

  it('a project that is private as a whole keeps its entries in its own folder, closed to other models', async () => {
    project = { ...project!, right: 'private' };
    expect(await keep('updates gehn nur per usb stick', 'project')).toMatchObject({ ok: false, why: 'no-place' });
    expect(await keep('updates gehn nur per usb stick', 'project', {}, LOCAL)).toMatchObject({ ok: true, line: { private: true } });
    expect(existsSync(project0())).toBe(true);
    expect((await memory.standing(OPEN))?.project).toBeNull();
  });

  it('the page changes, deletes and brings back', async () => {
    await keep('ich arbeite freitags nie', 'owner');
    const [first] = (await page.list())[0]!.lines;
    expect(await page.change(first!, { text: 'Ich arbeite montags nie.' })).toEqual({ ok: true });
    const [second] = (await page.list())[0]!.lines;
    expect(await page.remove(second!)).toEqual({ ok: true });
    expect(await page.remove(second!)).toEqual({ ok: false, why: 'gone' });
    expect((await page.list())[0]!.removed.map(({ text }) => text)).toEqual(['Ich arbeite montags nie.', 'ich arbeite freitags nie']);
    await page.restore(second!);
    expect((await page.list())[0]!.lines.map(({ text }) => text)).toEqual(['Ich arbeite montags nie.']);
  });
});
