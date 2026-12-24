import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import { sectionRange } from './read';
import type { ToolVault, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';
import { NO_LINKS } from '../no-links.fixture';

const NOTE = ['# Concept', '', '## Open questions', 'first', '', '## Design', 'text', '', '## Open questions', 'second', ''].join('\n');

function tools(): VaultTools {
  const vault: ToolVault = {
    listVaults: () => [{ id: 'notes', name: 'notes', path: '/v', exists: true, active: true } as VaultStatus],
    getActiveVaultId: () => 'notes',
    listFiles: async () => [{ name: 'c.md', relativePath: 'c.md', type: 'file' } as VaultFileEntry],
    listMarkdownFiles: async () => ['c.md'],
    readFile: async () => ({ content: NOTE, modifiedMs: 1 }),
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
  };
  return new VaultTools(deps);
}

const textOf = (result: { content: { text: string }[] }): string => result.content.map((c) => c.text).join('\n');

describe('vault_read by heading — a repeated heading (req-349)', () => {
  it('reads the first match and names the line of every other one', async () => {
    const result = await tools().call('vault_read', { path: 'c.md', heading: 'Open questions' }, { write: 'auto' });
    const text = textOf(result);

    expect(text).toContain('3: ## Open questions');
    expect(text).toContain('4: first');
    expect(text).not.toContain('10: second');
    expect(text).toContain('also at line 9');
    expect(text).toContain('start_line');
  });

  it('names several other matches, and says nothing where the heading is unique', async () => {
    expect(sectionRange(['# A', '## X', '## X', '## X'].join('\n'), 'x')).toMatchObject({ from: 2, others: [3, 4] });
    const unique = await tools().call('vault_read', { path: 'c.md', heading: 'Design' }, { write: 'auto' });
    expect(textOf(unique)).not.toContain('also at');
  });

  it('prefers an exact match over a contains match', () => {
    expect(sectionRange(['# A', '## Open', '## Open questions'].join('\n'), 'open')).toMatchObject({ from: 2, others: [] });
  });
});
