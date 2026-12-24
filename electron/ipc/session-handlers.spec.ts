import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;
const env = vi.hoisted(() => ({ userData: '' }));
const handlers = new Map<string, Handler>();

vi.mock('electron', () => ({
  app: { getPath: () => env.userData },
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
}));

import { NoteHistoryStore } from '../../packages/workspace/src/note-history/note-history-store';
import { OUTSIDE_VAULTS_HISTORY_ID } from '../../shared/external-open';
import { IPC_CHANNELS, type NoteHistoryEntry } from '../../shared/ipc-api';
import { ExternalFileGate, type ExternalFileRoutes } from '../external-open';
import { SessionBackupStore } from '../session';
import type { VaultManager } from '../vault-manager';
import { registerSessionHandlers } from './session-handlers';

const ID = '11111111-1111-4111-8111-111111111111';

describe('session handlers', () => {
  let file: string;
  let gate: ExternalFileGate;
  const flushStorageData = vi.fn();

  /** One run of the app: the read allowlist of the files outside the vaults starts empty. */
  function run(): void {
    handlers.clear();
    gate = new ExternalFileGate(() => [], () => undefined, 1_000_000);
    const noteHistory = new NoteHistoryStore({ root: path.join(env.userData, 'history'), limits: () => ({ enabled: true, keepDays: 30, maxPerFile: 50 }), replace: (target, text) => fs.promises.writeFile(target, text, 'utf8') });
    gate.useHistory(noteHistory);
    const vaultManager = { resolveVaultId: (id?: string) => id ?? 'v1' } as unknown as VaultManager;
    registerSessionHandlers({ sessionBackups: new SessionBackupStore(), noteHistory, vaultManager, externalFiles: gate });
  }
  const call = (channel: string, ...args: unknown[]): Promise<unknown> => handlers.get(channel)!({ sender: { session: { flushStorageData } } }, ...args);

  beforeEach(() => {
    env.userData = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-session-')));
    file = path.join(env.userData, 'outside.md');
    fs.writeFileSync(file, 'on disk');
    run();
  });

  afterEach(() => fs.rmSync(env.userData, { recursive: true, force: true }));

  it('puts the list of tabs on disk with the first text of a copy: only that list names it', async () => {
    flushStorageData.mockClear();
    await call(IPC_CHANNELS.sessionWriteBackup, ID, 'typed');
    expect(flushStorageData).toHaveBeenCalledOnce();
    await call(IPC_CHANNELS.sessionWriteBackup, ID, 'typed on');
    expect(flushStorageData).toHaveBeenCalledOnce();
    // A copy of the last run is named already.
    run();
    await call(IPC_CHANNELS.sessionReadBackup, ID);
    await call(IPC_CHANNELS.sessionWriteBackup, ID, 'and on');
    expect(flushStorageData).toHaveBeenCalledOnce();
  });

  it('lets the next run read and save a file outside the vaults whose unsaved text was kept', async () => {
    gate.admitKept(file);
    await call(IPC_CHANNELS.sessionWriteBackup, ID, 'typed', { external: file });
    run();
    await expect(gate.read(file)).rejects.toThrow();
    expect(await call(IPC_CHANNELS.sessionReadBackup, ID)).toMatchObject({ content: 'typed', external: file });
    expect((await gate.read(file)).content).toBe('on disk');
    await gate.save({ path: file, body: 'typed' });
    expect(fs.readFileSync(file, 'utf8')).toBe('typed');
  });

  it('never opens a path the window made up: only one main itself admitted is kept', async () => {
    await call(IPC_CHANNELS.sessionWriteBackup, ID, 'typed', { external: file });
    run();
    const kept = await call(IPC_CHANNELS.sessionReadBackup, ID);
    expect(kept).toMatchObject({ content: 'typed' });
    expect(kept).not.toHaveProperty('external');
    await expect(gate.read(file)).rejects.toThrow();
  });

  it('lists and reads the versions of a file outside the vaults, and keeps a text of it', async () => {
    gate.admitKept(file);
    await gate.save({ path: file, body: 'second' });
    expect(await call(IPC_CHANNELS.historyCapture, file, 'only in the tab', 'conflict', OUTSIDE_VAULTS_HISTORY_ID)).toBe(true);
    const entries = (await call(IPC_CHANNELS.historyList, file, OUTSIDE_VAULTS_HISTORY_ID)) as NoteHistoryEntry[];
    const texts = await Promise.all(entries.map((entry) => call(IPC_CHANNELS.historyRead, file, entry.id, OUTSIDE_VAULTS_HISTORY_ID)));
    expect(texts).toEqual(['only in the tab', 'on disk']);
  });

  it('answers and keeps no version of a file main does not serve', async () => {
    gate.admitKept(file);
    await gate.save({ path: file, body: 'second' });
    const [entry] = (await call(IPC_CHANNELS.historyList, file, OUTSIDE_VAULTS_HISTORY_ID)) as NoteHistoryEntry[];
    run();
    expect(await call(IPC_CHANNELS.historyList, file, OUTSIDE_VAULTS_HISTORY_ID)).toEqual([]);
    expect(await call(IPC_CHANNELS.historyRead, file, entry!.id, OUTSIDE_VAULTS_HISTORY_ID)).toBeNull();
    expect(await call(IPC_CHANNELS.historyCapture, file, 'made up', 'conflict', OUTSIDE_VAULTS_HISTORY_ID)).toBe(false);
    // A document route that claims the file serves it in any run (a ticket).
    gate.useDocumentRoutes({ fileRouteFor: () => ({ route: {} }), readOnlyFileOf: () => false, readOnlyRootOf: () => null, fileTitleOf: () => null } as unknown as ExternalFileRoutes);
    expect(await call(IPC_CHANNELS.historyList, file, OUTSIDE_VAULTS_HISTORY_ID)).toHaveLength(1);
  });

  it('keeps versions of a text file outside the vaults too', async () => {
    const text = path.join(env.userData, 'outside.txt');
    gate.admitKept(text);
    expect(await call(IPC_CHANNELS.historyCapture, text, 'typed', 'conflict', OUTSIDE_VAULTS_HISTORY_ID)).toBe(true);
  });
});
