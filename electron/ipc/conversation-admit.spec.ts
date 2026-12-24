import { describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (...args: unknown[]) => unknown>();
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler) } }));

import { IPC_CHANNELS } from '../../shared/ipc-api';
import type { AdmittedAttachments } from '../../shared/conversation';
import { vaultAccessOf, type AccessWorkspace } from '../../shared/vault-tools';
import { AttachmentGate, type ConversationChats, ConversationTurns } from '../conversation';
import { registerConversationHandlers } from './conversation-handlers';

/**
 * Milestone 937, M6 and M1: main's `conversation:admit` with a target's selections, through the
 * real handler, `ConversationTurns.refusedSelections` and the attachment gate — two vaults, the second with a *Local
 * only* folder. A target's model is its own: the selection rides only as its file would to a hosted model. Its vault
 * rides with it (M1); a file that is not there is refused — a tab key or another vault's path is no unsaved tab.
 */
const FILES: Record<string, Record<string, string>> = {
  v1: { 'open/a.md': 'an ordinary note', 'diary/d.md': 'CANARY-ADMIT-FILE-7e2b' },
  v2: { 'private/p.md': 'CANARY-ADMIT-4c1d', 'open/b.md': 'another note' },
};
const WORKSPACE: AccessWorkspace = {
  active: true,
  pia: { default: 'open', folders: { 'second/private': 'local', 'main/diary': 'local' } },
  sources: [
    { name: 'First', kind: 'main', vaultId: 'v1' },
    { name: 'second', kind: 'folder', vaultId: 'v2' },
  ],
};

