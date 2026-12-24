import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }));

import { parseEntryRefs } from './clipboard-handlers';

describe('parseEntryRefs (req-765)', () => {
  it('keeps vault id and relative path of each entry, and nothing else', () => {
    expect(parseEntryRefs([{ vaultId: 'va', relativePath: 'a.md', absolutePath: 'C:\\x' }])).toEqual([
      { vaultId: 'va', relativePath: 'a.md' },
    ]);
    expect(parseEntryRefs([])).toEqual([]);
  });

  it('refuses anything that is not a list of entries', () => {
    expect(parseEntryRefs('a.md')).toBeNull();
    expect(parseEntryRefs([null])).toBeNull();
    expect(parseEntryRefs([{ vaultId: 'va' }])).toBeNull();
    expect(parseEntryRefs([{ vaultId: 1, relativePath: 'a.md' }])).toBeNull();
  });
});
