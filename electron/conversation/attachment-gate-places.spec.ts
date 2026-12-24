import { describe, expect, it } from 'vitest';
import { vaultAccessOf, type AccessWorkspace } from '../../shared/vault-tools';
import type { OutsideVerdict } from '../access/outside-path';
import { AttachmentGate, type AdmitOptions, type AttachmentGatePorts } from './attachment-gate';

/** Where a turn's text really comes from: a file outside the vaults, one with a second name on disk, a tab whose folder is a link. */
const WORKSPACE: AccessWorkspace = { active: true, pia: { default: 'open', folders: { 'main/private': 'local', 'main/closed': 'none' } }, sources: [{ name: 'Notes', kind: 'main', vaultId: 'v1' }] };
const REAL: Record<string, string> = { 'open/a.md': 'open/a.md', 'open/twice.md': 'open/twice.md', 'open/twice.png': 'open/twice.png', way: 'private', open: 'open', chats: 'chats' };
const OUTSIDE: Record<string, OutsideVerdict> = {
  'D:/other/private/p.md': { refusal: null, private: true },
  'D:/other/deny/d.md': { refusal: 'closed', private: false },
};

function gate(reads = true, more: Partial<AttachmentGatePorts> = {}): { readonly value: AttachmentGate; readonly asked: [string, boolean][] } {
  const asked: [string, boolean][] = [];
  const value = new AttachmentGate({
    activeVaultId: () => 'v1',
    knowsVault: (id) => id === 'v1',
    readsPrivate: (model) => reads && model !== 'other:cloud',
    access: (flag) => vaultAccessOf([WORKSPACE], flag),
    realPath: (_vault, path) => (path in REAL ? Promise.resolve(REAL[path]!) : Promise.reject(Object.assign(new Error('gone'), { code: 'ENOENT' }))),
    readFile: () => Promise.resolve('from disk'),
    otherNames: (_vault, path) => Promise.resolve(path.startsWith('open/twice')),
    outside: (path, mayReadPrivate) => (asked.push([path, mayReadPrivate]), Promise.resolve(OUTSIDE[path] ?? { refusal: null, private: false })),
    ...more,
  });
  return { value, asked };
}

/** What became of it: the reason, or whether it bound the turn. */
async function outcome(run: (options: AdmitOptions) => Promise<unknown>, options: AdmitOptions = {}): Promise<string> {
  let bound = false;
  const verdict = (await run({ ...options, onPrivate: () => (bound = true) })) as { reason?: string; refused?: { reason: string } } | null;
  return verdict?.reason ?? verdict?.refused?.reason ?? (bound ? 'private' : 'open');
}

describe('a file opened from outside the vaults', () => {
  it('is judged by the workspaces that hold it, for the model that reads it, and binds the turn when it is Private', async () => {
    const { value, asked } = gate();
    const note = (path: string, options?: AdmitOptions): Promise<string> => outcome((all) => value.admitNote({ path, external: true, text: 'text' }, all), options);
    expect(await Promise.all([note('D:/other/private/p.md'), note('D:/other/deny/d.md'), note('D:/plain.md')])).toEqual(['private', 'closed', 'open']);
    await note('D:/plain.md', { model: 'other:cloud' });
    await note('D:/plain.md', { target: true });
    await note('D:/plain.md', { target: true, targetReadsPrivate: true });
    expect(asked.map(([, reads]) => reads)).toEqual([true, true, true, false, false, true]);
  });

  it('and so is a selection of it', async () => {
    const { value } = gate();
    const selection = (path: string): Promise<string> => outcome((all) => value.admitSelection(path, undefined, all));
    expect(await Promise.all([selection('D:/other/private/p.md'), selection('D:/other/deny/d.md'), selection('D:/plain.md')])).toEqual(['private', 'closed', 'open']);
  });

  it('a file whose text the window did not send is still missing', async () => {
    expect(await outcome((all) => gate().value.admitNote({ path: 'D:/plain.md', external: true }, all))).toBe('missing');
  });
});

describe('a file with a second name on disk', () => {
  it('does not ride by its open text either: note, tab, selection, attachment, image', async () => {
    const { value } = gate();
    expect(await outcome((all) => value.admitNote({ path: 'open/twice.md', vaultId: 'v1', text: 'edited' }, all))).toBe('linked');
    expect(await outcome((all) => value.admitSelection('open/twice.md', 'v1', all))).toBe('linked');
    const { refused } = await value.admit([{ kind: 'scratch', path: 'open/twice.md', text: 'edited' }, { kind: 'file', path: 'open/twice.md' }, { kind: 'image', path: 'open/twice.png' }]);
    expect(refused.map((one) => one.reason)).toEqual(['linked', 'linked', 'linked']);
    expect(await outcome((all) => value.admitNote({ path: 'open/a.md', vaultId: 'v1', text: 'edited' }, all))).toBe('open');
  });

  it('one that cannot be asked is left out', async () => {
    const { value } = gate(true, { otherNames: () => Promise.reject(Object.assign(new Error('locked'), { code: 'EBUSY' })) });
    expect(await outcome((all) => value.admitNote({ path: 'open/a.md', vaultId: 'v1', text: 'edited' }, all))).toBe('unreadable');
  });
});

describe('a tab no file holds, whose folder is a link into Private', () => {
  it('binds the turn: as the note, as a selection, as an attachment, and a note gone on disk', async () => {
    const { value } = gate();
    expect(await outcome((all) => value.admitNote({ path: 'way/new', text: 'draft' }, all))).toBe('private');
    expect(await outcome((all) => value.admitNote({ path: 'way/gone.md', vaultId: 'v1', text: 'draft' }, all))).toBe('private');
    expect(await outcome((all) => value.admitSelection('way/new', undefined, all))).toBe('private');
    expect((await value.admit([{ kind: 'scratch', path: 'way/new', text: 'draft', unsaved: true }])).private).toBe(true);
    expect(await outcome((all) => value.admitNote({ path: 'open/new', text: 'draft' }, all))).toBe('open');
  });

  it('a conversation record gone on disk is closed without the switch, and binds with it', async () => {
    const chat = (reads: boolean): Promise<string> => outcome((all) => gate(reads).value.admitNote({ path: 'chats/gone.md', vaultId: 'v1', text: 'an answer' }, all));
    expect([await chat(false), await chat(true)]).toEqual(['closed', 'private']);
  });
});
