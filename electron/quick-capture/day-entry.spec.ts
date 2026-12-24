import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenTabChange, OpenTabOutcome } from '../../shared/change-in-tab';
import type { AppConfigStore } from '../app-config';
import { createTempVaults, type TempVaults } from '../testing/temp-vaults';

const env = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => env.userData },
  dialog: {},
  shell: {},
  safeStorage: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

import { DailyNoteManager } from '../daily-note';
import { NoteManager } from '../note-manager';
import { VaultManager } from '../vault-manager';
import { DayEntryWriter } from './day-entry';

const NOTE = 'daily/2026/09/2026-09-05.md';
const NOW = new Date(2026, 8, 5, 14, 32, 7);

/** The window with one tab of the day's note, or none; `before` runs ahead of each change that reaches the tab. */
class Tabs {
  open: { content: string; dirty: boolean } | null = null;
  before: () => void = () => undefined;
  answer: OpenTabOutcome | null = null;

  peek = async (vaultId: string, file: string) => (this.open === null ? null : { vaultId, path: file, ...this.open });
  apply = async (_vaultId: string, _file: string, change: OpenTabChange): Promise<OpenTabOutcome> => {
    this.before();
    if (this.answer !== null) return this.answer;
    if (this.open!.content !== change.before) return 'refused';
    this.open = { content: change.after, dirty: true };
    return 'unsaved';
  };
}

let vaults: TempVaults;
let vault: VaultManager;
let tabs: Tabs;

function writer(): DayEntryWriter {
  const config = { get: () => ({ daily: { dir: 'daily' }, templates: { dir: 'templates' } }) } as unknown as AppConfigStore;
  const hooks = { onNoteSaved: () => () => undefined, emitNoteSaved: async () => [], noteWritten: () => undefined };
  return new DayEntryWriter({ days: new DailyNoteManager(vault, config), vault, notes: new NoteManager(vault, hooks), tabs, announce: () => undefined });
}

const attachments = (): string[] => {
  const dir = path.join(vaults.a, 'daily/2026/09/attachments');
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
};

beforeEach(() => {
  vaults = createTempVaults();
  env.userData = vaults.userData;
  vault = new VaultManager();
  tabs = new Tabs();
});
afterEach(() => vaults.dispose());

describe('DayEntryWriter', () => {
  it('writes two entries of one minute under each other, in the entry block of the vault', async () => {
    vaults.put(vaults.a, NOTE, '# Day\r\n\r\nmorning');
    vaults.put(vaults.a, 'templates/entry.md', '### {{time}}\n{{tags}}\n');
    const entries = writer();
    await Promise.all([entries.add({ text: 'one\n\n\n---\n', clipping: null }, NOW), entries.add({ text: 'two', clipping: null }, NOW)]);
    expect(vaults.read(vaults.a, NOTE)).toBe('# Day\r\n\r\nmorning\r\n\r\n### 14:32\r\none\r\n\r\n\r\n---\r\n\r\n### 14:32\r\ntwo\r\n');
  });

  it('puts an entry into the day it is saved on', async () => {
    const entries = writer();
    await entries.add({ text: 'late', clipping: null }, new Date(2026, 8, 5, 23, 59, 59));
    await entries.add({ text: 'early', clipping: null }, new Date(2026, 8, 6, 0, 0, 1));
    expect(vaults.read(vaults.a, NOTE)).toMatch(/## 23:59\nlate\n$/);
    expect(vaults.read(vaults.a, 'daily/2026/09/2026-09-06.md')).toMatch(/## 00:00\nearly\n$/);
  });

  it('puts an entry written on a topic page under its topic, whoever else writes', async () => {
    const entries = writer();
    await Promise.all([entries.add({ text: 'gravel', clipping: null, topic: 'garden' }, NOW), entries.add({ text: 'note', clipping: null }, NOW)]);
    expect(vaults.read(vaults.a, NOTE)).toMatch(/## 14:32\ngravel\n#garden\n\n## 14:32\nnote\n$/);
  });

  it('gives the entry to the tab that holds unsaved text, also when he types meanwhile, and leaves the file alone', async () => {
    vaults.put(vaults.a, NOTE, 'saved');
    tabs.open = { content: 'saved and typed', dirty: true };
    let typed = false;
    tabs.before = () => {
      if (!typed) tabs.open = { content: 'saved and typed more', dirty: true };
      typed = true;
    };
    await writer().add({ text: 'entry', clipping: null }, NOW);
    expect(tabs.open?.content).toBe('saved and typed more\n\n## 14:32\nentry\n');
    expect(vaults.read(vaults.a, NOTE)).toBe('saved');
  });

  it('writes the file anew when another program changed it between reading and writing', async () => {
    vaults.put(vaults.a, NOTE, 'old');
    const readFile = vault.readFile.bind(vault);
    let once = true;
    vault.readFile = async (...args) => {
      const read = await readFile(...args);
      if (once && args[0] === NOTE) {
        once = false;
        vaults.put(vaults.a, NOTE, 'from elsewhere');
        fs.utimesSync(path.join(vaults.a, NOTE), new Date(), new Date(Date.now() + 5_000));
      }
      return read;
    };
    await writer().add({ text: 'entry', clipping: null }, NOW);
    expect(vaults.read(vaults.a, NOTE)).toBe('from elsewhere\n\n## 14:32\nentry\n');
  });

  it('fails with the reason and leaves no picture behind; without an answer of the tab the picture stays', async () => {
    const entry = { text: 'entry', clipping: Buffer.from('png') };
    tabs.open = { content: 'locked', dirty: true };
    tabs.answer = 'refused';
    await expect(writer().add(entry, NOW)).rejects.toThrow('kept changing');
    expect(attachments()).toEqual([]);

    tabs.answer = 'unanswered';
    await expect(writer().add(entry, NOW)).rejects.toThrow('did not answer');
    expect(attachments()).toHaveLength(1);
  });

  it('makes no folder where the workspace is gone', async () => {
    fs.rmSync(vaults.a, { recursive: true });
    await expect(writer().add({ text: 'entry', clipping: Buffer.from('png') }, NOW)).rejects.toThrow();
    expect(fs.existsSync(vaults.a)).toBe(false);
  });
});
