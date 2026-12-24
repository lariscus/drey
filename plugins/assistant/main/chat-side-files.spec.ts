import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ChatSideFiles } from './chat-side-files';
import { DocumentSeenStore } from './document-seen-store';
import { sideFileDisk } from './side-file-disk';
import { TurnManifestStore } from '../../../shared/node/turn-manifest-store';

/** The two stores over real files: what is left on this machine once a chat is deleted. */
describe('what Drey keeps beside a chat', () => {
  let home: string;
  let seen: DocumentSeenStore;
  let manifests: TurnManifestStore;
  let present: Set<string>;
  let side: ChatSideFiles;
  let unreachable: boolean;

  const put = (vaultId: string, chat: string): string[] => {
    const files = [seen.fileOf(vaultId, chat), manifests.fileOf(vaultId, chat)];
    for (const file of files) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, 'the text of a note');
    }
    return files;
  };
  const there = (files: readonly string[]): boolean[] => files.map((file) => existsSync(file));

  beforeEach(() => {
    home = mkdtempSync(path.join(tmpdir(), 'drey-side-'));
    const files = { readFile: (file: string) => readFile(file, 'utf8'), writeFile: (file: string, text: string) => writeFile(file, text), mkdir: async (dir: string) => void (await mkdir(dir, { recursive: true })) };
    seen = new DocumentSeenStore({ root: path.join(home, 'document-seen'), files, log: () => undefined });
    manifests = new TurnManifestStore({ owner: 'assistant', root: path.join(home, 'turn-manifests'), files, log: () => undefined });
    present = new Set();
    unreachable = false;
    side = new ChatSideFiles({
      stores: [seen, manifests],
      notesIn: async (vaultId, under) => {
        if (unreachable) {
          throw new Error('the vault folder is not there');
        }
        return [...present].filter((note) => under === undefined || note.startsWith(`${vaultId}|${under}/`)).map((note) => note.slice(vaultId.length + 1));
      },
      disk: sideFileDisk,
      log: () => undefined,
    });
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  it('goes with the deleted chat, and only with that one', async () => {
    const gone = put('v1', 'chats/2026/12/a.md');
    const kept = [...put('v1', 'chats/2026/12/a b.md'), ...put('v1', 'chats/2026/12/a.b.md'), ...put('v2', 'chats/2026/12/a.md')];
    await side.forget('v1', 'chats/2026/12/a.md');
    expect(there(gone)).toEqual([false, false]);
    expect(there(kept)).toEqual(kept.map(() => true));
  });

  it('goes with the folder the chats lay in, not with one that only starts alike', async () => {
    const gone = put('v1', 'chats/2026/12/a.md');
    const kept = put('v1', 'chats/2026/120/a.md');
    await side.forget('v1', 'chats/2026/12');
    expect(there(gone)).toEqual([false, false]);
    expect(there(kept)).toEqual([true, true]);
  });

  it('stays while the chat is there: another program replaced its file', async () => {
    const files = put('v1', 'chats/a.md');
    present.add('v1|chats/a.md');
    await side.forget('v1', 'chats/a.md');
    await side.forget('v1', 'chats');
    expect(there(files)).toEqual([true, true]);
  });

  it('stays while the vault cannot be read: nothing says then that the chat is gone', async () => {
    const files = put('v1', 'chats/a.md');
    unreachable = true;
    await side.forget('v1', 'chats/a.md');
    expect(there(files)).toEqual([true, true]);
  });

  it('is never looked for outside the folder of the vault', async () => {
    const files = put('v1', 'chats/a.md');
    for (const at of ['', '.', '..', '../v1', '../../document-seen/v1/chats/../..']) {
      await side.forget('v2', at);
      await side.forget('v1', at);
    }
    expect(there(files)).toEqual([true, true]);
  });
});
