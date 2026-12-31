import { describe, expect, it } from 'vitest';
import { vaultAccessOf } from '../../shared/vault-tools';
import { AttachmentGate } from './attachment-gate';

/** A PDF, a Word or an Excel file rides as one line that says what it is; the model reads it itself. */

const LINE = '[named only: PDF, 312 KB, 12 pages]';
const REAL: Readonly<Record<string, string | null>> = { 'a.pdf': 'a.pdf', 'closed/b.pdf': 'closed/b.pdf', 'link.md': 'a.pdf', 'out.pdf': null, 'to-closed.pdf': 'closed/b.pdf', 'offer.docx': 'offer.docx', 'closed/pay.xlsx': 'closed/pay.xlsx' };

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
          fileLine: async (_vault: string, path: string, signal?: AbortSignal) => {
            described.push(path);
            return signal?.aborted === true ? Promise.reject(new Error('stopped')) : LINE;
          },
        }
      : {}),
  });
  return { value, described };
}

describe('an attached PDF, Word or Excel file', () => {
  it('rides as its line, and is opened only where it may be read', async () => {
    const { value, described } = gate();
    const { admitted, refused } = await value.admit(Object.keys(REAL).map((path) => ({ kind: 'file', path, text: 'a window wrote this' })));
    expect(admitted).toEqual(['a.pdf', 'offer.docx'].map((path) => ({ kind: 'file', path, text: LINE, vaultId: 'v' })));
    expect(refused).toEqual([{ path: 'closed/b.pdf', reason: 'closed' }, { path: 'link.md', reason: 'binary' }, { path: 'out.pdf', reason: 'outside' }, { path: 'to-closed.pdf', reason: 'closed' }, { path: 'closed/pay.xlsx', reason: 'closed' }]);
    expect(described).toEqual(['a.pdf', 'offer.docx']);
  });

  it('is a binary file where nothing reads PDFs, and for a target, whose tools open none', async () => {
    const { value, described } = gate();
    expect((await value.admit([{ kind: 'file', path: 'a.pdf' }], { target: true })).refused).toEqual([{ path: 'a.pdf', reason: 'binary' }]);
    expect(described).toEqual([]);
    expect((await gate(false).value.admit([{ kind: 'file', path: 'a.pdf' }])).refused).toEqual([{ path: 'a.pdf', reason: 'binary' }]);
  });

  it('is not waited for any longer when the turn is stopped', async () => {
    const signal = AbortSignal.abort();
    expect((await gate().value.admit([{ kind: 'file', path: 'a.pdf' }], { signal })).refused).toHaveLength(1);
  });
});