function admitHandler(turns?: (turns: ConversationTurns) => void): (selections: unknown, attachments?: unknown, targetId?: unknown) => Promise<AdmittedAttachments> {
  handlers.clear();
  const gate = new AttachmentGate({
    activeVaultId: () => 'v1',
    knowsVault: (vaultId) => vaultId in FILES,
    readsPrivate: () => true,
    access: (local) => vaultAccessOf([WORKSPACE], local),
    realPath: (vaultId, path) => (FILES[vaultId]?.[path] === undefined ? Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' })) : Promise.resolve(path)),
    otherNames: () => Promise.resolve(false),
    outside: () => Promise.resolve({ refusal: null, private: false }),
    readFile: (vaultId, path) => {
      const text = FILES[vaultId]?.[path];
      return text === undefined ? Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' })) : Promise.resolve(text);
    },
  });
  const conversationTurns = new ConversationTurns(gate);
  turns?.(conversationTurns);
  registerConversationHandlers({ conversationTurns, conversationChats: {} as ConversationChats });
  const handler = handlers.get(IPC_CHANNELS.conversationAdmit)!;
  return async (selections, attachments = [], targetId?) => (await handler({}, attachments, selections, targetId)) as AdmittedAttachments;
}

describe('conversation:admit judges a target’s selections in main (M6, M1)', () => {
  it('a selection in the second vault’s Local only folder is refused there; one beside it rides', async () => {
    const admit = admitHandler();
    expect((await admit([{ path: 'private/p.md', vaultId: 'v2' }])).selections).toEqual([{ path: 'private/p.md', reason: 'closed' }]);
    expect((await admit([{ path: 'open/b.md', vaultId: 'v2' }, { path: 'open/a.md', vaultId: 'v1' }])).selections).toBeUndefined();
  });

  it('a selection that names its vault and a file missing there is refused, never an unsaved tab', async () => {
    const admit = admitHandler();
    expect((await admit([{ path: 'gone.md', vaultId: 'v1' }])).selections).toEqual([{ path: 'gone.md', reason: 'missing' }]);
    expect((await admit([{ path: 'v2::private/p.md' }])).selections?.[0]?.path).toBe('v2::private/p.md');
  });

  it('M3 (round 4): a never-saved tab, marked so by the window, has no folder — its selection rides', async () => {
    const admit = admitHandler();
    expect((await admit([{ path: 'Untitled 1', unsaved: true }])).selections).toBeUndefined();
    expect((await admit([{ path: 'Untitled 1.md', unsaved: true }])).selections).toBeUndefined();
  });

  it('M3 (round 4): a selection of no known vault and no never-saved mark is refused — vault B’s Local only file included', async () => {
    const admit = admitHandler();
    expect((await admit([{ path: 'private/p.md' }])).selections).toEqual([{ path: 'private/p.md', reason: 'outside' }]);
    expect((await admit([{ path: 'Untitled 1' }])).selections).toEqual([{ path: 'Untitled 1', reason: 'outside' }]);
    expect((await admit([{ path: 'open/a.md', unsaved: 'yes' }])).selections).toEqual([{ path: 'open/a.md', reason: 'outside' }]);
  });

  it('the name of the open document is judged like its text; a note no file holds yet and a picture may be named', async () => {
    const admit = admitHandler();
    const document = (path: string, vaultId: string) => admit([{ path, vaultId, named: true }]).then((one) => one.selections?.[0]?.reason);
    expect(await document('private/p.md', 'v2')).toBe('closed');
    expect(await document('private/new.md', 'v2')).toBe('closed');
    expect(await document('open/b.md', 'v2')).toBeUndefined();
    expect(await document('open/new.md', 'v2')).toBeUndefined();
    expect(await document('keys/id_rsa', 'v1')).toBe('secret');
  });

  it('malformed selections are dropped, an unknown vault is refused', async () => {
    const admit = admitHandler();
    expect((await admit('private/p.md')).selections).toBeUndefined();
    expect((await admit([{ path: 'open/b.md', vaultId: 'v9' }])).selections).toEqual([{ path: 'open/b.md', reason: 'outside' }]);
  });
});

/**
 * ADR-0141 (fix round): Pia's composer attachments reach her engine as text only, so no binding can judge them there —
 * main admits them as a reader without the flag, even when the connection carries it, and a *Private* file never rides.
 */
describe('conversation:admit refuses a target’s Private attachment in main', () => {
  it('a file in a Private folder is refused and its text is not read into the turn; one beside it rides', async () => {
    const admit = admitHandler();
    const admitted = await admit([], [{ kind: 'file', path: 'diary/d.md' }, { kind: 'file', path: 'open/a.md' }]);
    expect(admitted.refused).toEqual([{ path: 'diary/d.md', reason: 'closed' }]);
    expect(JSON.stringify(admitted.admitted)).not.toContain('CANARY-ADMIT-FILE-7e2b');
    expect(admitted.admitted.map((one) => ('path' in one ? one.path : ''))).toEqual(['open/a.md']);
  });
});

/**
 * SDK 1.189 (ADR-0141, review of the one read point): a target whose plugin registered a reader that may read *Private*
 * (Pia on a flagged connection) gets a Private attachment, read by main and marked `private`, so its conversation is
 * bound; a reader without the flag, one that rejects, or a target the window did not name gets it refused.
 */
describe('conversation:admit admits a Private attachment for a flagged target reader', () => {
  const PIA = 'tickets.mission-control';
  const files = [{ kind: 'file', path: 'diary/d.md' }, { kind: 'file', path: 'open/a.md' }];

  it('a flagged reader of the named target receives the Private file, marked private', async () => {
    const admit = admitHandler((turns) => turns.registerTargetReader(PIA, () => Promise.resolve(true)));
    const admitted = await admit([], files, PIA);
    expect(admitted.refused).toEqual([]);
    expect(admitted.private).toBe(true);
    expect(JSON.stringify(admitted.admitted)).toContain('CANARY-ADMIT-FILE-7e2b');
  });

  it('a flagged reader keeps a selection of a Private file, and it binds; an unflagged one has it refused', async () => {
    const flagged = admitHandler((turns) => turns.registerTargetReader(PIA, () => Promise.resolve(true)));
    const kept = await flagged([{ path: 'private/p.md', vaultId: 'v2' }], [], PIA);
    expect(kept.selections).toBeUndefined();
    expect(kept.private).toBe(true);
    const plain = await admitHandler((turns) => turns.registerTargetReader(PIA, () => Promise.resolve(false)))([{ path: 'private/p.md', vaultId: 'v2' }], [], PIA);
    expect(plain.selections).toEqual([{ path: 'private/p.md', reason: 'closed' }]);
    expect(plain.private).toBeUndefined();
  });

  it('an unflagged or failing reader, another target, or no target name: the Private file is refused, nothing marked', async () => {
    for (const reader of [() => Promise.resolve(false), () => Promise.reject(new Error('engine down'))]) {
      const admit = admitHandler((turns) => turns.registerTargetReader(PIA, reader));
      const admitted = await admit([], files, PIA);
      expect(admitted.refused).toEqual([{ path: 'diary/d.md', reason: 'closed' }]);
      expect(admitted.private).toBeUndefined();
    }
    const flagged = admitHandler((turns) => turns.registerTargetReader(PIA, () => Promise.resolve(true)));
    for (const target of ['someone.else', undefined, 42]) {
      const admitted = await flagged([], files, target);
      expect(admitted.refused, String(target)).toEqual([{ path: 'diary/d.md', reason: 'closed' }]);
      expect(JSON.stringify(admitted.admitted)).not.toContain('CANARY-ADMIT-FILE-7e2b');
    }
  });
});

describe('conversation:privacy asks the owner of the target (D-293)', () => {
  it('hands the chat to it, and answers unknown for anything that names none', async () => {
    admitHandler((turns) => turns.privacy.register('t.pia', async (chat) => (chat === 'a.md' ? 'private' : 'open')));
    const privacy = handlers.get(IPC_CHANNELS.conversationPrivacy)!;
    expect(await privacy({}, 't.pia', 'a.md')).toBe('private');
    expect(await privacy({}, 't.pia', '')).toBe('unknown');
    expect(await privacy({}, 't.other', 'a.md')).toBe('unknown');
  });
});
