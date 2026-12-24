import { describe, expect, it } from 'vitest';
import { CONVERSATION_RECORD_REFUSAL, vaultAccessOf, type AccessWorkspace } from '../../shared/vault-tools';
import { judgeRead } from './judge-read';

/**
 * `ctx.vault.judgeRead` (SDK 1.189, ADR-0141): the read point's verdict on one vault file, judged where it really
 * lies — the read deny list, the workspaces' lists, a conversation's record — for a reader with or without the flag.
 */

const WORKSPACE: AccessWorkspace = {
  active: true,
  pia: { default: 'open', folders: { 'main/private': 'local', 'main/closed': 'none' } },
  sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }],
};

/** Where each existing path really lies; null = a link out of the vault; absent = no such file. */
const REAL: Record<string, string | null> = {
  'open/a.md': 'open/a.md',
  'open/to-private.md': 'private/p.md',
  'open/to-closed.md': 'closed/c.md',
  'open/to-key.md': '.ssh/id_rsa',
  'open/out.md': null,
  'open/scan.png': 'open/scan.png',
  'private/p.md': 'private/p.md',
  private: 'private',
  way: 'private',
  'way/p.md': 'private/p.md',
  'private/to-open.md': 'open/a.md',
  'closed/c.md': 'closed/c.md',
  'chats/old.md': 'chats/old.md',
  'chats/web.md': 'chats/web.md',
  'open/to-chat.md': 'chats/old.md',
};

function deps(workspaces: () => readonly AccessWorkspace[] = () => [WORKSPACE]) {
  return {
    readPoint: { readsPrivate: () => false, access: (flag: boolean) => vaultAccessOf(workspaces(), flag), route: () => ({ readsPrivate: false, check: () => undefined }) },
    vaultManager: {
      resolveVaultId: (id?: string) => {
        if (id !== undefined && id !== 'notes') {
          throw new Error('unknown vault');
        }
        return 'notes';
      },
      realPath: (path: string) => (path in REAL ? Promise.resolve(REAL[path] ?? null) : Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }))),
      readFile: (path: string) => Promise.resolve({ content: path === 'chats/web.md' ? '---\nreadForeign: ["example.org"]\n---\n' : '---\n---\n', modifiedMs: 1 }),
      listVaults: () => [],
      getActiveVaultId: () => 'notes',
      listAllVaults: () => [{ id: 'notes', name: 'Notes', path: '/n', exists: true, active: true }],
    },
  } as never;
}

const flagged = { mayReadPrivate: true };
const unflagged = { mayReadPrivate: false };

describe('judgeRead', () => {
  it('an open file is read by both readers and binds nothing', async () => {
    expect(await judgeRead(deps(), 'open/a.md', unflagged)).toEqual({ closed: null, private: false });
    expect(await judgeRead(deps(), 'open/a.md', flagged)).toEqual({ closed: null, private: false });
  });

  it('Private: closed without the flag; with it read and binding — judged where a link really leads', async () => {
    expect((await judgeRead(deps(), 'private/p.md', unflagged)).closed).toMatch(/"private\/" in "Notes" is private/);
    expect(await judgeRead(deps(), 'private/p.md', flagged)).toEqual({ closed: null, private: true });
    expect((await judgeRead(deps(), 'open/to-private.md', unflagged)).closed).toMatch(/is private/);
    expect(await judgeRead(deps(), 'open/to-private.md', flagged)).toEqual({ closed: null, private: true });
  });

  it('H3: a link in a Private folder to an open file is closed to a reader without the flag, and binds nobody', async () => {
    expect((await judgeRead(deps(), 'private/to-open.md', unflagged)).closed).toMatch(/is private/);
    expect(await judgeRead(deps(), 'private/to-open.md', flagged)).toEqual({ closed: null, private: false });
  });

  it('Deny and keys: closed for every reader, by name and by target', async () => {
    for (const path of ['closed/c.md', 'open/to-closed.md']) {
      expect((await judgeRead(deps(), path, flagged)).closed).toMatch(/is denied for you/);
    }
    expect((await judgeRead(deps(), 'open/to-key.md', flagged)).closed).toMatch(/on the read deny list/);
  });

  it('a binary file is not refused for being binary (an image for OCR)', async () => {
    expect(await judgeRead(deps(), 'open/scan.png', unflagged)).toEqual({ closed: null, private: false });
  });

  it('M2: a chat note is closed to a reader without the flag while a rule is Private, and binds a flagged one', async () => {
    for (const path of ['chats/old.md', 'open/to-chat.md']) {
      expect((await judgeRead(deps(), path, unflagged)).closed).toBe(CONVERSATION_RECORD_REFUSAL);
      expect(await judgeRead(deps(), path, flagged)).toEqual({ closed: null, private: true });
    }
    const noPrivate = deps(() => [{ ...WORKSPACE, pia: { default: 'open' } }]);
    expect(await judgeRead(noPrivate, 'chats/old.md', unflagged)).toEqual({ closed: null, private: false });
  });

  it('says of a file that is not there what it says of one that is: the folder is closed', async () => {
    for (const [there, gone] of [['private/p.md', 'private/none.md'], ['closed/c.md', 'closed/none.md'], ['way/p.md', 'way/none.md']]) {
      const said = await judgeRead(deps(), there!, unflagged);
      expect(said.closed, there).not.toBeNull();
      expect(await judgeRead(deps(), gone!, unflagged), gone).toEqual(said);
    }
    expect((await judgeRead(deps(), 'private/none.md', flagged)).closed).toMatch(/does not exist/);
  });

  it('never rejects: a missing file, a link out, a bad path, an unknown vault and unreadable lists are refused', async () => {
    expect((await judgeRead(deps(), 'open/gone.md', flagged)).closed).toMatch(/does not exist/);
    expect((await judgeRead(deps(), 'open/out.md', flagged)).closed).toMatch(/outside its folder/);
    expect((await judgeRead(deps(), '../x.md', flagged)).closed).toMatch(/not a file of this vault/);
    expect((await judgeRead(deps(), 'open/a.md', { vaultId: 'other', mayReadPrivate: true })).closed).toMatch(/not a file of this vault/);
    expect((await judgeRead(deps(() => { throw new Error('registry'); }), 'open/a.md', flagged)).closed).toMatch(/could not be read/);
    const unreadable = deps(() => [{ ...WORKSPACE, piaUnreadable: true }]);
    expect((await judgeRead(unreadable, 'open/a.md', flagged)).closed).toMatch(/denied/);
  });

  it('text from others (ADR-0152): a marked folder by name and by target, and the record of a chat that read some', async () => {
    const marked = deps(() => [{ ...WORKSPACE, pia: { default: 'open' }, foreign: ['main/closed'] }]);
    for (const [path, foreign] of [['closed/c.md', 'Notes/closed'], ['open/to-closed.md', 'Notes/closed'], ['chats/web.md', 'Notes/chats/web.md'], ['chats/old.md', undefined], ['open/a.md', undefined]] as const) {
      expect((await judgeRead(marked, path, unflagged)).foreign, path).toBe(foreign);
    }
  });

  it('outside a workspace: no folder gate, the deny list still holds', async () => {
    const none = deps(() => []);
    expect(await judgeRead(none, 'private/p.md', unflagged)).toEqual({ closed: null, private: false });
    expect((await judgeRead(none, 'open/to-key.md', unflagged)).closed).toMatch(/read deny list/);
  });
});
