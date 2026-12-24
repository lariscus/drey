import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Stand-ins for the Electron APIs the manager touches. */
const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { isListedNote } from '../shared/note-listing';
import { VaultManager } from './vault-manager';

const FILES = ['a.md', 'B.MD', 'site.css', 'a.markdown', '_own.md', '_work/x.md', 'sub/_meta/x.md', '.drafts/x.md', 'sub/.x.md', 'sub/md'];

let tmp = '';

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-listing-'));
  electronMock.userData = path.join(tmp, 'user-data');
  fs.mkdirSync(electronMock.userData);
  const vault = path.join(tmp, 'vault');
  for (const file of FILES) {
    fs.mkdirSync(path.dirname(path.join(vault, file)), { recursive: true });
    fs.writeFileSync(path.join(vault, file), 'text');
  }
  fs.writeFileSync(
    path.join(electronMock.userData, 'vault-config.json'),
    JSON.stringify({ version: 2, vaults: [{ id: 'v', name: 'Notes', path: vault }], activeVaultId: 'v' }),
  );
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('the rule for an open tab', () => {
  it('holds the files the vault lists as notes, and no others', async () => {
    const listed = await new VaultManager().listMarkdownFiles('v');
    expect(FILES.filter(isListedNote).sort()).toEqual([...listed].sort());
    expect(listed).toHaveLength(3);
  });
});
