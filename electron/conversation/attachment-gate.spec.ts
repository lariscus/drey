import { describe, expect, it } from 'vitest';
import { ATTACHMENT_TEXT_LIMIT, ATTACHMENT_TRUNCATED, type TurnAttachment } from '../../shared/conversation';
import type { VaultAccess } from '../../shared/vault-tools';
import { deniedPath } from '../../shared/read-deny';
import { AttachmentGate } from './attachment-gate';

/** req-944 (req-817 decision 8): main admits a window's attachments and reads a file's text itself. */

const RIGHT: VaultAccess = { vaults: { v1: { source: 'main', pia: { default: 'open', folders: { 'main/closed': 'none', 'main/mine': 'local' } } } } };
/** The same workspace for a model on this machine: its own folder opens (`vaultAccessOf` turns `local`). */
const LOCAL_RIGHT: VaultAccess = { vaults: { v1: { source: 'main', pia: { default: 'open', folders: { 'main/closed': 'none', 'main/mine': 'open' } } } } };

/** Where each existing path really lies: a link names its target, null a target out of the vault; absent = no such file. */
const REAL: Record<string, string | null> = {
  'notes/a.md': 'notes/a.md',
  'big.md': 'big.md',
  'mine/m.md': 'mine/m.md',
  'pics/p.png': 'pics/p.png',
  'closed/p.png': 'closed/p.png',
  '.drafts/u.md': '.drafts/u.md',
  'closed/u.md': 'closed/u.md',
  'notes/out.md': null,
  'notes/to-closed.md': 'closed/c.md',
  'notes/to-key.md': 'keys/id_rsa',
  'pics/to-out.png': null,
  'pics/to-key.png': '.ssh/k.png',
  'notes/link-a.md': 'notes/a.md',
  '.env': '.env',
  'closed/c.md': 'closed/c.md',
  'keys/id_rsa': 'keys/id_rsa',
  'notes/draft.md': 'notes/draft.md',
  '.drafts/draft.md': '.drafts/draft.md',
  'notes/dir': 'notes/dir',
  'notes/locked.md': 'notes/locked.md',
  'open/x.md': 'open/x.md',
  notes: 'notes',
  'notes/to-closed-dir': 'closed',
  'notes/to-out-dir': null,
  'notes/to-ssh-dir': '.ssh',
};

/** A workspace whose default is Local only, with one folder open to every model (milestone 857's second later change). */
const LOCAL_DEFAULT: VaultAccess = { vaults: { v1: { source: 'main', pia: { default: 'local', folders: { 'main/open': 'open' } } } } };

const coded = (code: string): Error => Object.assign(new Error(code), { code });

function gate(options: { access?: VaultAccess; active?: string | null; local?: boolean } = {}) {
  const files: Record<string, string> = { '.drafts/u.md': 'snapshot', '.drafts/draft.md': 'unsaved edits', 'closed/u.md': 'closed draft', 'notes/a.md': 'from disk', 'closed/c.md': 'secret', 'mine/m.md': 'mine', 'big.md': 'x'.repeat(ATTACHMENT_TEXT_LIMIT + 10) };
  const reads: string[] = [];
  const asked: boolean[] = [];
  const value = new AttachmentGate({
    activeVaultId: () => (options.active === undefined ? 'v1' : options.active),
    knowsVault: (vaultId) => vaultId === 'v1' || vaultId === 'v2',
    readsPrivate: () => options.local === true,
    access: (local) => {
      asked.push(local);
      return options.access === undefined ? undefined : local ? LOCAL_RIGHT : options.access;
    },
    realPath: (_vaultId, path) =>
      path === 'notes/denied.md' ? Promise.reject(coded('EACCES')) : path in REAL ? Promise.resolve(REAL[path] ?? null) : Promise.reject(coded('ENOENT')),
    otherNames: () => Promise.resolve(false),
    outside: (path) => Promise.resolve({ refusal: deniedPath(path)?.reason ?? null, private: false }),
    readFile: (vaultId, path) => {
      reads.push(`${vaultId}:${path}`);
      if (path === 'notes/dir' || path === 'notes/locked.md') {
        return Promise.reject(coded(path === 'notes/dir' ? 'EISDIR' : 'EBUSY'));
      }
      const text = files[path];
      return text === undefined ? Promise.reject(new Error('no such file')) : Promise.resolve(text);
    },
    readOnlyExternal: (path) => path === 'C:/work/T-1/src/MainWindow.xaml',
  });
  return { value, reads, asked };
}

