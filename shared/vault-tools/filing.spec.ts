import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../plugin-api/vault-types';
import { NO_LINKS } from '../no-links.fixture';
import type { VaultAccess } from './access';
import { filingFolders, filingState } from './filing';
import { ToolScope } from './scope';
import type { ToolVault } from './types';

/** The places a report may be filed in, by the folders the card lists. */
const dir = (relativePath: string, children: VaultFileEntry[] = [], extra: Partial<VaultFileEntry> = {}): VaultFileEntry => ({ name: relativePath.split('/').pop()!, relativePath, type: 'directory', children, ...extra });
const TREE = [
  dir('.drey', [dir('.drey/prompts')]), dir('Garden', [dir('Garden/Beds'), dir('Garden/.old')]), dir('build', [dir('build/out')], { ignored: true }), dir('chats'),
  dir('closed'), dir('journal'), dir('linked'), dir('My prompts'), dir('Snippets'), dir('templates', [dir('templates/prompts')]),
];
/** `journal` is private, `closed` denied. */
const access = (readsPrivate: boolean): VaultAccess => ({
  readsPrivate,
  vaults: { v: { source: 'main', pia: { default: 'open', folders: { 'main/closed': 'none', 'main/journal': readsPrivate ? 'local' : 'none' } } } },
}) as VaultAccess;

function context(readsPrivate = false) {
  const vault = {
    ...NO_LINKS,
    listVaults: () => [{ id: 'v', name: 'Notes', path: '/v', exists: true, active: true } as VaultStatus],
    getActiveVaultId: () => 'v',
    listFiles: async () => TREE,
    entryExists: async () => false,
    // A folder in the vault that is a link to the prompts of the workspace.
    realPath: async (path: string) => path.replace(/^linked/, '.drey/prompts'),
  } as unknown as ToolVault;
  return { vault, scope: new ToolScope(vault, { protectAppFolders: true, access: access(readsPrivate) } as never), patterns: ['Snippets', '/My prompts/'] };
}

describe('the folders a report can be filed in', () => {
  it('are none that is denied, private for this reader, hidden, ignored, the app\'s own, or full of patterns, nor a link to one', async () => {
    expect((await filingFolders(context())).map((one) => one.path)).toEqual(['', 'Garden', 'Garden/Beds']);
    expect((await filingFolders(context(true))).map((one) => one.path)).toEqual(['', 'Garden', 'Garden/Beds', 'journal']);
  });

  it('a place in a configured folder is closed by its name, whatever the case', async () => {
    for (const path of ['snippets/x.md', 'my prompts/a/x.md', 'linked/x.md']) {
      expect(await filingState(context(), { vaultId: 'v', path }), path).toBe('closed');
    }
    expect(await filingState(context(), { vaultId: 'v', path: 'Snippets.md' })).toBe('free');
  });
});
