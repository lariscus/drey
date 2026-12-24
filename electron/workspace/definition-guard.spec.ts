import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({ userData: '' }));
/** A file whose reads fail while named here, as a locked or half-synced one does. */
const locked = vi.hoisted(() => ({ file: '' }));

vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>();
  const readFileSync = ((...args: Parameters<typeof real.readFileSync>) => {
    if (args[0] === locked.file) {
      throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
    }
    return real.readFileSync(...args);
  }) as typeof real.readFileSync;
  return { ...real, readFileSync, default: { ...real, readFileSync } };
});

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { piaUnreadable } from '../../packages/workspace/src/index';
import { VaultManager } from '../vault-manager';
import { WorkspaceManager } from './workspace-manager';

const BROKEN = 'pia:\n  folders:\n    main/closed: none\n    main/typo: privat\n';

let tmp = '';

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-guard-'));
  electronMock.userData = path.join(tmp, 'userData');
  fs.mkdirSync(electronMock.userData);
  fs.mkdirSync(path.join(tmp, 'notes'));
  fs.writeFileSync(
    path.join(electronMock.userData, 'vault-config.json'),
    JSON.stringify({ version: 2, vaults: [{ id: 'vnotes00001', name: 'Notes', path: path.join(tmp, 'notes') }], activeVaultId: 'vnotes00001' }),
  );
});

afterEach(() => {
  locked.file = '';
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function workspace(repos: string[] = []): Promise<{ manager: WorkspaceManager; id: string; file: string }> {
  const manager = new WorkspaceManager(new VaultManager(), path.join(electronMock.userData, 'workspace-config.json'));
  const result = await manager.create({ name: 'Notes', mainFolder: path.join(tmp, 'notes'), folders: repos, readOnlyFolders: [] });
  if (!result.ok) {
    throw new Error(result.error);
  }
  return { manager, id: result.id, file: path.join(tmp, 'notes', '.drey', 'workspace.md') };
}

/** A hand edit after Drey last read the file: the lists go in behind its back. */
function editByHand(file: string, keys: string): void {
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^---\r?\n/, `---\n${keys}`));
}

describe('a workspace file that is not UTF-8', () => {
  it('is neither rewritten by a change nor given up by a move', async () => {
    fs.mkdirSync(path.join(tmp, 'repo', '.git'), { recursive: true });
    const { manager, id, file } = await workspace([path.join(tmp, 'repo')]);
    const bytes = Buffer.concat([fs.readFileSync(file), Buffer.from('Gr\u00fc\u00dfe\n', 'latin1')]);
    fs.writeFileSync(file, bytes);
    expect(() => manager.update(id, { name: 'Other' })).toThrow('not UTF-8 text');
    expect(() => manager.setDefinitionIn(id, 'repo')).toThrow('not UTF-8 text');
    expect(fs.readFileSync(file).equals(bytes)).toBe(true);
  });
});

describe('a change from the folder menu, against the lists in the file (req-814)', () => {
  const mark = { op: 'set', list: 'folders', key: 'main/a/b', state: 'local', guarded: true } as const;
  const unmark = { op: 'remove', list: 'folders', key: 'main/a/b', guarded: true } as const;

  it.each([
    ['a Deny rule of its own', 'pia:\n  folders:\n    main/a/b: none\n'],
    ['a Deny parent', 'pia:\n  folders:\n    main/a: none\n'],
    ['a Private source', 'pia:\n  sources:\n    main: private\n'],
    ['a Deny default', 'pia:\n  default: none\n'],
  ])('is not marked under %s written since', async (_name, keys) => {
    const { manager, id, file } = await workspace();
    editByHand(file, keys);
    const before = fs.readFileSync(file, 'utf8');
    expect(() => manager.update(id, { piaChange: mark })).toThrow('Nothing was changed');
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(manager.state().workspaces[0].pia).not.toEqual({ default: 'ask' });
  });

  it('takes a rule off only while the file has it on Private', async () => {
    const { manager, id, file } = await workspace();
    editByHand(file, 'pia:\n  folders:\n    main/a/b: none\n');
    expect(() => manager.update(id, { piaChange: unmark })).toThrow('Nothing was changed');
    expect(manager.state().workspaces[0].pia?.folders).toEqual({ 'main/a/b': 'none' });
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('main/a/b: none', 'main/a/b: private'));
    manager.update(id, { piaChange: unmark });
    expect(manager.state().workspaces[0].pia?.folders).toBeUndefined();
  });

  it('leaves the card free to move a folder from Deny to Private', async () => {
    const { manager, id, file } = await workspace();
    editByHand(file, 'pia:\n  folders:\n    main/a/b: none\n');
    manager.update(id, { piaChange: { op: 'set', list: 'folders', key: 'main/a/b', state: 'local' } });
    expect(manager.state().workspaces[0].pia?.folders).toEqual({ 'main/a/b': 'local' });
  });
});

