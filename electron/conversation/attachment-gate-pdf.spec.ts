import { describe, expect, it } from 'vitest';
import { vaultAccessOf } from '../../shared/vault-tools';
import { AttachmentGate } from './attachment-gate';

/** A PDF rides as one line that says what it is; the model reads its pages itself. */

const LINE = '[named only: PDF, 312 KB, 12 pages]';
const REAL: Readonly<Record<string, string | null>> = { 'a.pdf': 'a.pdf', 'closed/b.pdf': 'closed/b.pdf', 'link.md': 'a.pdf', 'out.pdf': null, 'to-closed.pdf': 'closed/b.pdf' };

function gate(reads = true) {
  const described: string[] = [];
  const access = vaultAccessOf([{ active: true, pia: { default: 'open', folders: { 'main/closed': 'none' } }, sources: [{ name: 'V', kind: 'main', vaultId: 'v', path: '/v' }] }], false);
  const value = new AttachmentGate({
    activeVaultId: () => 'v',
    knowsVault: () => true,
    readsPrivate: () => false,
    access: () => access,
    realPath: async (_vault, path) => REAL[path] ?? null,
    readFile: async () => 'raw bytes',
    otherNames: async () => false,
    outside: async () => ({ refusal: null, private: false }),
    ...(reads
      ? {
          pdfLine: async (_vault: string, path: string) => {
            described.push(path);
            return LINE;
          },
        }
      : {}),
  });
  return { value, described };
}

describe('an attached PDF', () => {
  it('rides as its line, and is opened only where it may be read', async () => {
    const { value, described } = gate();
    const { admitted, refused } = await value.admit(Object.keys(REAL).map((path) => ({ kind: 'file', path, text: 'a window wrote this' })));
    expect(admitted).toEqual([{ kind: 'file', path: 'a.pdf', text: LINE, vaultId: 'v' }]);
    expect(refused).toEqual([{ path: 'closed/b.pdf', reason: 'closed' }, { path: 'link.md', reason: 'binary' }, { path: 'out.pdf', reason: 'outside' }, { path: 'to-closed.pdf', reason: 'closed' }]);
    expect(described).toEqual(['a.pdf']);
  });

  it('is a binary file where nothing reads PDFs', async () => {
    expect((await gate(false).value.admit([{ kind: 'file', path: 'a.pdf' }])).refused).toEqual([{ path: 'a.pdf', reason: 'binary' }]);
  });
});
