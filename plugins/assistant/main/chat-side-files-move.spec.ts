import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ChatSideFiles } from './chat-side-files';
import { sideFileDisk } from './side-file-disk';

/** One store over real files: what is kept for a chat follows it to its new place. */
describe('what Drey keeps beside a chat that moves', () => {
  let root: string;
  let present: Set<string>;
  let logged: string[];
  let side: ChatSideFiles;

  const fileOf = (vaultId: string, chat: string): string => path.join(root, vaultId, `${chat.replace(/\.md$/i, '')}.json`);
  const put = (vaultId: string, chat: string, text: string): void => {
    mkdirSync(path.dirname(fileOf(vaultId, chat)), { recursive: true });
    writeFileSync(fileOf(vaultId, chat), text);
  };
  const kept = (vaultId: string, chat: string): string | null => (existsSync(fileOf(vaultId, chat)) ? readFileSync(fileOf(vaultId, chat), 'utf8') : null);
  const at = (vaultId: string, chat: string) => ({ vaultId, path: chat });

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'drey-side-move-'));
    present = new Set();
    logged = [];
    side = new ChatSideFiles({
      stores: [{ root, fileOf }],
      notesIn: async (vaultId, under) => [...present].filter((note) => note.startsWith(`${vaultId}|${under === undefined ? '' : `${under}/`}`)).map((note) => note.slice(vaultId.length + 1)),
      disk: sideFileDisk,
      log: (message) => logged.push(message),
    });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('follows a renamed chat, and only that one', async () => {
    put('v1', 'chats/a.md', 'a');
    put('v1', 'chats/a b.md', 'other');
    await side.follow(at('v1', 'chats/a.md'), at('v1', 'chats/2027/new.md'));
    expect([kept('v1', 'chats/a.md'), kept('v1', 'chats/2027/new.md'), kept('v1', 'chats/a b.md')]).toEqual([null, 'a', 'other']);
  });

  it('follows into another vault', async () => {
    put('v1', 'chats/a.md', 'a');
    await side.follow(at('v1', 'chats/a.md'), at('v2', 'chats/a.md'));
    expect([kept('v1', 'chats/a.md'), kept('v2', 'chats/a.md')]).toEqual([null, 'a']);
  });

  it('follows a change of case only', async () => {
    put('v1', 'chats/a.md', 'a');
    present.add('v1|chats/A.md');
    await side.follow(at('v1', 'chats/a.md'), at('v1', 'chats/A.md'));
    expect(readdirSync(path.join(root, 'v1', 'chats'))).toEqual(['A.json']);
  });

  it('follows a folder; a file left there by a chat that is gone stays unless it is in the way', async () => {
    put('v1', 'chats/12/a.md', 'a');
    put('v1', 'chats/12/deep/b.md', 'b');
    put('v1', 'old/12/a.md', 'left over');
    put('v1', 'old/12/gone.md', 'left over');
    present.add('v1|old/12/a.md');
    await side.follow(at('v1', 'chats/12'), at('v1', 'old/12'));
    expect([kept('v1', 'old/12/a.md'), kept('v1', 'old/12/deep/b.md'), kept('v1', 'old/12/gone.md')]).toEqual(['a', 'b', 'left over']);
    expect(existsSync(path.join(root, 'v1', 'chats', '12'))).toBe(false);
  });

  it('never replaces the file of a chat while one still stands at the old place', async () => {
    put('v1', 'chats/a.md', 'a');
    put('v1', 'chats/b.md', 'b');
    present.add('v1|chats/a.md').add('v1|chats/b.md');
    await side.follow(at('v1', 'chats/a.md'), at('v1', 'chats/b.md'));
    expect([kept('v1', 'chats/a.md'), kept('v1', 'chats/b.md')]).toEqual(['a', 'b']);
    expect(logged).toHaveLength(1);
  });

  it('is moved before a deletion of the old path that is reported right after', async () => {
    put('v1', 'chats/a.md', 'a');
    const moved = side.follow(at('v1', 'chats/a.md'), at('v1', 'chats/b.md'));
    await Promise.all([moved, side.forget('v1', 'chats/a.md')]);
    expect(kept('v1', 'chats/b.md')).toBe('a');
  });

  it('keeps to the folder of the vault, and to a chat that is still a note', async () => {
    put('v1', 'chats/a.md', 'a');
    await side.follow(at('v1', 'chats/a.md'), at('v1', '../../x/a.md'));
    await side.follow(at('v1', 'chats/a.md'), at('v1', 'chats/a.txt'));
    expect(kept('v1', 'chats/a.md')).toBe('a');
  });
});
