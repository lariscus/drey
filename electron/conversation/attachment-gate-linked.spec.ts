import { describe, expect, it } from 'vitest';
import { LinkedFileRefusal } from '../../packages/workspace/src/deny/linked-file';
import { REFUSAL_KEYS } from '../../shared/conversation';
import { loadCatalog } from '../../shared/i18n';
import { AttachmentGate } from './attachment-gate';

/**
 * D-337: main reads an attached file only when it has one name on disk (`app-services.ts` passes
 * `singleLink` to the vault manager, which rejects with a `LinkedFileRefusal`); such a file is left out as `linked`.
 */
function gate(): AttachmentGate {
  return new AttachmentGate({
    activeVaultId: () => 'v1',
    knowsVault: (vaultId) => vaultId === 'v1',
    readsPrivate: () => false,
    access: () => undefined,
    realPath: (_vaultId, path) => Promise.resolve(path),
    readFile: (_vaultId, path) => (path === 'notes/key.md' ? Promise.reject(new LinkedFileRefusal()) : Promise.resolve('text')),
    otherNames: () => Promise.resolve(false),
    outside: () => Promise.resolve({ refusal: null, private: false }),
  });
}

describe('an attachment with a second name on disk (D-337)', () => {
  it('is left out as linked, and an ordinary note rides', async () => {
    expect(await gate().admitNote({ path: 'notes/key.md', vaultId: 'v1' })).toEqual({ refused: { path: 'notes/key.md', reason: 'linked' } });
    expect(await gate().admitNote({ path: 'notes/a.md', vaultId: 'v1' })).toEqual({ note: { path: 'notes/a.md', vaultId: 'v1', text: 'text' } });
  });

  it('is said in one sentence of the catalog', () => {
    expect((loadCatalog('en') as Record<string, string>)[REFUSAL_KEYS.linked]).toContain('a second name on disk (a hard link)');
  });
});