describe("the turn's note (review of 95f3e3f18: main decides it as an attachment)", () => {
  it('reads a note of the vault it names, or takes the text the base bound — never cut: it is the edit target (review of 0a957d78a)', async () => {
    const { value, reads } = gate();
    expect(await value.admitNote({ path: 'notes/a.md', vaultId: 'v2' })).toEqual({ note: { path: 'notes/a.md', vaultId: 'v2', text: 'from disk' } });
    expect(reads).toEqual(['v2:notes/a.md']);
    const long = 'y'.repeat(150_000);
    expect(await value.admitNote({ path: 'notes/a.md', vaultId: 'v1', text: long })).toEqual({ note: { path: 'notes/a.md', vaultId: 'v1', text: long } });
    expect(await value.admitNote({ path: 'big.md', vaultId: 'v1' })).toEqual({ note: { path: 'big.md', vaultId: 'v1', text: 'x'.repeat(ATTACHMENT_TEXT_LIMIT + 10) } });
    expect(await value.admitNote({ path: 'Untitled 1', text: long })).toEqual({ note: { path: 'Untitled 1', text: long } });
    expect(await value.admitNote({ path: 'C:/work/plan.md', external: true, text: long })).toEqual({ note: { path: 'C:/work/plan.md', external: true, text: long } });
    // An attachment of the same text is still bounded with the marker.
    const { admitted } = await value.admit([{ kind: 'scratch', path: 'Untitled 1', text: long, unsaved: true }]);
    expect(admitted).toEqual([{ kind: 'scratch', path: 'Untitled 1', text: `${'y'.repeat(ATTACHMENT_TEXT_LIMIT)}${ATTACHMENT_TRUNCATED}` }]);
  });

  it('a vault note open in a tab but gone on disk rides its editor text, judged as an unsaved tab at its path', async () => {
    const { value } = gate({ access: RIGHT });
    expect(await value.admitNote({ path: 'notes/gone.md', vaultId: 'v1', text: 'still open' })).toEqual({ note: { path: 'notes/gone.md', vaultId: 'v1', text: 'still open', edited: true } });
    expect(await value.admitNote({ path: 'closed/gone.md', vaultId: 'v1', text: 'still open' })).toEqual({ refused: { path: 'closed/gone.md', reason: 'closed' } });
    expect(await value.admitNote({ path: 'notes/gone.md', vaultId: 'v1' })).toEqual({ refused: { path: 'notes/gone.md', reason: 'missing' } });
  });

  it("858's third later change: a path no file holds yet is judged where its nearest existing folder really lies", async () => {
    const { value } = gate({ access: RIGHT });
    const verdicts = await Promise.all(
      ['notes/new.md', 'notes/to-closed-dir/new.md', 'notes/to-closed-dir/deeper/new.md', 'notes/to-out-dir/new.md', 'notes/to-ssh-dir/notes.md', 'nowhere/new.md'].map((path) =>
        value.admitNote({ path, vaultId: 'v1', text: 'still open' }).then((verdict) => ('refused' in verdict ? verdict.refused.reason : 'admitted')),
      ),
    );
    expect(verdicts).toEqual(['admitted', 'closed', 'closed', 'outside', 'secret', 'admitted']);
    expect(await value.admitNote({ path: 'notes/to-out-dir/tab', text: 'unsaved' })).toEqual({ refused: { path: 'notes/to-out-dir/tab', reason: 'outside' } });
  });

  it("858's third later change: a selection is judged in its own vault, one the registry does not know is refused", async () => {
    const { value } = gate({ access: RIGHT });
    expect(await value.admitSelection('closed/c.md', 'v1')).toEqual({ path: 'closed/c.md', reason: 'closed' });
    // v2 has no rights of its own: its `closed/` is no closed folder.
    expect(await value.admitSelection('closed/c.md', 'v2')).toBeNull();
    expect(await value.admitSelection('notes/a.md', 'elsewhere')).toEqual({ path: 'notes/a.md', reason: 'outside' });
  });

  it('judges a selection as text of the file it names: a closed folder, a key, a link out are refused; a gone file by its name', async () => {
    const { value } = gate({ access: RIGHT });
    const verdicts = await Promise.all(['notes/a.md', 'closed/c.md', 'keys/id_rsa', 'notes/out.md', 'notes/gone.md', 'closed/gone.md', 'C:/work/plan.md', 'C:/Users/me/.ssh/id_rsa'].map((path) => value.admitSelection(path)));
    expect(verdicts.map((one) => one?.reason ?? 'kept')).toEqual(['kept', 'closed', 'secret', 'outside', 'kept', 'closed', 'kept', 'secret']);
  });

  it('refuses a vault the registry does not know, a path no attachment may name, a key, a closed folder and a link out', async () => {
    const { value } = gate({ access: RIGHT });
    const reasons = await Promise.all(
      [
        { path: 'notes/a.md', vaultId: 'elsewhere' },
        { path: '../x.md', vaultId: 'v1' },
        { path: 'keys/id_rsa', vaultId: 'v1', text: 'k' },
        { path: 'closed/c.md', vaultId: 'v1', text: 'c' },
        { path: 'notes/to-closed.md', vaultId: 'v1' },
        { path: 'notes/out.md', vaultId: 'v1', text: 'o' },
      ].map((note) => value.admitNote(note).then((verdict) => ('refused' in verdict ? verdict.refused.reason : 'admitted'))),
    );
    expect(reasons).toEqual(['outside', 'outside', 'secret', 'closed', 'closed', 'outside']);
  });

  it('judges an unsaved tab as a new file at its name in the active vault, and a file outside the vaults by its name', async () => {
    const { value } = gate({ access: RIGHT });
    expect(await value.admitNote({ path: 'Untitled 1', text: 'draft' })).toEqual({ note: { path: 'Untitled 1', text: 'draft' } });
    expect(await value.admitNote({ path: 'closed/new.md', text: 'x' })).toEqual({ refused: { path: 'closed/new.md', reason: 'closed' } });
    expect(await value.admitNote({ path: 'C:/work/plan.md', external: true, text: 'plan' })).toEqual({ note: { path: 'C:/work/plan.md', external: true, text: 'plan' } });
    expect(await value.admitNote({ path: 'C:/Users/me/.ssh/id_rsa', external: true, text: 'k' })).toEqual({ refused: { path: 'C:/Users/me/.ssh/id_rsa', reason: 'secret' } });
    expect(await value.admitNote({ path: 'C:/work/plan.md', external: true })).toEqual({ refused: { path: 'C:/work/plan.md', reason: 'missing' } });
  });

  it("never lets a route's read-only file ride, as the note or its selection (SDK 1.179: a worker's changed file)", async () => {
    const { value } = gate({ access: RIGHT });
    const worker = 'C:/work/T-1/src/MainWindow.xaml';
    expect(await value.admitNote({ path: worker, external: true, text: '<Window />' })).toEqual({ refused: { path: worker, reason: 'outside' } });
    expect(await value.admitSelection(worker)).toEqual({ path: worker, reason: 'outside' });
    expect(await value.admitSelection('C:/work/plan.md')).toBeNull();
  });
});

