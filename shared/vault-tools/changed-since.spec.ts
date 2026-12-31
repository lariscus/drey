import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import type { ToolVault, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

const at = (day: number, hour = 12): number => new Date(2026, 11, day, hour).getTime();
/** When each file was changed; the picture is no note. */
const TIMES: Readonly<Record<string, number>> = { 'plans/old.md': at(20, 23), 'plans/first.md': at(21, 0), 'daily/last.md': at(29), 'plans/api.md': at(24) };

function tools(stats: boolean): VaultTools {
  const vault = {
    listVaults: () => [{ id: 'v', name: 'Notes', path: '/n', exists: true, active: true } as VaultStatus],
    getActiveVaultId: () => 'v',
    listFiles: async () => [...Object.keys(TIMES), 'plans/new.png'].map((path): VaultFileEntry => ({ name: path.split('/').pop()!, relativePath: path, type: 'file' })),
    readFile: async () => Promise.reject(new Error('no text is read for a day')),
    realPath: async (path: string) => path,
    ...(stats ? { listMarkdownStats: async () => Object.entries(TIMES).map(([path, mtimeMs]) => ({ path, mtimeMs, size: 1 })) } : {}),
  } as unknown as ToolVault;
  return new VaultTools({ vault, getSearchProvider: () => null, getTaskProvider: () => null, getConfig: () => ({ mcp: { yolo: false } }) } as unknown as VaultToolDeps);
}
const list = async (args: Record<string, unknown>, stats = true): Promise<string> => (await tools(stats).call('vault_list', args)).content[0]!.text;
const offers = (stats: boolean): boolean => 'changed_since' in tools(stats).list().find(({ name }) => name === 'vault_list')!.inputSchema.properties;

describe('vault_list by day', () => {
  it('names the notes changed on that day or later, newest first, each with its day', async () => {
    expect((await list({ changed_since: '2026-12-21' })).split('\n')).toEqual([
      '3 files in Notes changed since 2026-12-21, newest first:',
      'daily/last.md (changed 2026-12-29)',
      'plans/api.md (changed 2026-12-24)',
      'plans/first.md (changed 2026-12-21)',
    ]);
    expect((await list({ changed_since: '2026-12-21', path: 'plans', glob: 'a*' })).split('\n').slice(1)).toEqual(['plans/api.md (changed 2026-12-24)']);
    expect(await list({ changed_since: '2026-12-30' })).toBe('No files in Notes changed since 2026-12-30.');
  });

  it('takes nothing but a day that exists, and is offered only where the host knows the times', async () => {
    for (const day of ['last week', '2026-02-30', '2026-1-5']) {
      expect(await list({ changed_since: day })).toBe('Error: `changed_since` takes a day as YYYY-MM-DD.');
    }
    expect([offers(true), offers(false)]).toEqual([true, false]);
    expect(await list({ changed_since: '2026-12-21' }, false)).toMatch(/^Error: here it is not known/);
  });
});
