import { describe, expect, it } from 'vitest';
import { vaultAccessOf, type AccessWorkspace } from '../../shared/vault-tools';
import { AttachmentGate, type AdmitOptions } from './attachment-gate';

/**
 * The one read point at the attachment gate (ADR-0141, review): who reads — a responder on Settings' connection or a
 * target on its own (`targetReadsPrivate`) — a conversation's record closed to a reader without the flag (M2), what
 * was admitted from a *Private* folder judged where it really lies (H3) and reported, and the vault main judged an
 * attachment in stamped on it.
 */

const WORKSPACE: AccessWorkspace = { active: true, pia: { default: 'open', folders: { 'main/private': 'local' } }, sources: [{ name: 'Notes', kind: 'main', vaultId: 'v1' }] };
const REAL: Record<string, string> = {
  'open/a.md': 'open/a.md',
  'open/pic.png': 'open/pic.png',
  'private/p.md': 'private/p.md',
  'private/pic.png': 'private/pic.png',
  'open/to-private.md': 'private/p.md',
  'private/to-open.md': 'open/a.md',
  'chats/old.md': 'chats/old.md',
  'open/to-chat.md': 'chats/old.md',
  'tickets/_meta/chat/s.md': 'tickets/_meta/chat/s.md',
};
const TEXT: Record<string, string> = { 'open/a.md': 'open text', 'private/p.md': 'private text', 'chats/old.md': 'an old answer', 'tickets/_meta/chat/s.md': 'a session' };

function gate(settingsFlag: boolean, workspace: AccessWorkspace = WORKSPACE): AttachmentGate {
  return new AttachmentGate({
    activeVaultId: () => 'v1',
    knowsVault: (id) => id === 'v1',
    readsPrivate: () => settingsFlag,
    access: (flag) => vaultAccessOf([workspace], flag),
    realPath: (_vault, path) => (path in REAL ? Promise.resolve(REAL[path]!) : Promise.reject(Object.assign(new Error('gone'), { code: 'ENOENT' }))),
    readFile: (_vault, path) => Promise.resolve(TEXT[path] ?? ''),
    otherNames: () => Promise.resolve(false),
    outside: () => Promise.resolve({ refusal: null, private: false }),
    chatsDirOf: () => 'chats',
  });
}

const file = (path: string) => ({ kind: 'file' as const, path });

describe('M2: a conversation record on the attachment path', () => {
  it('is closed to a reader without the flag while a rule is Private — by name and where a link leads', async () => {
    const { admitted, refused } = await gate(false).admit([file('chats/old.md'), file('tickets/_meta/chat/s.md'), file('open/to-chat.md')]);
    expect(admitted).toEqual([]);
    expect(refused).toEqual([
      { path: 'chats/old.md', reason: 'closed' },
      { path: 'tickets/_meta/chat/s.md', reason: 'closed' },
      { path: 'open/to-chat.md', reason: 'closed' },
    ]);
  });

  it('is read by a reader with the flag, and binds the turn', async () => {
    const result = await gate(true).admit([file('chats/old.md')]);
    expect(result.admitted).toEqual([{ kind: 'file', path: 'chats/old.md', text: 'an old answer', vaultId: 'v1' }]);
    expect(result.private).toBe(true);
  });

  it('is an ordinary file while no rule is Private', async () => {
    const result = await gate(false, { ...WORKSPACE, pia: { default: 'open' } }).admit([file('chats/old.md')]);
    expect(result.admitted).toHaveLength(1);
    expect(result.private).toBeUndefined();
  });
});

describe('H3: what came from a Private folder, judged where it really lies', () => {
  it('a Private file or a link into one binds a flagged turn; a link out of a Private folder to an open file does not', async () => {
    const flagged = gate(true);
    expect((await flagged.admit([file('private/p.md')])).private).toBe(true);
    expect((await flagged.admit([file('open/to-private.md')])).private).toBe(true);
    expect((await flagged.admit([{ kind: 'image', path: 'private/pic.png' }])).private).toBe(true);
    const out = await flagged.admit([file('private/to-open.md'), file('open/a.md'), { kind: 'image', path: 'open/pic.png' }]);
    expect(out.admitted).toHaveLength(3);
    expect(out.private).toBeUndefined();
  });

  it('a reader without the flag is refused them, and nothing binds', async () => {
    const result = await gate(false).admit([file('private/p.md'), file('open/to-private.md'), file('open/a.md')]);
    expect(result.refused.map((r) => r.reason)).toEqual(['closed', 'closed']);
    expect(result.private).toBeUndefined();
  });

  it('the note and a selection tell the caller (onPrivate)', async () => {
    let told = 0;
    const options: AdmitOptions = { onPrivate: () => void (told += 1) };
    expect(await gate(true).admitNote({ path: 'private/p.md', vaultId: 'v1' }, options)).toEqual({ note: { path: 'private/p.md', vaultId: 'v1', text: 'private text' } });
    expect(await gate(true).admitSelection('open/to-private.md', 'v1', options)).toBeNull();
    expect(told).toBe(2);
    await gate(true).admitNote({ path: 'open/a.md', vaultId: 'v1' }, options);
    await gate(true).admitSelection('open/a.md', 'v1', options);
    expect(told).toBe(2);
  });
});

describe('SDK 1.189: a target reads with its own connection’s flag', () => {
  it('a flagged target reads Private and binds; an unflagged one, or one without the option, is refused', async () => {
    const g = gate(false);
    const flagged = await g.admit([file('private/p.md')], { target: true, targetReadsPrivate: true });
    expect(flagged.admitted).toEqual([{ kind: 'file', path: 'private/p.md', text: 'private text', vaultId: 'v1' }]);
    expect(flagged.private).toBe(true);
    expect((await g.admit([file('private/p.md')], { target: true })).refused).toEqual([{ path: 'private/p.md', reason: 'closed' }]);
    expect((await gate(true).admit([file('private/p.md')], { target: true, targetReadsPrivate: false })).refused).toHaveLength(1);
  });
});

describe('SDK 1.189: the vault main judged an attachment in rides on it', () => {
  it('stamps the judge’s vault on files and images, over what a window wrote; a tab stays unstamped', async () => {
    const { admitted } = await gate(false).admit([
      { kind: 'file', path: 'open/a.md', vaultId: 'elsewhere' },
      { kind: 'image', path: 'open/pic.png', vaultId: 'elsewhere' },
      { kind: 'scratch', path: 'Untitled', text: 'typed', unsaved: true },
    ]);
    expect(admitted).toEqual([
      { kind: 'file', path: 'open/a.md', text: 'open text', vaultId: 'v1' },
      { kind: 'image', path: 'open/pic.png', vaultId: 'v1' },
      { kind: 'scratch', path: 'Untitled', text: 'typed' },
    ]);
  });
});
