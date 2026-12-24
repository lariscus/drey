/**
 * ADR-0116: a rename reads a link as the editor does, what git ignores comes after everything else. Each side runs
 * these cases over its own vault: Drey over its `VaultManager`, the service over its vault on disk.
 */
import { beforeEach, expect, it } from 'vitest';
import { LinkRewriter, type RenameVault } from '../shared/link-rewrite/rewriter';

/** The vault the cases run in: id `va`, a git repository that ignores `dist/`. */
export interface IgnoredRenameVault {
  make(): RenameVault;
  put(rel: string, content?: string): void;
  read(rel: string): string;
}

export function ignoredRenameCases(vault: () => IgnoredRenameVault): void {
  const rename = async (fromRel: string, toRel: string): Promise<string[]> =>
    (await new LinkRewriter(vault().make()).apply({ fromRel, toRel, fromVaultId: 'va', toVaultId: 'va', buffers: [] })).written;
  const home = (): string => vault().read('Home.md');

  beforeEach(() => {
    vault().put('docs/handbook/Guide.md');
    vault().put('dist/Guide.md');
    vault().put('Home.md', '[[Guide]]');
  });

  it('rewrites the links to the note, though an ignored one has the shorter path', async () => {
    expect(await rename('docs/handbook/Guide.md', 'docs/handbook/Manual.md')).toEqual(['Home.md']);
    expect(home()).toBe('[[Manual]]');
  });

  it('leaves the links alone when the ignored note is renamed', async () => {
    expect(await rename('dist/Guide.md', 'dist/Other.md')).toEqual([]);
    expect(home()).toBe('[[Guide]]');
  });

  it('judges a moved note by its new place', async () => {
    // Out of the ignored folder it is the nearer note of that name, so the link has to name the other one by its path.
    expect(await rename('dist/Guide.md', 'Guide.md')).toEqual(['Home.md']);
    expect(home()).toBe('[[docs/handbook/Guide]]');
  });

  it('names the path when a note moves behind another of its name into an ignored folder', async () => {
    vault().put('docs/handbook/old/Guide.md');
    expect(await rename('docs/handbook/Guide.md', 'dist/x/Guide.md')).toEqual(['Home.md']);
    expect(home()).toBe('[[dist/x/Guide]]');
  });

  it('takes the ignore file of a moved folder along', async () => {
    vault().put('work/.gitignore', 'Plan.md\n');
    vault().put('work/Plan.md');
    vault().put('deep/er/still/Plan.md');
    vault().put('Home.md', '[[Plan]]');
    expect(await rename('work', 'job')).toEqual([]);
    expect(home()).toBe('[[Plan]]');
  });
}
