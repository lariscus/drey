import { describe, expect, it } from 'vitest';
import type { VaultStatus } from '../ipc-api';
import type { ToolVault, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';
import { NO_LINKS } from '../no-links.fixture';

/**
 * The model's view of a live note (req-310). The owner may type while a turn runs,
 * also between the send and that write: an exact replace only touches its own text
 * (and misses loudly), but a whole-file overwrite built on the older text would drop his keystrokes.
 */

const SENT = '# Concept\n\n## Goal\nTalk first.\n';
const TYPED = '# Concept\n\n## Goal\nTalk first, always.\n';

function rig(buffer: { text: string }): { tools: VaultTools; applied: string[] } {
  const applied: string[] = [];
  const vault: ToolVault = {
    listVaults: () => [{ id: 'notes', name: 'notes', path: '/v', exists: true, active: true } as VaultStatus],
    getActiveVaultId: () => 'notes',
    listFiles: async () => [],
    listMarkdownFiles: async () => ['c.md'],
    readFile: async () => ({ content: buffer.text, modifiedMs: 1 }),
    writeFile: async () => 2,
    ...NO_LINKS,
    deleteEntry: async () => ({ trashed: false }),
  };
  const deps: VaultToolDeps = {
    vault,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async () => true,
    approve: async () => true,
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
    announce: () => undefined,
    announceRefresh: () => undefined,
    openDocs: {
      peek: async () => ({ content: buffer.text, dirty: true }),
      dirty: async () => [],
      apply: async (_vault, _path, { after }) => {
        buffer.text = after;
        applied.push(after);
        return 'unsaved';
      },
      relink: async () => true,
      moved: async () => undefined,
      closed: async () => undefined,
    },
  };
  return { tools: new VaultTools(deps), applied };
}

const options = (seen: { text: string }) => ({
  write: 'off' as const,
  files: [{ vaultId: 'notes', path: 'c.md', live: true, liveSeen: seen }],
});
const textOf = (result: { content: { text: string }[] }): string => result.content.map((c) => c.text).join('\n');

describe('a live note the owner typed into before the first write', () => {
  it('refuses a whole-file overwrite once, writes nothing, and lets the retry through', async () => {
    const buffer = { text: TYPED };
    const seen = { text: SENT };
    const { tools, applied } = rig(buffer);
    const args = { path: 'c.md', mode: 'overwrite', content: '# Concept\n\nRewritten.\n' };

    const refused = await tools.call('vault_write', args, options(seen));
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toContain('was changed by the user since you last read it');
    expect(applied).toEqual([]);
    expect(buffer.text).toBe(TYPED);

    const retry = await tools.call('vault_write', args, options(seen));
    expect(retry.isError).toBeFalsy();
    expect(applied).toEqual(['# Concept\n\nRewritten.\n']);
  });

  it('lets an exact replace through — it only touches its own text — and keeps his keystrokes', async () => {
    const buffer = { text: TYPED };
    const seen = { text: SENT };
    const { tools, applied } = rig(buffer);

    const done = await tools.call(
      'vault_edit',
      { path: 'c.md', edits: [{ old_text: '## Goal', new_text: '## Aim' }] },
      options(seen),
    );

    expect(done.isError).toBeFalsy();
    expect(applied).toEqual(['# Concept\n\n## Aim\nTalk first, always.\n']);
    // The model still has not seen what he typed: a later overwrite is refused too.
    const later = await tools.call(
      'vault_write',
      { path: 'c.md', mode: 'overwrite', content: 'x' },
      options(seen),
    );
    expect(later.isError).toBe(true);
  });

  it('does not interfere when nothing was typed, and follows its own writes', async () => {
    const buffer = { text: SENT };
    const seen = { text: SENT };
    const { tools } = rig(buffer);

    const first = await tools.call('vault_write', { path: 'c.md', mode: 'overwrite', content: 'one\n' }, options(seen));
    const second = await tools.call('vault_write', { path: 'c.md', mode: 'overwrite', content: 'two\n' }, options(seen));

    expect(first.isError).toBeFalsy();
    expect(second.isError).toBeFalsy();
    expect(seen.text).toBe('two\n');
  });

  it('is no guard for a caller that passes no box (a worker, the MCP)', async () => {
    const buffer = { text: TYPED };
    const { tools } = rig(buffer);

    const done = await tools.call(
      'vault_write',
      { path: 'c.md', mode: 'overwrite', content: 'x\n' },
      { write: 'off', files: [{ vaultId: 'notes', path: 'c.md', live: true }] },
    );

    expect(done.isError).toBeFalsy();
  });
});