describe('the attachment gate (req-944)', () => {
  it('reads a file itself and drops the text a window sent; cuts a long one at the limit with the marker (B2)', async () => {
    const { value, reads } = gate();
    const { admitted, refused } = await value.admit([
      { kind: 'file', path: 'notes/a.md', text: 'a forged text' },
      { kind: 'file', path: 'big.md' },
    ]);
    expect(admitted[0]).toEqual({ kind: 'file', path: 'notes/a.md', text: 'from disk', vaultId: 'v1' });
    expect((admitted[1] as { text: string }).text).toBe(`${'x'.repeat(ATTACHMENT_TEXT_LIMIT)}${ATTACHMENT_TRUNCATED}`);
    expect(ATTACHMENT_TEXT_LIMIT).toBe(100_000);
    expect(refused).toEqual([]);
    expect(reads).toEqual(['v1:notes/a.md', 'v1:big.md']);
  });

  it("milestone 857's later change: reads where a link leads, the path it judged — never the name it was given", async () => {
    const { value, reads } = gate();
    const { admitted } = await value.admit([{ kind: 'file', path: 'notes/link-a.md' }]);
    expect(admitted).toEqual([{ kind: 'file', path: 'notes/link-a.md', text: 'from disk', vaultId: 'v1' }]);
    expect(reads).toEqual(['v1:notes/a.md']);
  });

  it('neither reads nor admits a file out of the vault, on the deny list, in a closed folder, or gone — and names each with its reason (B3)', async () => {
    const { value, reads } = gate({ access: RIGHT });
    const list: TurnAttachment[] = [
      { kind: 'file', path: '../outside.md' },
      { kind: 'file', path: 'C:/Windows/win.ini' },
      { kind: 'file', path: '/etc/passwd' },
      { kind: 'file', path: '.env' },
      { kind: 'file', path: 'keys/id_rsa' },
      { kind: 'file', path: 'pics/p.png' },
      { kind: 'file', path: 'closed/c.md' },
      { kind: 'file', path: 'mine/m.md' },
      { kind: 'file', path: 'missing.md' },
      { kind: 'file', path: 'notes/a.md.' },
      { kind: 'image', path: 'closed/p.png' },
      { kind: 'image', path: '.ssh/p.png' },
    ];
    const { admitted, refused } = await value.admit(list);
    expect(admitted).toEqual([]);
    expect(refused).toEqual([
      { path: '../outside.md', reason: 'outside' },
      { path: 'C:/Windows/win.ini', reason: 'outside' },
      { path: '/etc/passwd', reason: 'outside' },
      { path: '.env', reason: 'secret' },
      { path: 'keys/id_rsa', reason: 'secret' },
      { path: 'pics/p.png', reason: 'binary' },
      { path: 'closed/c.md', reason: 'closed' },
      { path: 'mine/m.md', reason: 'closed' },
      { path: 'missing.md', reason: 'missing' },
      { path: 'notes/a.md.', reason: 'outside' },
      { path: 'closed/p.png', reason: 'closed' },
      { path: '.ssh/p.png', reason: 'missing' },
    ]);
    expect(reads).toEqual([]);
  });

  it('review of req-944: judges a link by where it leads — out of the vault, into a closed folder, onto the deny list', async () => {
    const { value, reads } = gate({ access: RIGHT });
    const links: TurnAttachment[] = [
      { kind: 'file', path: 'notes/out.md' },
      { kind: 'file', path: 'notes/to-closed.md' },
      { kind: 'file', path: 'notes/to-key.md' },
      { kind: 'image', path: 'pics/to-out.png' },
      { kind: 'image', path: 'pics/to-key.png' },
      { kind: 'scratch', path: 'untitled.md', snapshot: 'notes/out.md', text: 'draft' },
    ];
    const { admitted, refused } = await value.admit(links);
    // A tab's snapshot outside `.drafts/` is no name it may carry (milestone 857's second later change): dropped, its text rides.
    expect(admitted).toEqual([{ kind: 'scratch', path: 'untitled.md', text: 'draft' }]);
    expect(refused.map((one) => one.reason)).toEqual(['outside', 'closed', 'secret', 'outside', 'secret']);
    expect(reads).toEqual([]);
  });

  it("review of req-944: a responder in main reads with Settings' model's rights, a target without its own reader's flag", async () => {
    const local = gate({ access: RIGHT, local: true });
    expect((await local.value.admit([{ kind: 'file', path: 'mine/m.md' }])).admitted).toEqual([{ kind: 'file', path: 'mine/m.md', text: 'mine', vaultId: 'v1' }]);
    expect((await local.value.admit([{ kind: 'file', path: 'mine/m.md' }], { target: true })).refused).toEqual([{ path: 'mine/m.md', reason: 'closed' }]);
    expect(local.asked).toEqual([true, false]);
  });

  it('names a vault image without reading it; keeps an image a client sent', async () => {
    const { value, reads } = gate({ access: RIGHT });
    const image = { kind: 'image-data' as const, mime: 'image/png', data: 'AAAA' };
    expect((await value.admit([{ kind: 'image', path: 'pics/p.png' }, image])).admitted).toEqual([{ kind: 'image', path: 'pics/p.png', vaultId: 'v1' }, image]);
    expect(reads).toEqual([]);
  });

  it("milestone 857's second later change: a tab's text rides as the base read it, bound to the path main judged; no snapshot is read", async () => {
    const { value, reads } = gate({ access: RIGHT });
    const { admitted, refused } = await value.admit([
      { kind: 'scratch', path: 'Untitled 1', snapshot: '.drafts/u.md', text: 'draft' },
      { kind: 'scratch', path: 'Untitled 2', snapshot: 'notes/a.md', text: 'draft' },
      { kind: 'scratch', path: 'Untitled 3' },
    ]);
    expect(admitted).toEqual([
      { kind: 'scratch', path: 'Untitled 1', snapshot: '.drafts/u.md', text: 'draft' },
      { kind: 'scratch', path: 'Untitled 2', text: 'draft' },
    ]);
    expect(refused).toEqual([{ path: 'Untitled 3', reason: 'missing' }]);
    expect(reads).toEqual([]);
  });

  it('a closed tab rides its snapshot, read by main — only one under .drafts/', async () => {
    const { value, reads } = gate({ access: RIGHT });
    const { admitted, refused } = await value.admit([
      { kind: 'scratch', path: 'Untitled 1', snapshot: '.drafts/u.md' },
      { kind: 'scratch', path: 'Untitled 2', snapshot: 'notes/a.md' },
    ]);
    expect(admitted).toEqual([{ kind: 'scratch', path: 'Untitled 1', snapshot: '.drafts/u.md', text: 'snapshot' }]);
    expect(refused).toEqual([{ path: 'Untitled 2', reason: 'missing' }]);
    expect(reads).toEqual(['v1:.drafts/u.md']);
  });

  it('(B1) a vault file open with unsaved edits rides as that file with the text he sees; its own folder decides', async () => {
    const { value, reads } = gate({ access: RIGHT });
    const { admitted, refused } = await value.admit([
      { kind: 'scratch', path: 'notes/a.md', text: 'unsaved edits' },
      { kind: 'scratch', path: 'closed/c.md', text: 'unsaved closed text' },
      { kind: 'scratch', path: 'notes/to-closed.md', text: 'through a link' },
    ]);
    expect(admitted).toEqual([{ kind: 'file', path: 'notes/a.md', text: 'unsaved edits', vaultId: 'v1' }]);
    expect(refused).toEqual([
      { path: 'closed/c.md', reason: 'closed' },
      { path: 'notes/to-closed.md', reason: 'closed' },
    ]);
    expect(reads).toEqual([]);
  });

  it('(B1c) the named file\'s folder decides, both ways; a tab of no file follows the vault default, as a new file there would', async () => {
    const { value } = gate({ access: LOCAL_DEFAULT });
    const { admitted, refused } = await value.admit([
      { kind: 'scratch', path: 'open/x.md', text: 'open folder, unsaved' },
      { kind: 'scratch', path: 'Untitled 1', snapshot: '.drafts/u.md', text: 'draft' },
    ]);
    expect(admitted).toEqual([{ kind: 'file', path: 'open/x.md', text: 'open folder, unsaved', vaultId: 'v1' }]);
    expect(refused).toEqual([{ path: 'Untitled 1', reason: 'closed' }]);
  });

  it("third later change: an unsaved tab whose label names a vault file stays a tab — judged as a new file there, never as that file", async () => {
    const { value } = gate({ access: RIGHT });
    const { admitted, refused } = await value.admit([
      { kind: 'scratch', path: 'notes/a.md', text: 'draft', unsaved: true },
      { kind: 'scratch', path: 'closed/c.md', text: 'draft', unsaved: true },
    ]);
    expect(admitted).toEqual([{ kind: 'scratch', path: 'notes/a.md', text: 'draft' }]);
    expect(refused).toEqual([{ path: 'closed/c.md', reason: 'closed' }]);
  });

  it("the scratch question: a tab named into a closed folder or as a key carries no text", async () => {
    const { value } = gate({ access: RIGHT });
    const { admitted, refused } = await value.admit([
      { kind: 'scratch', path: 'closed/new.md', text: 'secret draft' },
      { kind: 'scratch', path: '.ssh/new_key', text: 'key' },
    ]);
    expect(admitted).toEqual([]);
    expect(refused).toEqual([
      { path: 'closed/new.md', reason: 'closed' },
      { path: '.ssh/new_key', reason: 'secret' },
    ]);
  });

  it('(B3) a folder, a file that cannot be read, and a path the file system refuses each say why', async () => {
    const { value } = gate();
    const { refused } = await value.admit([
      { kind: 'file', path: 'notes/dir' },
      { kind: 'file', path: 'notes/locked.md' },
      { kind: 'file', path: 'notes/denied.md' },
    ]);
    expect(refused).toEqual([
      { path: 'notes/dir', reason: 'folder' },
      { path: 'notes/locked.md', reason: 'unreadable' },
      { path: 'notes/denied.md', reason: 'unreadable' },
    ]);
  });

  it('admits no vault file without an active vault, and says so', async () => {
    expect(await gate({ active: null }).value.admit([{ kind: 'file', path: 'notes/a.md' }])).toEqual({ admitted: [], refused: [{ path: 'notes/a.md', reason: 'no-vault' }] });
  });
});
