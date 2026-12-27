import { describe, expect, it } from 'vitest';
import type { VaultStatus } from '../ipc-api';
import { NO_LINKS } from '../no-links.fixture';
import type { VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

const LINES = 2_500;
const NOTE = Array.from({ length: LINES }, (_, at) => `line ${at + 1} of the long note, with some words`).join('\n');

const read = async (args: Record<string, unknown>, resultChars?: number): Promise<string> => {
  const deps: VaultToolDeps = {
    vault: {
      listVaults: () => [{ id: 'notes', name: 'notes', path: '/v', exists: true, active: true } as VaultStatus],
      getActiveVaultId: () => 'notes',
      listFiles: async () => [],
      listMarkdownFiles: async () => ['long.md'],
      readFile: async () => ({ content: NOTE, modifiedMs: 1 }),
      writeFile: async () => 2,
      ...NO_LINKS,
      deleteEntry: async () => ({ trashed: false }),
    },
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async () => true,
    approve: async () => true,
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
    announce: () => undefined,
    announceRefresh: () => undefined,
  };
  const result = await new VaultTools(deps).call('vault_read', { path: 'long.md', ...args }, { write: 'auto', ...(resultChars === undefined ? {} : { resultChars }) });
  return result.content.map((part) => ('text' in part ? part.text : '')).join('\n');
};

describe('how much one read of a long note returns', () => {
  it('all of it where the window has the room', async () => {
    expect(await read({}, 200_000)).toContain(`all ${LINES} lines]`);
  });

  it('what one answer holds of it otherwise, and where to go on', async () => {
    const text = await read({}, 40_000);
    expect(text.length).toBeLessThanOrEqual(40_000);
    expect(text).toMatch(/Continue with start_line=\d+/);
  });

  it('the lines asked for, whatever the room', async () => {
    expect(await read({ start_line: 5, line_count: 3 }, 200_000)).toContain('lines 5–7 of');
  });

  it('a cautious part where the window is not known', async () => {
    const text = await read({});
    expect(text.length).toBeLessThan(13_000);
    expect(text).toContain('Continue with start_line=');
  });
});
