import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { NoteHistoryStore } from './note-history-store';

/** A list of the history that cannot be read: nothing kept is forgotten for it, and a capture goes on. */
describe('NoteHistoryStore over a damaged list', () => {
  let root: string;
  let now: number;

  const open = (): NoteHistoryStore =>
    new NoteHistoryStore({ root, limits: () => ({ enabled: true, keepDays: 30, maxPerFile: 50 }), now: () => now, replace: (file, text) => fs.promises.writeFile(file, text, 'utf8') });
  const keep = async (relPath: string, content: string): Promise<boolean> => {
    now += 1000;
    return open().capture({ vaultId: 'v1', relPath, content, origin: 'app' });
  };
  const texts = async (relPath: string): Promise<(string | null)[]> => {
    const store = open();
    return Promise.all((await store.list('v1', relPath)).map((entry) => store.read('v1', relPath, entry.id)));
  };
  const index = (): string => path.join(root, 'v1', 'index.json');
  const folderOf = (relPath: string): string => path.join(root, 'v1', (JSON.parse(fs.readFileSync(index(), 'utf8')) as Record<string, string>)[relPath]!);

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-history-damage-'));
    now = 1_000_000_000_000;
    await keep('a.md', 'a one');
    await keep('b.md', 'b one');
  });

  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each(['{"a.md":"12', '', '[]', 'null'])('keeps the versions of every other note when the index is damaged (%j)', async (damaged) => {
    fs.writeFileSync(index(), damaged);
    expect(await texts('b.md')).toEqual(['b one']);
    expect(await keep('a.md', 'a two')).toBe(true);
    expect(await texts('a.md')).toEqual(['a two', 'a one']);
    expect(await texts('b.md')).toEqual(['b one']);
    const aside = fs.readdirSync(path.join(root, 'v1')).filter((name) => name.startsWith('index.json.damaged-'));
    expect(aside.map((name) => fs.readFileSync(path.join(root, 'v1', name), 'utf8'))).toEqual([damaged]);
  });

  it('keeps no version and changes nothing while the index cannot be read at all', async () => {
    const before = fs.readFileSync(index(), 'utf8');
    fs.renameSync(index(), `${index()}.away`);
    fs.mkdirSync(index()); // reading a folder fails with a code that is not "missing"
    expect(await keep('a.md', 'a two')).toBe(false);
    fs.rmdirSync(index());
    fs.renameSync(`${index()}.away`, index());
    expect(fs.readFileSync(index(), 'utf8')).toBe(before);
    expect(await texts('b.md')).toEqual(['b one']);
  });

  it.each(['[{"id":', '{}'])("finds a note's versions again when its list is damaged (%j)", async (damaged) => {
    await keep('a.md', 'a two');
    const list = path.join(folderOf('a.md'), 'entries.json');
    fs.writeFileSync(list, damaged);
    expect(await texts('a.md')).toEqual(['a two', 'a one']);
    expect(await keep('a.md', 'a three')).toBe(true);
    expect(await texts('a.md')).toEqual(['a three', 'a two', 'a one']);
    expect((await open().list('v1', 'a.md')).map((entry) => [entry.at, entry.origin, entry.bytes])).toEqual([
      [now, 'app', 7],
      [now - 1000, 'found', 5],
      [now - 3000, 'found', 5],
    ]);
  });

  it('writes the second index of a history that has none yet at the start', async () => {
    fs.rmSync(path.join(root, 'v1', 'index.last.json'), { force: true });
    await open().sweep();
    fs.writeFileSync(index(), 'x');
    expect(await texts('b.md')).toEqual(['b one']);
  });
});
