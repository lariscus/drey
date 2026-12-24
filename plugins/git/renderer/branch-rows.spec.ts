import { describe, expect, it } from 'vitest';
import type { PluginI18nApi } from '../../../shared/plugin-api/renderer';
import type { GitBranch } from '../shared/status.js';
import { branchRows, type BranchListInput } from './branch-rows.js';

const i18n = { t: (key: string) => key } as unknown as PluginI18nApi;
const branches: readonly GitBranch[] = [
  { name: 'main', remote: false, current: true, folder: 'E:/repo' },
  { name: 't/gone', remote: false, current: false },
  { name: 't/seed', remote: false, current: false, folder: 'E:/trees/seed' },
  { name: 'topic', remote: false, current: false },
  { name: 'origin/later', remote: true, current: false },
];
const titles = new Map([['t/seed', 'Plant the seed'], ['t/gone', 'Old nut']]);
const rows = (over: Partial<BranchListInput> = {}): unknown[] =>
  branchRows(i18n, { branches, titles, query: '', mode: 'switch', blocked: null, ...over }).map((row) =>
    [row.kind, row.kind === 'create' ? row.name : row.kind === 'folder' ? row.branch.name : (row.title ?? row.branch.name), row.off]);

describe('branchRows', () => {
  it("shows a ticket's branch by its title, with the way to its folder", () => {
    expect(rows()).toEqual([
      ['branch', 'main', null],
      ['branch', 'topic', null],
      ['branch', 'Old nut', null],
      ['folder', 't/gone', 'git.branch_picker.no_folder'],
      ['branch', 'Plant the seed', 'git.branch_picker.elsewhere'],
      ['folder', 't/seed', null],
      ['branch', 'origin/later', null],
    ]);
  });

  it('knows no ticket when nobody says so', () => {
    expect(rows({ titles: new Map() }).some((row) => (row as string[])[0] === 'folder')).toBe(false);
  });

  it('finds a ticket by its title', () => {
    expect(rows({ query: 'seed plant' })).toEqual([]);
    expect(rows({ query: 'the see' })).toEqual([['branch', 'Plant the seed', 'git.branch_picker.elsewhere'], ['folder', 't/seed', null]]);
  });

  it('greys every switch with the reason while a merge is open, never the way to a folder', () => {
    const off = rows({ blocked: 'merging', query: 'topi' });
    expect(off).toEqual([['branch', 'topic', 'merging'], ['create', 'topi', 'merging']]);
    expect(rows({ blocked: 'merging' })).toContainEqual(['folder', 't/seed', null]);
  });

  it('merges a branch that is checked out elsewhere, and offers no folders there', () => {
    expect(rows({ mode: 'merge' })).toEqual([['branch', 'topic', null], ['branch', 'Old nut', null], ['branch', 'Plant the seed', null], ['branch', 'origin/later', null]]);
  });
});