describe('a definition whose frontmatter is not fenced', () => {
  it.each([
    ['no closing fence', (text: string) => text.replace(/\n---\r?\n?/, '\n')],
    ['no opening fence', (text: string) => text.replace(/^---\r?\n/, '')],
  ])('reads as closed and is not rewritten: %s', async (_name, breakIt) => {
    const { manager, id, file } = await workspace();
    fs.writeFileSync(file, breakIt(fs.readFileSync(file, 'utf8')));
    const before = fs.readFileSync(file, 'utf8');
    expect(() => manager.update(id, { color: '#93c47f' })).toThrow('cannot be read');
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(piaUnreadable(manager.state().workspaces[0].problems)).toBe(true);
  });
});

describe('a definition whose access lists cannot be read whole', () => {
  it('keeps them as written through any other change, and refuses a change of the lists', async () => {
    const { manager, id, file } = await workspace();
    editByHand(file, BROKEN);
    manager.update(id, { color: '#93c47f' });
    expect(() => manager.update(id, { piaChange: { op: 'default', state: 'open' } })).toThrow('cannot be read');
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toContain('#93c47f');
    expect(text).toContain(BROKEN.trimEnd());
    expect(piaUnreadable(manager.state().workspaces[0].problems)).toBe(true);
  });

  it('is not replaced when its frontmatter cannot be read at all', async () => {
    const { manager, id, file } = await workspace();
    editByHand(file, 'pia: [\n');
    const before = fs.readFileSync(file, 'utf8');
    expect(() => manager.update(id, { color: '#93c47f' })).toThrow(/workspace\.md cannot be read: line \d+\b/);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  it('keeps a name that is a number or a true', async () => {
    for (const name of ['1.10', 'true', '2024']) {
      const { manager, id, file } = await workspace();
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^name: .*$/m, `name: ${name}`));
      manager.update(id, { color: '#93c47f' });
      expect(fs.readFileSync(file, 'utf8')).toContain(`name: "${name}"`);
      fs.rmSync(path.join(tmp, 'notes', '.drey'), { recursive: true });
      fs.rmSync(path.join(electronMock.userData, 'workspace-config.json'));
    }
  });

  it('takes a change again once the file is fixed by hand, keeping what was fixed', async () => {
    const { manager, id, file } = await workspace();
    editByHand(file, BROKEN);
    manager.update(id, { color: '#93c47f' });
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('privat\n', 'private\n'));
    manager.update(id, { icon: 'x' });
    expect(manager.state().workspaces[0].pia?.folders).toEqual({ 'main/closed': 'none', 'main/typo': 'local' });
  });

  it('writes nothing while the file cannot be read, so no folder is lost to a half-read one', async () => {
    const { manager, id, file } = await workspace([repository()]);
    const before = fs.readFileSync(file, 'utf8');
    locked.file = file;
    expect(() => manager.update(id, { color: '#93c47f' })).toThrow('EBUSY');
    locked.file = '';
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  it('applies a change of the lists to what the file holds now, keeping a rule written by hand since', async () => {
    const { manager, id, file } = await workspace();
    editByHand(file, 'pia:\n  folders:\n    main/hand: none\n');
    manager.update(id, { piaChange: { op: 'set', list: 'folders', key: 'main/menu', state: 'local' } });
    expect(manager.state().workspaces[0].pia?.folders).toEqual({ 'main/hand': 'none', 'main/menu': 'local' });
  });
});

/** A folder Drey sees as a Git working tree. */
function repository(): string {
  const at = path.join(tmp, 'repo');
  fs.mkdirSync(path.join(at, '.git'), { recursive: true });
  return at;
}

describe('moving the definition', () => {
  const target = (): string => path.join(tmp, 'repo', '.drey', 'workspace.md');

  it('takes the file as it is now, unreadable lists as written', async () => {
    const { manager, id, file } = await workspace([repository()]);
    editByHand(file, BROKEN);
    manager.setDefinitionIn(id, 'repo');
    expect(fs.existsSync(file)).toBe(false);
    expect(fs.readFileSync(target(), 'utf8')).toContain(BROKEN.trimEnd());
    expect(piaUnreadable(manager.state().workspaces[0].problems)).toBe(true);
  });

  it('leaves both files when the target already holds one', async () => {
    const { manager, id, file } = await workspace([repository()]);
    fs.mkdirSync(path.dirname(target()), { recursive: true });
    fs.writeFileSync(target(), 'theirs');
    expect(() => manager.setDefinitionIn(id, 'repo')).toThrow('already holds');
    expect(fs.readFileSync(target(), 'utf8')).toBe('theirs');
    expect(fs.existsSync(file)).toBe(true);
  });
});
