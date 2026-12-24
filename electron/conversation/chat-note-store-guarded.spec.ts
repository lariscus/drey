import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatNoteTurn } from '../../shared/conversation';
import type { VaultChatNoteStore } from '../../shared/conversation/vault-store';
import { createTempVaults, type TempVaults } from '../testing/temp-vaults';

const env = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({ app: { getPath: () => env.userData }, dialog: {}, shell: {}, BrowserWindow: { getAllWindows: () => [] } }));

import { VaultManager } from '../vault-manager';
import { createChatNoteStore } from './chat-note-store';

const turn = (text: string): ChatNoteTurn => ({ role: 'user', at: '2026-12-22T10:00:00', meta: {}, text, attachments: [], tool: [], context: [], contextStatus: null, start: 0 });

/** A chat note over a real vault whose open tab saves itself right after the store has read the note. */
describe('a chat note saved by its tab while the store changes it', () => {
  let NOTE: string;
  let vaults: TempVaults;
  let store: VaultChatNoteStore;
  let file: string;
  /** The saves still to come between a read and the write that follows it. */
  let saves: number;
  const text = (): string => fs.readFileSync(file, 'utf8');

  beforeEach(async () => {
    vaults = createTempVaults();
    env.userData = vaults.userData;
    saves = 0;
    let clock = 4_000_000_000;
    const save = (): void => {
      if (saves > 0) {
        saves--;
        fs.appendFileSync(file, `typed ${saves}\n`);
        fs.utimesSync(file, ++clock, clock);
      }
    };
    const manager = new VaultManager();
    const readFile = manager.readFile.bind(manager);
    manager.readFile = async (...args) => {
      const read = await readFile(...args);
      save();
      return read;
    };
    const writeGuarded = manager.writeGuarded.bind(manager);
    manager.writeGuarded = async (...args) => {
      const outcome = await writeGuarded(...args);
      if (outcome.kind === 'conflict') {
        save();
      }
      return outcome;
    };
    store = createChatNoteStore({ vaultManager: manager, vaultAnnouncer: () => null, log: () => undefined });
    NOTE = await store.create({ text: 'Old', provider: 'p' });
    file = path.join(vaults.a, NOTE);
    await store.append(NOTE, turn('asked'));
  });

  afterEach(() => vaults.dispose());

  it.each([
    ['a turn', (id: string) => store.append(id, turn('a new turn')), 'a new turn'],
    ['a title only while it is the old one', (id: string) => store.setTitle(id, 'Newer', { ifTitle: 'Old' }), 'title: "Newer"'],
    ['a title', (id: string) => store.setTitle(id, 'New'), 'title: "New"'],
    ['the Private read', (id: string) => store.markPrivate(id), 'readPrivate: true'],
  ])('keeps the typed text with %s', async (_name, change, written) => {
    saves = 2;
    await change(NOTE);
    expect(text()).toContain('typed 1\ntyped 0');
    expect(text()).toContain(written);
  });

  it('cuts nothing when the tail is not what was shown any more', async () => {
    const { turns } = await store.read(NOTE);
    saves = 1;
    expect(await store.truncateFrom(NOTE, 0, turns.map((turn) => turn.text))).toBe('moved');
    expect(text()).toContain('typed 0');
  });

  it('fails after a few rounds instead of writing over text it did not read', async () => {
    saves = 100;
    await expect(store.markPrivate(NOTE)).rejects.toThrow('could not be written');
    expect(text()).not.toContain('readPrivate');
    expect(text().match(/typed/g)).toHaveLength(100 - saves);
    // A note that is gone is not made anew.
    saves = 0;
    fs.rmSync(file);
    await expect(store.setTitle(NOTE, 'New')).rejects.toThrow('not found');
    expect(fs.existsSync(file)).toBe(false);
  });
});
