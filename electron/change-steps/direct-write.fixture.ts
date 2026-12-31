import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { VaultFileEntry, VaultStatus } from '../../shared/ipc-api';
import { NO_LINKS } from '../../shared/no-links.fixture';
import { NoteChangedError } from '../../shared/note-changed';
import { GivenTexts, stepSession, suggestSession, VaultTools, type OpenDocs, type ToolVault, type VaultCallOptions } from '../../shared/vault-tools';
import { atomicWriteFile } from '../safe-file';
import { ChangeStepStore } from './change-step-store';
import { ChangeSteps } from './change-steps';

export interface Tab {
  buffer: string;
  saved: string;
}

/** Notes on a disk in memory, open tabs over them, the real tools, and the real store of the steps in a folder. */
export function world(files: Record<string, string>) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'drey-steps-'));
  const disk = new Map(Object.entries(files).map(([name, text]) => [name, { text, modifiedMs: 1 }]));
  const tabs = new Map<string, Tab>();
  const asks: string[] = [];
  const state = { confirm: true, beforeWrite: (): void => undefined, replace: atomicWriteFile as (file: string, text: string) => Promise<void> };
  const vault: ToolVault = {
    listVaults: () => [{ id: 'v', name: 'Notes', path: '/v', exists: true, active: true } as VaultStatus],
    getActiveVaultId: () => 'v',
    listFiles: async () => [...disk.keys()].map((name): VaultFileEntry => ({ name, relativePath: name, type: 'file' })),
    listMarkdownFiles: async () => [...disk.keys()],
    readFile: async (name) => {
      const file = disk.get(name);
      if (file === undefined) {
        throw new Error('missing');
      }
      return { content: file.text, modifiedMs: file.modifiedMs };
    },
    writeFile: async (name, content, _vault, options) => {
      state.beforeWrite();
      const file = disk.get(name);
      if (options?.baseModifiedMs !== undefined && file?.modifiedMs !== options.baseModifiedMs) {
        throw new NoteChangedError(name);
      }
      disk.set(name, { text: content, modifiedMs: (file?.modifiedMs ?? 0) + 1 });
      return (file?.modifiedMs ?? 0) + 1;
    },
    otherEncoding: async () => false,
    saveAsset: async (_bytes, ext, note) => {
      disk.set(`${note.slice(0, note.lastIndexOf('/') + 1)}attachments/p.${ext}`, { text: 'picture', modifiedMs: 1 });
      return `attachments/p.${ext}`;
    },
    dropAsset: async (stored, note) => void disk.delete(`${note.slice(0, note.lastIndexOf('/') + 1)}${stored}`),
    ...NO_LINKS,
    entryExists: async (name) => disk.has(name),
    deleteEntry: async () => ({ trashed: false }),
    readReviewSidecar: async (name) => disk.get(`${name}.review.yaml`)?.text ?? null,
    changeReviewSidecar: async (name, change) => {
      const next = change(disk.get(`${name}.review.yaml`)?.text ?? null);
      disk.set(`${name}.review.yaml`, { text: next ?? '', modifiedMs: 1 });
    },
  };
  const openDocs: OpenDocs = {
    peek: async (_vault, name) => {
      const tab = tabs.get(name);
      return tab === undefined ? null : { content: tab.buffer, dirty: tab.buffer !== tab.saved };
    },
    dirty: async () => [...tabs].filter(([, tab]) => tab.buffer !== tab.saved).map(([name, tab]) => ({ vaultId: 'v', path: name, content: tab.buffer })),
    apply: async (_vault, name, change, options) => {
      state.beforeWrite();
      const tab = tabs.get(name)!;
      if (tab.buffer !== change.before) {
        return 'refused';
      }
      tab.buffer = change.after;
      if (!options.save) {
        return 'unsaved';
      }
      tab.saved = change.after;
      disk.set(name, { text: change.after, modifiedMs: 9 });
      return 'saved';
    },
    relink: async () => true,
    moved: async () => undefined,
    closed: async () => undefined,
  };
  const open = (): ChangeSteps =>
    new ChangeSteps({ vault, openDocs, isGone: async ({ path: name }) => !disk.has(name), announce: () => undefined, changed: () => undefined, store: new ChangeStepStore({ root, replace: (file, text) => state.replace(file, text) }) });
  const steps = open();
  const tools = new VaultTools({
    vault,
    openDocs,
    steps,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false }, templates: { dir: 'forms', promptsDir: 'orders' } }),
    confirmWrite: async ({ path: name }) => {
      asks.push(name);
      return state.confirm;
    },
    approve: async () => true,
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
    announce: () => undefined,
    announceRefresh: () => undefined,
    announceReview: () => undefined,
  });
  return {
    root,
    tools,
    steps,
    asks,
    state,
    text: (name: string): string => tabs.get(name)?.buffer ?? disk.get(name)?.text ?? '',
    onDisk: (name: string): string | undefined => disk.get(name)?.text,
    putOnDisk: (name: string, text: string): void => void disk.set(name, { text, modifiedMs: (disk.get(name)?.modifiedMs ?? 0) + 1 }),
    tab: (name: string, buffer?: string): Tab => {
      const saved = disk.get(name)!.text;
      const tab = { buffer: buffer ?? saved, saved };
      tabs.set(name, tab);
      return tab;
    },
    closeTab: (name: string): void => void tabs.delete(name),
    remove: (name: string): void => void disk.delete(name),
    /** The app started again: nothing but the files is left. */
    restarted: open,
    close: (): void => rmSync(root, { recursive: true, force: true }),
  };
}

/** One request of the owner's in a conversation. */
export const request = (extra: Partial<VaultCallOptions> = {}): VaultCallOptions => ({
  origin: 'assistant',
  write: 'confirm',
  suggest: suggestSession('Assistant'),
  steps: stepSession(),
  given: new GivenTexts(),
  ...extra,
});

export const said = (result: { content: { text: string }[] }): string => result.content.map((one) => one.text).join('\n');
