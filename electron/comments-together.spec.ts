import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildThreads, MrsfSidecar } from '../shared/review';
import { VaultTools, type VaultToolDeps } from '../shared/vault-tools';
import { NoteLocks } from '../packages/workspace/src/note-history/note-locks';

const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { LinkGuardedVault } from './mcp';
import { VaultManager } from './vault-manager';

const NOTE = '# Plan\n\nOne goal.\n\nTwo owners.\n';

/** Several writers of one note's comments at the same moment, as two Dreys (or Drey and Drey Service) over one lock folder are. */
describe('comments written at the same moment', () => {
  let tmp = '';
  let vault = '';

  /** One process: its own manager and its own locks over the shared lock folder. */
  function writer(approve: () => Promise<boolean> = async () => true): { tools: VaultTools; manager: VaultManager } {
    const manager = new VaultManager(undefined, undefined, undefined, new NoteLocks(path.join(tmp, 'locks')));
    const deps: VaultToolDeps = {
      vault: new LinkGuardedVault(manager),
      getSearchProvider: () => null,
      getTaskProvider: () => null,
      getConfig: () => ({ mcp: { yolo: true } }),
      confirmWrite: async () => true,
      approve,
      rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
      announce: () => undefined,
      announceRefresh: () => undefined,
    };
    return { tools: new VaultTools(deps), manager };
  }

  const texts = (): string[] => {
    const read = MrsfSidecar.parse(fs.readFileSync(path.join(vault, 'plan.md.review.yaml'), 'utf-8'));
    return read.ok ? buildThreads(read.sidecar.comments()).flatMap((t) => [t.root, ...t.replies]).map((c) => c.text).sort() : [];
  };

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-comments-'));
    electronMock.userData = path.join(tmp, 'user-data');
    vault = path.join(tmp, 'vault');
    fs.mkdirSync(electronMock.userData);
    fs.mkdirSync(vault);
    fs.writeFileSync(path.join(vault, 'plan.md'), NOTE);
    fs.writeFileSync(path.join(electronMock.userData, 'vault-config.json'), JSON.stringify({ version: 2, vaults: [{ id: 'va', name: 'A', path: vault }], activeVaultId: 'va' }));
  });

  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('keeps every comment, whoever wrote it', async () => {
    const [one, two] = [writer().tools, writer().tools];
    const all = Array.from({ length: 8 }, (_, i) => `Remark ${i}`);
    const results = await Promise.all(all.map((text, i) => (i % 2 === 0 ? one : two).call('vault_comment_add', { path: 'plan.md', quote: i < 4 ? 'One goal' : 'Two owners', text }, { author: `W${i % 2}` })));
    expect(results.filter((r) => r.isError)).toEqual([]);
    expect(texts()).toEqual(all);
  });

  it('keeps a reply and a resolve made at the same moment in one thread', async () => {
    const { tools } = writer();
    const opened = await tools.call('vault_comment_add', { path: 'plan.md', quote: 'One goal', text: 'Which?' }, { author: 'W' });
    const thread = /thread (\S+)/.exec(opened.content[0]!.text)![1]!;
    await Promise.all([
      writer().tools.call('vault_comment_reply', { path: 'plan.md', thread, text: 'This one.' }, { author: 'A' }),
      tools.call('vault_comment_resolve', { path: 'plan.md', thread }, { author: 'W' }),
    ]);
    const read = MrsfSidecar.parse(fs.readFileSync(path.join(vault, 'plan.md.review.yaml'), 'utf-8'));
    expect(read.ok && read.sidecar.find(thread)?.resolved).toBe(true);
    expect(texts()).toEqual(['This one.', 'Which?']);
  });
});
