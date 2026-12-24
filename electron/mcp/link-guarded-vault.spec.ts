import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VaultTools, type VaultCallOptions, type VaultToolDeps } from '../../shared/vault-tools';

/** Stand-ins for the Electron APIs the manager touches. */
const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { assistantVaultOptions } from '../plugin-host';
import { VaultManager } from '../vault-manager';
import { LinkGuardedVault } from './link-guarded-vault';

let tmp = '';

interface Bench {
  readonly tools: VaultTools;
  readonly guard: LinkGuardedVault;
  readonly manager: VaultManager;
  readonly vault: string;
  readonly outside: string;
}

/**
 * D-274: a real vault on disk with a junction `notes/linked` to a folder outside it, the tools over the guard as in
 * main — its own link rewriter over the real `VaultManager`, no stub.
 */
function bench(): Bench {
  const vault = path.join(tmp, 'vault');
  const outside = path.join(tmp, 'outside');
  fs.mkdirSync(path.join(vault, 'notes'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(vault, 'notes', 'topic.md'), '# Topic\n\nFee: 10\n');
  fs.writeFileSync(path.join(outside, 'existing.md'), 'outside text');
  fs.symlinkSync(outside, path.join(vault, 'notes', 'linked'), 'junction');
  fs.writeFileSync(
    path.join(electronMock.userData, 'vault-config.json'),
    JSON.stringify({ version: 2, vaults: [{ id: 'v', name: 'Notes', path: vault }], activeVaultId: 'v' }),
  );
  const manager = new VaultManager();
  const guard = new LinkGuardedVault(manager);
  const deps: VaultToolDeps = {
    vault: guard,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async () => true,
    approve: async () => true,
    rename: (request, mayTravel) => guard.rename(request, mayTravel),
    announce: () => undefined,
    announceRefresh: () => undefined,
  };
  return { tools: new VaultTools(deps), guard, manager, vault, outside };
}

/** A program on Drey's MCP server: no deny list, no gate, writes unasked — the rule of a link out of the vault holds for it too. */
const PROGRAM: VaultCallOptions = { write: 'auto' };

const textOf = (result: { content: { text: string }[] }): string => result.content.map((c) => c.text).join('\n');

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-d274-'));
  electronMock.userData = path.join(tmp, 'user-data');
  fs.mkdirSync(electronMock.userData);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('D-274 — the vault tools write nothing through a link that leads outside the vault', () => {
  it('refuses an overwrite of a file behind the link', async () => {
    const { tools, outside } = bench();
    const result = await tools.call('vault_write', { path: 'notes/linked/existing.md', mode: 'overwrite', content: 'changed' }, PROGRAM);
    expect(textOf(result)).toBe('Error: notes/linked/existing.md lies behind a link that leads outside the vault — nothing was changed.');
    expect(fs.readFileSync(path.join(outside, 'existing.md'), 'utf-8')).toBe('outside text');
  });

  it('refuses a create in a folder that does not exist yet behind the link', async () => {
    const { tools, outside } = bench();
    const result = await tools.call('vault_write', { path: 'notes/linked/new/deep.md', mode: 'create', content: 'x' }, PROGRAM);
    expect(textOf(result)).toMatch(/^Error: notes\/linked\/new\/deep\.md lies behind a link/);
    expect(fs.existsSync(path.join(outside, 'new'))).toBe(false);
  });

  it('refuses a move into the link and leaves the note where it was', async () => {
    const { tools, vault, outside } = bench();
    const result = await tools.call('vault_move', { from: 'notes/topic.md', to: 'notes/linked/topic.md' }, PROGRAM);
    expect(textOf(result)).toMatch(/lies behind a link that leads outside the vault/);
    expect(fs.existsSync(path.join(vault, 'notes', 'topic.md'))).toBe(true);
    expect(fs.existsSync(path.join(outside, 'topic.md'))).toBe(false);
  });

  it('leaves an attachment that would travel through the link where it is', async () => {
    const { tools, vault, outside } = bench();
    expect((await tools.call('vault_write', { path: 'a/linked/payload.cmd', mode: 'create', content: 'echo' }, PROGRAM)).isError).toBeUndefined();
    expect((await tools.call('vault_write', { path: 'a/n.md', mode: 'create', content: '[x](linked/payload.cmd)\n' }, PROGRAM)).isError).toBeUndefined();
    const result = await tools.call('vault_move', { from: 'a/n.md', to: 'notes/n.md' }, PROGRAM);
    expect(textOf(result)).toBe('Moved a/n.md → notes/n.md. Links updated in 1 note.');
    expect(fs.readdirSync(outside)).toEqual(['existing.md']);
    expect(fs.readFileSync(path.join(vault, 'notes', 'n.md'), 'utf8')).toBe('[x](../a/linked/payload.cmd)\n');
    expect(fs.existsSync(path.join(vault, 'a', 'linked', 'payload.cmd'))).toBe(true);
  });

  it('refuses a delete through the link, and a folder is no file to delete', async () => {
    const { tools, vault, outside } = bench();
    const result = await tools.call('vault_delete', { path: 'notes/linked/existing.md' }, PROGRAM);
    expect(textOf(result)).toMatch(/lies behind a link that leads outside the vault/);
    expect(fs.existsSync(path.join(outside, 'existing.md'))).toBe(true);
    expect((await tools.call('vault_delete', { path: 'notes' }, PROGRAM)).isError).toBe(true);
    expect(fs.existsSync(path.join(vault, 'notes', 'topic.md'))).toBe(true);
  });

  it('refuses a comment whose sidecar would land behind the link, with the shared sentence', async () => {
    const { tools, outside } = bench();
    const result = await tools.call('vault_comment_add', { path: 'notes/linked/existing.md', quote: 'outside', text: 'hm' }, PROGRAM);
    expect(textOf(result)).toBe('Error: notes/linked/existing.md.review.yaml lies behind a link that leads outside the vault — nothing was changed.');
    expect(fs.readdirSync(outside)).toEqual(['existing.md']);
  });

  it('refuses a path with ".." or a ":" (an alternate data stream) with the shared sentence, and keeps vault:path addressing', async () => {
    const { tools, vault } = bench();
    const stream = await tools.call('vault_write', { path: 'notes/linked:s.md', mode: 'create', content: 'x' }, PROGRAM);
    expect(textOf(stream)).toBe('Error: notes/linked:s.md has a ":" in it, which no vault path has — nothing was changed.');
    const climb = await tools.call('vault_write', { path: 'notes/../notes/x.md', mode: 'create', content: 'x' }, PROGRAM);
    expect(textOf(climb)).toMatch(/^Error: notes\/\.\.\/notes\/x\.md climbs out of its folder/);
    expect((await tools.call('vault_write', { path: 'v:notes/addressed.md', mode: 'create', content: 'ok' }, PROGRAM)).isError).toBeUndefined();
    expect(fs.readFileSync(path.join(vault, 'notes', 'addressed.md'), 'utf-8')).toBe('ok');
  });

  it('refuses a write under a link whose target is gone', async () => {
    const { tools, vault } = bench();
    const gone = path.join(tmp, 'gone');
    fs.mkdirSync(gone);
    fs.symlinkSync(gone, path.join(vault, 'notes', 'dangling'), 'junction');
    fs.rmSync(gone, { recursive: true });
    const result = await tools.call('vault_write', { path: 'notes/dangling/sub/x.md', mode: 'create', content: 'x' }, PROGRAM);
    expect(textOf(result)).toMatch(/could not be checked/);
    expect(fs.existsSync(gone)).toBe(false);
  });

  it('refuses the assistant a key file by the write check of the deny list', async () => {
    const { tools, vault } = bench();
    const result = await tools.call('vault_write', { path: 'notes/.env', mode: 'create', content: 'API_KEY=x' }, assistantVaultOptions(undefined, 'auto'));
    expect(textOf(result)).toBe('Error: notes/.env is on the deny list (keys, credentials, binary files) and cannot be changed with a tool — nothing was changed.');
    expect(fs.existsSync(path.join(vault, 'notes', '.env'))).toBe(false);
  });

  it('still writes, creates and moves inside the vault, attachments along', async () => {
    const { tools, vault } = bench();
    expect((await tools.call('vault_write', { path: 'notes/fresh/new.md', mode: 'create', content: 'new' }, PROGRAM)).isError).toBeUndefined();
    expect(fs.readFileSync(path.join(vault, 'notes', 'fresh', 'new.md'), 'utf-8')).toBe('new');
    const edit = await tools.call('vault_edit', { path: 'notes/topic.md', edits: [{ old_text: 'Fee: 10', new_text: 'Fee: 12' }] }, PROGRAM);
    expect(edit.isError).toBeUndefined();
    expect(fs.readFileSync(path.join(vault, 'notes', 'topic.md'), 'utf-8')).toContain('Fee: 12');
    await tools.call('vault_write', { path: 'a/img/p.txt', mode: 'create', content: 'p' }, PROGRAM);
    await tools.call('vault_write', { path: 'a/m.md', mode: 'create', content: '[p](img/p.txt)\n' }, PROGRAM);
    expect((await tools.call('vault_move', { from: 'a/m.md', to: 'b/m.md' }, PROGRAM)).isError).toBeUndefined();
    expect(fs.existsSync(path.join(vault, 'b', 'm.md'))).toBe(true);
    expect(fs.existsSync(path.join(vault, 'b', 'img', 'p.txt'))).toBe(true);
  });
});

describe('D-274 — the guard in main refuses by itself, whatever the tool checked before', () => {
  it('rejects a write, a sidecar, a delete, a rename and a copy that land outside', async () => {
    const { guard, outside } = bench();
    await expect(guard.writeFile('notes/linked/a/b.md', 'x', 'v')).rejects.toThrow(/outside the vault/);
    await expect(guard.changeReviewSidecar('notes/linked/existing.md', () => 'x', 'v')).rejects.toThrow(/outside the vault/);
    await expect(guard.deleteEntry('notes/linked/existing.md', 'v')).rejects.toThrow(/outside the vault/);
    await expect(guard.renameEntry('notes/topic.md', 'notes/linked/t.md', 'v', 'v')).rejects.toThrow(/outside the vault/);
    await expect(guard.copyEntry('notes/topic.md', 'notes/linked', 'v', 'v')).rejects.toThrow(/outside the vault/);
    expect(fs.readdirSync(outside)).toEqual(['existing.md']);
  });

  it('refuses a move whose review sidecar is a file link to outside (when this machine may make one)', async (ctx) => {
    const { tools, vault, outside } = bench();
    fs.writeFileSync(path.join(outside, 'side.yaml'), 'mrsf_version: "1.0"\ndocument: elsewhere.md\ncomments: []\n');
    try {
      fs.symlinkSync(path.join(outside, 'side.yaml'), path.join(vault, 'notes', 'topic.md.review.yaml'), 'file');
    } catch {
      ctx.skip(); // a file symlink needs Developer Mode or admin rights on Windows
    }
    const result = await tools.call('vault_move', { from: 'notes/topic.md', to: 'notes/moved.md' }, PROGRAM);
    expect(textOf(result)).toMatch(/topic\.md\.review\.yaml lies behind a link/);
    expect(fs.readFileSync(path.join(outside, 'side.yaml'), 'utf-8')).toContain('document: elsewhere.md');
  });

  it("leaves the owner's own save through his link alone (the manager, not the tool route)", async () => {
    const { manager, outside } = bench();
    await manager.writeFile('notes/linked/own.md', 'mine', 'v');
    expect(fs.readFileSync(path.join(outside, 'own.md'), 'utf-8')).toBe('mine');
  });

  it("deletes a folder holding a junction without the bin and leaves the junction's target alone", async () => {
    const { manager, vault } = bench();
    const { shell } = await import('electron');
    vi.mocked(shell.trashItem).mockRejectedValueOnce(new Error('no recycle bin'));
    const kept = path.join(tmp, 'kept');
    fs.mkdirSync(kept);
    fs.writeFileSync(path.join(kept, 'keep.md'), 'keep');
    fs.mkdirSync(path.join(vault, 'box'));
    fs.symlinkSync(kept, path.join(vault, 'box', 'link'), 'junction');
    await expect(manager.deleteEntry('box', 'v')).resolves.toEqual({ trashed: false });
    expect(fs.existsSync(path.join(vault, 'box'))).toBe(false);
    expect(fs.readFileSync(path.join(kept, 'keep.md'), 'utf-8')).toBe('keep');
  });
});
