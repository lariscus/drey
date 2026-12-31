import { describe, expect, it } from 'vitest';
import type { NewSheet, NewWord, OfficeMaker } from '../office-files';
import { vaultAccessOf } from './access';
import { harness, textOf } from './comments.fixture';
import type { VaultCallOptions, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

const access = vaultAccessOf([{ active: true, pia: { default: 'open', folders: { 'main/closed': 'none' } }, sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes', path: '/v/notes' }] }], false);
const ASKED: VaultCallOptions = { origin: 'assistant', write: 'auto', denyList: true, access };
const SHEETS = [{ name: 'Costs', rows: [['Item', 'Price'], ['Rent', 1200]] }];

function setUp({ approve = true, taken = [] as readonly string[] } = {}) {
  const { files, vault } = harness({ withSidecar: false });
  Object.assign(files, { 'p/offer.md': '# Offer\n![](boat.png) ![](../closed/plan.png)', 'p/boat.png': 'png', 'closed/plan.png': 'png', 'closed/pay.md': '# Pay' });
  const made: { words: NewWord[]; sheets: (readonly NewSheet[])[]; pictures: (Uint8Array | null)[]; created: string[]; asked: { path: string; after: string }[] } = { words: [], sheets: [], pictures: [], created: [], asked: [] };
  Object.assign(vault, {
    entryExists: async (path: string) => files[path] !== undefined,
    readBytes: async (path: string) => Buffer.from(files[path]!),
    createBytes: async (path: string, _vault: string, bytes: Uint8Array) => {
      if (files[path] !== undefined || taken.includes(path)) {
        return false;
      }
      files[path] = Buffer.from(bytes).toString();
      made.created.push(path);
      return true;
    },
  });
  const maker: OfficeMaker = {
    word: async (document) => {
      made.words.push(document);
      made.pictures.push(await document.picture('boat.png'), await document.picture('../closed/plan.png'));
      return { bytes: Buffer.from('word'), left: ['a map stands as text'] };
    },
    excel: (sheets) => (made.sheets.push(sheets), { bytes: Buffer.from('excel'), left: [] }),
  };
  const tools = new VaultTools({
    vault,
    office: { reader: {}, maker },
    getSearchProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async (change: { path: string; after: string }) => (made.asked.push(change), approve),
    announce: () => undefined,
  } as unknown as VaultToolDeps);
  const call = async (name: string, args: object, options = ASKED): Promise<string> => textOf(await tools.call(name, args as Record<string, unknown>, options));
  return { files, made, call };
}

describe('a new Word or Excel file', () => {
  it('is made from the note as it is, beside it, with only the pictures she may read', async () => {
    const { files, made, call } = setUp();
    expect(await call('vault_word_create', { path: 'p/offer', from: 'p/offer.md' })).toBe('Created p/offer.docx. Tell the user what is not in it as he may expect: a map stands as text.');
    expect(files['p/offer.docx']).toBe('word');
    expect(made.words[0]).toMatchObject({ markdown: files['p/offer.md'], title: 'offer' });
    expect(made.pictures).toEqual([expect.anything(), null]);
  });

  it('never takes the place of a file: a name that is there gets a number', async () => {
    const { files, call } = setUp();
    files['p/costs.xlsx'] = 'his';
    expect(await call('vault_excel_create', { path: 'p/costs.xlsx', sheets: SHEETS })).toBe('Created p/costs-2.xlsx.');
    expect(files['p/costs.xlsx']).toBe('his');
    // One that came between the look and the write.
    const late = setUp({ taken: ['p/costs.xlsx'] });
    expect(await late.call('vault_excel_create', { path: 'p/costs.xlsx', sheets: SHEETS })).toMatch(/^Error: .*nothing was written/);
    expect(late.made.created).toEqual([]);
  });

  it('is not made in or from a closed folder, nor where he declines', async () => {
    const { made, call } = setUp();
    expect(await call('vault_word_create', { path: 'closed/a.docx', markdown: 'x' })).toMatch(/^Error:/);
    expect(await call('vault_word_create', { path: 'a.docx', from: 'closed/pay.md' })).toMatch(/^Error:/);
    expect(made.words).toEqual([]);
    const no = setUp({ approve: false });
    expect(await no.call('vault_excel_create', { path: 'a.xlsx', sheets: SHEETS }, { ...ASKED, write: 'confirm' })).toContain('declined');
    expect(no.made.asked[0]).toMatchObject({ path: 'a.xlsx', after: expect.stringContaining('Rent | 1200') });
    expect(no.made.created).toEqual([]);
  });

  it('is the way offered where a text tool would write into one', async () => {
    const { files, call } = setUp();
    files['p/a.docx'] = 'his';
    for (const [name, args] of [['vault_write', { content: 'x' }], ['vault_edit', { edits: [{ find: 'h', replace: 'x' }] }], ['vault_propose', { content: 'x', why: 'y' }]] as const) {
      expect(await call(name, { path: 'p/a.docx', ...args })).toContain('offer a new file, made with vault_word_create');
    }
    expect(files['p/a.docx']).toBe('his');
  });
});
