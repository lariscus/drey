import { TestBed } from '@angular/core/testing';
import type { FilesRootItem } from '../../../shared/plugin-api/files-root';
import { BranchTitlesService } from './branch-titles.service';
import { FilesRootItemsService } from './files-root-items.service';

const item = (text: string): FilesRootItem => ({ icon: 'git-branch', text, title: text, open: () => undefined });

describe('FilesRootItemsService', () => {
  it('keeps one item per folder, and none after the plugin ended', () => {
    const items = TestBed.inject(FilesRootItemsService);
    items.set('git', 'repo', item('main'));
    items.set('git', 'repo', item('other'));
    expect(items.of('repo')?.text).toBe('other');
    expect(items.of('notes')).toBeNull();
    items.set('git', 'repo', null);
    expect(items.of('repo')).toBeNull();
    items.set('git', 'repo', item('main'));
    items.clear('git');
    expect(items.of('repo')).toBeNull();
  });
});

describe('BranchTitlesService', () => {
  const repo = { vaultId: 'repo', root: 'E:/repo' };

  it('puts the sources together, and leaves out one that fails', () => {
    const titles = TestBed.inject(BranchTitlesService);
    titles.register(() => {
      throw new Error('broken');
    });
    titles.register(({ vaultId }) => ({ 't/seed': `Seed of ${vaultId}`, 't/empty': ' ' }));
    const off = titles.register(() => ({ 't/seed': 'Later', 't/other': 'Other' }));
    expect([...titles.of(repo)]).toEqual([['t/seed', 'Seed of repo'], ['t/other', 'Other']]);
    off();
    expect([...titles.of(repo).keys()]).toEqual(['t/seed']);
  });
});
