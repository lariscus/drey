import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigStore } from './app-config';
import { createTempVaults, type TempVaults } from './testing/temp-vaults';

const env = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => env.userData },
  dialog: {},
  shell: {},
  safeStorage: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

import { DailyNoteManager } from './daily-note';
import { OwnWriteLedger } from './own-write-ledger';
import { VaultManager } from './vault-manager';

let vaults: TempVaults;
let vault: VaultManager;

function manager(dir = 'daily', templates = 'templates'): DailyNoteManager {
  const config = { get: () => ({ daily: { dir }, templates: { dir: templates } }) } as unknown as AppConfigStore;
  return new DailyNoteManager(vault, config);
}

/** 5 September 2026, 14:32:07 local time. */
const NOW = new Date(2026, 8, 5, 14, 32, 7);

beforeEach(() => {
  vaults = createTempVaults();
  env.userData = vaults.userData;
  vault = new VaultManager();
});

afterEach(() => {
  vi.useRealTimers();
  vaults.dispose();
});

describe('DailyNoteManager.ensureTodayNote', () => {
  it('creates the note under year and month, from a starter template it leaves for editing', async () => {
    const { path: relPath } = await manager().ensureTodayNote(NOW);

    expect(relPath).toBe('daily/2026/09/2026-09-05.md');
    expect(vaults.read(vaults.a, relPath)).toBe(
      '---\ntitle: "2026-09-05"\ncreated: "2026-09-05T14:32:07"\nupdated: "2026-09-05T14:32:07"\n---\n\n# 2026-09-05\n\n## 14:32\n',
    );
    // The template keeps its placeholders -- it is the user's to edit.
    expect(vaults.read(vaults.a, 'templates/daily.md')).toContain('# {{date}}');
  });

  it('uses the template of the vault and the configured folder', async () => {
    vaults.put(vaults.a, 'templates/daily.md', 'Journal {{title}} at {{time}}\n');

    const { path: relPath } = await manager('journal/days').ensureTodayNote(NOW);

    expect(relPath).toBe('journal/days/2026/09/2026-09-05.md');
    expect(vaults.read(vaults.a, relPath)).toBe('Journal 2026-09-05 at 14:32\n');
    expect(vaults.read(vaults.a, 'templates/daily.md')).toBe('Journal {{title}} at {{time}}\n');
  });

  it('reads and scaffolds daily.md in the effective templates folder (req-480 c)', async () => {
    vaults.put(vaults.a, 'templates/daily.md', 'the old place {{date}}\n');
    vaults.put(vaults.a, 'library/daily.md', 'Library {{title}}\n');

    const { path: relPath } = await manager('daily', 'library').ensureTodayNote(NOW);
    expect(vaults.read(vaults.a, relPath)).toBe('Library 2026-09-05\n');

    await expect(manager('daily', 'library').noteContentFor('2026-02-01')).resolves.toBe('Library 2026-02-01\n');

    const { path: fresh } = await manager('days', 'Notes/Templates/').ensureTodayNote(NOW);
    expect(vaults.read(vaults.a, fresh)).toContain('# 2026-09-05');
    expect(vaults.read(vaults.a, 'Notes/Templates/daily.md')).toContain('# {{date}}');
  });

  it('writes through the vault manager and reports what it created', async () => {
    const ledger = new OwnWriteLedger();
    vault = new VaultManager(ledger);
    const created: Array<{ vaultId: string; paths: readonly string[] }> = [];
    const config = { get: () => ({ daily: { dir: 'daily' }, templates: { dir: 'templates' } }) } as unknown as AppConfigStore;
    const notes = new DailyNoteManager(vault, config, (vaultId, paths) =>
      created.push({ vaultId, paths }),
    );

    const { path: relPath } = await notes.ensureTodayNote(NOW);

    expect(created).toEqual([{ vaultId: 'va', paths: ['templates/daily.md', relPath] }]);
    // Both writes are in the own-write ledger: the watcher drops their echo.
    for (const rel of ['templates/daily.md', relPath]) {
      const mtimeMs = fs.statSync(path.join(vaults.a, rel)).mtimeMs;
      expect(ledger.isOwnEvent('va', rel, 'add', mtimeMs)).toBe(true);
    }

    // The note exists now: nothing is written, nothing reported.
    await notes.ensureTodayNote(NOW);
    expect(created).toHaveLength(1);
  });

  it('returns the existing note untouched', async () => {
    vaults.put(vaults.a, 'daily/2026/09/2026-09-05.md', 'what I wrote this morning');

    await expect(manager().ensureTodayNote(NOW)).resolves.toMatchObject({ path: 'daily/2026/09/2026-09-05.md' });

    expect(vaults.read(vaults.a, 'daily/2026/09/2026-09-05.md')).toBe('what I wrote this morning');
    expect(vaults.exists(vaults.a, 'templates')).toBe(false);
  });

  it('writes into the active vault only', async () => {
    vault.setActiveVault('vb');
    await manager().ensureTodayNote(NOW);
    expect(vaults.exists(vaults.b, 'daily/2026/09/2026-09-05.md')).toBe(true);
    expect(vaults.exists(vaults.a, 'daily')).toBe(false);
  });

  it('refuses without an active vault, or when its folder is gone', async () => {
    fs.rmSync(vaults.a, { recursive: true });
    await expect(manager().ensureTodayNote(NOW)).rejects.toThrow('No workspace is open');

    vault.removeVault('va');
    vault.removeVault('vb');
    await expect(manager().ensureTodayNote(NOW)).rejects.toThrow('No workspace is open');
  });
});

