import { describe, expect, it } from 'vitest';
import { frontVaultIds, linkReach } from './front-vaults';

const PLAIN = [{ id: 'repo', active: false }, { id: 'main', active: true }];
const BESIDE = [...PLAIN, { id: 'notes', active: false, notes: true as const }];

describe('the vaults in front', () => {
  it('are the project, and the notes folder beside it', () => {
    expect(frontVaultIds(PLAIN)).toEqual(['main']);
    expect(frontVaultIds(BESIDE)).toEqual(['main', 'notes']);
    expect(frontVaultIds([{ id: 'both', active: true, notes: true }])).toEqual(['both']);
  });
});

describe('where a link may lead', () => {
  it('stays at home without a notes folder, unless the vault opted in', () => {
    expect(linkReach('main', PLAIN, [])).toEqual([]);
    expect(linkReach('repo', PLAIN, ['repo'])).toEqual(['main']);
  });

  it('goes from the notes to the project and back, and to a repository only where that was opted in', () => {
    expect(linkReach('notes', BESIDE, [])).toEqual(['main']);
    expect(linkReach('main', BESIDE, [])).toEqual(['notes']);
    expect(linkReach('repo', BESIDE, [])).toEqual([]);
    expect(linkReach('notes', BESIDE, ['notes'])).toEqual(['main', 'repo']);
  });
});
