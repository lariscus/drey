import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { VaultManager } from './vault-manager';

let tmp = '';

function setup(): { manager: VaultManager; a: string } {
  const a = path.join(tmp, 'vault-a');
  fs.mkdirSync(path.join(a, 'Ordner ä', '.hidden'), { recursive: true });
  fs.mkdirSync(path.join(a, '_worktrees'), { recursive: true });
  fs.mkdirSync(path.join(a, 'tickets', '_meta'), { recursive: true });
  fs.writeFileSync(path.join(a, 'note.md'), '');
  fs.writeFileSync(path.join(a, '.git'), '');
  fs.writeFileSync(
    path.join(electronMock.userData, 'vault-config.json'),
    JSON.stringify({ version: 2, vaults: [{ id: 'va', name: 'A', path: a }], activeVaultId: 'va' }),
  );
  return { manager: new VaultManager(), a };
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-copyable-'));
  electronMock.userData = path.join(tmp, 'user-data');
  fs.mkdirSync(electronMock.userData);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('VaultManager.resolveCopyableEntry (req-765)', () => {
  it('resolves a shown file and folder to their absolute paths', () => {
    const { manager, a } = setup();
    expect(manager.resolveCopyableEntry('note.md', 'va')).toEqual({ kind: 'ok', absolutePath: path.join(a, 'note.md') });
    expect(manager.resolveCopyableEntry('Ordner ä', 'va')).toEqual({ kind: 'ok', absolutePath: path.join(a, 'Ordner ä') });
    expect(manager.resolveCopyableEntry('tickets/_meta', 'va')).toEqual({
      kind: 'ok',
      absolutePath: path.join(a, 'tickets', '_meta'),
    });
  });

  it('refuses an unknown vault, a path leaving the vault and the root itself', () => {
    const { manager } = setup();
    expect(manager.resolveCopyableEntry('note.md', 'nope')).toEqual({ kind: 'refused', reason: 'unknown-vault' });
    expect(manager.resolveCopyableEntry('../user-data', 'va')).toEqual({ kind: 'refused', reason: 'outside' });
    expect(manager.resolveCopyableEntry(tmp, 'va')).toEqual({ kind: 'refused', reason: 'outside' });
    expect(manager.resolveCopyableEntry('', 'va')).toEqual({ kind: 'refused', reason: 'outside' });
    expect(manager.resolveCopyableEntry('Ordner ä/..', 'va')).toEqual({ kind: 'refused', reason: 'outside' });
  });

  it('refuses what the Files panel does not show: dot entries and reserved root folders', () => {
    const { manager } = setup();
    expect(manager.resolveCopyableEntry('.git', 'va')).toEqual({ kind: 'refused', reason: 'hidden' });
    expect(manager.resolveCopyableEntry('Ordner ä/.hidden', 'va')).toEqual({ kind: 'refused', reason: 'hidden' });
    expect(manager.resolveCopyableEntry('_worktrees', 'va')).toEqual({ kind: 'refused', reason: 'hidden' });
  });

  it('refuses an entry that is not on disk', () => {
    const { manager } = setup();
    expect(manager.resolveCopyableEntry('gone.md', 'va')).toEqual({ kind: 'refused', reason: 'missing' });
  });
});