describe('DailyNoteManager.ensureNote (req-680, the journal’s creation)', () => {
  it('creates the note of a day from the template without its lone time heading', async () => {
    const result = await manager().ensureNote('2026-09-05', { now: NOW, timeHeading: false });

    expect(result).toMatchObject({ path: 'daily/2026/09/2026-09-05.md', created: true });
    expect(vaults.read(vaults.a, result.path)).toBe(
      '---\ntitle: "2026-09-05"\ncreated: "2026-09-05T14:32:07"\nupdated: "2026-09-05T14:32:07"\n---\n\n# 2026-09-05\n\n',
    );
    // The starter template it scaffolds keeps the heading -- the quick capture still writes it.
    expect(vaults.read(vaults.a, 'templates/daily.md')).toContain('## {{time}}');
  });

  it('keeps a heading that carries more than the time, and the owner’s template otherwise', async () => {
    vaults.put(vaults.a, 'templates/daily.md', '# {{date}}\r\n\r\n### {{time}}\r\n\r\n## Log {{time}}\r\nPlans\r\n');

    const result = await manager().ensureNote('2026-09-05', { now: NOW, timeHeading: false });

    expect(vaults.read(vaults.a, result.path)).toBe('# 2026-09-05\r\n\r\n\r\n## Log 14:32\r\nPlans\r\n');
  });

  it('answers an existing note untouched, and is the path the quick capture takes', async () => {
    vaults.put(vaults.a, 'daily/2026/09/2026-09-05.md', 'mine');

    await expect(manager().ensureNote('2026-09-05', { timeHeading: false })).resolves.toMatchObject({ path: 'daily/2026/09/2026-09-05.md', created: false });
    expect(vaults.read(vaults.a, 'daily/2026/09/2026-09-05.md')).toBe('mine');
    await expect(manager().ensureTodayNote(NOW)).resolves.toMatchObject({ path: 'daily/2026/09/2026-09-05.md' });
  });

  it('creates a past day’s note with that day’s date and refuses what is no date', async () => {
    const result = await manager().ensureNote('2026-09-01', { now: NOW, timeHeading: false });

    expect(result.path).toBe('daily/2026/09/2026-09-01.md');
    expect(vaults.read(vaults.a, result.path)).toContain('# 2026-09-01');
    await expect(manager().ensureNote('1.9.2026')).rejects.toThrow('Not a YYYY-MM-DD date');
  });
});

describe('DailyNoteManager.noteContentFor', () => {
  it('previews a note for another day without writing anything', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);

    const content = await manager().noteContentFor('2026-01-31');

    // The day is the one asked for, the time is now.
    expect(content).toContain('title: "2026-01-31"');
    expect(content).toContain('created: "2026-01-31T14:32:07"');
    expect(content).toContain('## 14:32');
    expect(vaults.exists(vaults.a, 'templates')).toBe(false);
    expect(vaults.exists(vaults.a, 'daily')).toBe(false);
  });

  it('uses the template of the vault', async () => {
    vaults.put(vaults.a, 'templates/daily.md', 'Day {{date}}');
    await expect(manager().noteContentFor('2026-02-01')).resolves.toBe('Day 2026-02-01');
  });

  it('refuses something that is not a date', async () => {
    await expect(manager().noteContentFor('5.9.2026')).rejects.toThrow('Not a YYYY-MM-DD date');
    await expect(manager().noteContentFor('2026-9-5')).rejects.toThrow('Not a YYYY-MM-DD date');
  });
});

describe('a file that is there and cannot be read', () => {
  const failure = (code: string): Error => Object.assign(new Error(`${code}: locked`), { code });
  afterEach(() => vi.restoreAllMocks());

  it('gets no second daily note in its place', async () => {
    const stat = fs.promises.stat;
    vi.spyOn(fs.promises, 'stat').mockImplementation(((file: string) =>
      file.endsWith('2026-09-05.md') ? Promise.reject(failure('EPERM')) : stat(file)) as typeof fs.promises.stat);
    await expect(manager().ensureTodayNote(NOW)).rejects.toThrow('EPERM');
    expect(vaults.exists(vaults.a, 'daily')).toBe(false);
    expect(vaults.exists(vaults.a, 'templates')).toBe(false);
  });

  it('is not replaced by the starter template', async () => {
    vaults.put(vaults.a, 'templates/daily.md', 'mine');
    vi.spyOn(vault, 'readFile').mockRejectedValue(failure('EBUSY'));
    await expect(manager().ensureTodayNote(NOW)).rejects.toThrow('EBUSY');
    expect(vaults.read(vaults.a, 'templates/daily.md')).toBe('mine');
  });
});
