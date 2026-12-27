import { describe, expect, it } from 'vitest';
import { heldRefusal, hostReadJudge, judgeReplay, NOT_JUDGED, type ReadJudge } from './replay-access';
import { recordedAttachments } from './conversation-binding';
import type { ChatNoteTurn } from '../shared/chat-note';

/**
 * ADR-0141 (review of the one read point, H1): the replay's files judged at the read point — in the vault each was
 * attached from, else the active one, never another; a host without a read point closes every file.
 */
function turn(overrides: Partial<ChatNoteTurn>): ChatNoteTurn {
  return { role: 'user', at: null, meta: {}, text: '', attachments: [], tool: [], context: [], contextStatus: null, start: 0, ...overrides };
}

describe('the replay at the read point', () => {
  it('judges each earlier file in its stored vault, else the active one, for the turn’s reader', async () => {
    const asked: Array<[string, string | undefined, boolean]> = [];
    const judge: ReadJudge = async (path, opts) => {
      asked.push([path, opts.vaultId, opts.mayReadPrivate]);
      return { closed: path === 'deny/x.md' ? 'closed' : null, private: path === 'p/q.md' };
    };
    const stored = { kind: 'note' as const, path: 'deny/x.md', vaultId: 'v2' };
    const turns = [
      turn({ attachments: [stored, { kind: 'note', path: 'a.md' }], meta: { selection: { path: 'p/q.md', vault: 'v3' } } }),
      turn({ role: 'assistant', text: 'A.' }),
    ];
    const access = await judgeReplay(turns, judge, { activeVaultId: 'v1', mayReadPrivate: false });
    expect(asked).toEqual([
      ['deny/x.md', 'v2', false],
      ['a.md', 'v1', false],
      ['p/q.md', 'v3', false],
      // Closed to this reader: only the owner's rule says whether it is Private.
      ['deny/x.md', 'v2', true],
      // Closed to a trusted one too: by its name, for it may be gone.
      ['deny/x.md', 'v2', true],
    ]);
    expect(access.closed(0, 'deny/x.md')).toBe('closed');
    expect(access.closed(0, 'a.md')).toBeNull();
    expect(access.quoteClosed(0)).toBe(false);
    expect(access.vaultOf(0, 'deny/x.md')).toBe('v2');
    expect(access.vaultOf(0, 'a.md')).toBe('v1');
    expect(access.private).toBe(true);
    expect(heldRefusal(access, false, false)).toBe('bound');
    expect(heldRefusal(access, true, false)).toBeNull();
  });

  it('refuses an unflagged turn while the lists cannot be read and earlier turns carried files; none carried, it runs', async () => {
    const closed: ReadJudge = async () => ({ closed: 'lists unread', private: false });
    const carried = await judgeReplay([turn({ attachments: [{ kind: 'note', path: 'a.md' }] })], closed, { activeVaultId: 'v1', mayReadPrivate: false });
    expect(heldRefusal(carried, false, true)).toBe('unchecked');
    expect(heldRefusal(carried, true, true)).toBeNull();
    const none = await judgeReplay([turn({ text: 'q' })], closed, { activeVaultId: 'v1', mayReadPrivate: false });
    expect(heldRefusal(none, false, true)).toBeNull();
  });

  it('judges a template by its place in the library, and closes a search that names no file', async () => {
    const judge: ReadJudge = async (path) => ({ closed: path === 'templates/retro.md' ? 'closed' : null, private: false });
    const calls = [
      ['template_read', { name: 'retro' }, '# Retro'],
      ['template_read', { name: 'open' }, '# Open'],
      ['vault_search', { query: 'x' }, 'something else'],
    ] as const;
    const tool = calls.flatMap(([name, args, content], at) => [{ kind: 'call' as const, id: `c${at}`, name, arguments: args }, { kind: 'result' as const, id: `c${at}`, content }]);
    const access = await judgeReplay([turn({ role: 'assistant', tool })], judge, { activeVaultId: 'v1', mayReadPrivate: false, templateAt: (name) => `templates/${name}.md` });
    expect([...access.stepsClosed(0)]).toEqual([0, 4]);
  });

  it('judges a picture a model looked at, shown or not; one that was not opened holds nothing', async () => {
    const judge: ReadJudge = async (path) => ({ closed: path === 'Health/letter.png' ? 'closed' : null, private: path === 'Health/letter.png' });
    const look = (at: number, path: string, content: string) => [{ kind: 'call' as const, id: `c${at}`, name: 'vault_look', arguments: { path } }, { kind: 'result' as const, id: `c${at}`, content }];
    const tool = [...look(0, 'Health/letter.png', 'Health/letter.png: shown to you'), ...look(1, 'a.png', 'a.png: shown to you'), ...look(2, 'Health/letter.png', 'Error: Health/letter.png is private')];
    const access = await judgeReplay([turn({ role: 'assistant', tool })], judge, { activeVaultId: 'v1', mayReadPrivate: false });
    expect([...access.stepsClosed(0)]).toEqual([0]);
    expect(heldRefusal(access, false, false)).toBe('bound');
  });

  it('a read point that fails closes the file', async () => {
    const failing = hostReadJudge({ judgeRead: () => Promise.reject(new Error('down')) });
    await expect(failing('a.md', { mayReadPrivate: true })).resolves.toEqual({ closed: NOT_JUDGED, private: false });
  });

  it('records each attachment with the vault main stamped, else the active vault', () => {
    const recorded = recordedAttachments(
      { note: { path: 'n.md', body: '', vaultId: 'v2' }, extraFiles: [{ path: 'e.md', body: '' }], images: ['i.png'], imageVaults: { 'i.png': 'v3' }, noteKey: null },
      'v1',
    );
    expect(recorded).toEqual([
      { kind: 'note', path: 'n.md', vaultId: 'v2' },
      { kind: 'note', path: 'e.md', vaultId: 'v1' },
      { kind: 'image', path: 'i.png', alt: '', vaultId: 'v3' },
    ]);
  });
});

describe('a file that is gone', () => {
  it('still binds the chat that read it while its folder is Private now', async () => {
    const asked: (string | undefined)[] = [];
    const judge: ReadJudge = async (path, { mayReadPrivate, of }) => {
      asked.push(of);
      if (of === 'name') {
        return { closed: mayReadPrivate ? null : 'private', private: mayReadPrivate && path.startsWith('health/') };
      }
      return { closed: `Error: ${path} does not exist.`, private: false };
    };
    const held = (path: string) => judgeReplay([turn({ attachments: [{ kind: 'note', path }] })], judge, { activeVaultId: 'v1', mayReadPrivate: false });
    expect(heldRefusal(await held('health/letter.md'), false, false)).toBe('bound');
    expect(asked).toEqual([undefined, undefined, 'name']);
    expect(heldRefusal(await held('open/a.md'), false, false)).toBeNull();
  });
});
