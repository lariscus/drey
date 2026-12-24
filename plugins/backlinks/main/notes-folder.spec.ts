import { describe, expect, it } from 'vitest';
import { linkReach } from '../../../shared/front-vaults';
import type { NoteSweepRequest } from '../../../shared/plugin-api';
import { BacklinkIndex } from './backlink-index';

/** Links between the open project and the notes folder beside it (ADR-0149). */
const FILES: Record<string, Record<string, string>> = {
  main: { 'Budget.md': 'see [[Shopping]]\n' },
  notes: { 'Shopping.md': 'x\n', 'today.md': '[[Budget]] and [[README]]\n' },
  repo: { 'README.md': '[[Shopping]]\n' },
};
const VAULTS = [{ id: 'main', active: true }, { id: 'repo', active: false }, { id: 'notes', active: false, notes: true as const }];

describe('backlinks between a project and the notes folder', () => {
  it('count both ways without any setting, and a repository only where it opted in', async () => {
    const index = new BacklinkIndex(async (request: NoteSweepRequest) => {
      const files = Object.entries(FILES[request.vaultId]!);
      for (const [path, content] of files) {
        await request.take({ path, content, stamp: { mtimeMs: 1, size: 1 } } as never);
      }
      return files.map(([path]) => path);
    });
    await Promise.all(VAULTS.map(({ id }) => index.requestRebuild(id)));
    const order = ['main', 'repo', 'notes'];
    const rows = (vaultId: string, path: string, optedIn: string[] = []): string[] =>
      index.backlinksFor(vaultId, path, { order, reach: (id) => linkReach(id, VAULTS, optedIn) }).map((row) => `${row.vaultId ?? vaultId}/${row.path}`);
    expect(rows('notes', 'Shopping.md')).toEqual(['main/Budget.md']);
    expect(rows('main', 'Budget.md')).toEqual(['notes/today.md']);
    expect(rows('repo', 'README.md')).toEqual([]);
    expect(rows('notes', 'Shopping.md', ['repo'])).toEqual(['main/Budget.md', 'repo/README.md']);
  });
});
