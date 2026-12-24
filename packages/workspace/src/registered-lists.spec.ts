import { describe, expect, it } from 'vitest';
import { decideAccess, vaultAccessOf } from '../../../shared/vault-tools/access';
import { currentLists } from './registered-lists';

/** No run starts on lists that are older than the workspace file they came from. */
const FILE = 'C:/n/.drey/workspace.md';
const REGISTERED = [
  {
    id: 'w',
    name: 'Work',
    active: true,
    definitionFile: FILE,
    pia: { default: 'ask', folders: { 'main/Acme': 'local' } },
    deny: ['*.sql'],
    sources: [{ name: 'Work', kind: 'main', path: 'C:/n', vaultId: 'n', exists: true }],
  },
];
const text = (folder: string, deny = '*.sql'): string => `---\nname: Work\npia:\n  folders:\n    ${folder}: private\ndeny:\n  - "${deny}"\n---\n`;
const reading = (content: string | null) => async (file: string): Promise<string> => (file === FILE && content !== null ? content : Promise.reject(new Error('ENOENT')));

describe('currentLists', () => {
  it('answers the lists Drey sent while the workspace file says the same', async () => {
    await expect(currentLists(REGISTERED, reading(text('main/acme')))).resolves.toHaveLength(1);
  });

  it.each([
    ['a folder rule changed', text('main/Beta'), /open Drey/],
    ['the Never read list changed', text('main/Acme', '*.csv'), /open Drey/],
    ['the file is gone', null, /cannot be read.*drive/],
  ])('closes the workspace, and names why, when %s', async (_what, file, why) => {
    const [closed] = await currentLists(REGISTERED, reading(file));
    expect(closed).toMatchObject({ name: 'Work', piaUnreadable: true, denyUnreadable: true });
    expect(closed!.listsProblem).toMatch(why);
  });

  it('leaves every other workspace open, but for what lies in the closed one', async () => {
    const source = (name: string, path: string, vaultId: string, kind = 'folder'): object => ({ name, kind, path, vaultId, exists: true });
    const other = {
      id: 'o',
      name: 'Other',
      active: true,
      pia: { default: 'open', folders: { 'all/n/loose': 'open' } },
      sources: [source('Other', 'D:/o', 'o', 'main'), source('inner', 'C:/n/part', 'inner'), source('all', 'C:/', 'all'), source('same', 'C:/n', 'n')],
    };
    const lists = await currentLists([{ ...REGISTERED[0], active: false }, other], reading(null));
    const access = vaultAccessOf(lists, true);
    const states = (['o:x.md', 'inner:x.md', 'all:x.md', 'all:n/x.md', 'all:n/loose/x.md', 'n:x.md'] as const).map((at) => decideAccess(access, at.split(':')[0]!, at.split(':')[1]!));
    expect(states).toEqual(['open', 'none', 'open', 'none', 'none', 'none']);
  });

  it('keeps a workspace closed whose lists neither Drey nor this check could read', async () => {
    const [closed] = await currentLists([{ ...REGISTERED[0], piaUnreadable: true }], reading('---\nname: Work\npia:\n  folders:\n    main/Acme: privat\n---\n'));
    expect(closed).toMatchObject({ piaUnreadable: true });
    expect(closed!.listsProblem).toMatch(/cannot read/);
  });

  it('takes a workspace without a file of its own named as Drey sent it', async () => {
    const { definitionFile: _file, ...older } = REGISTERED[0]!;
    await expect(currentLists([older], reading(null))).resolves.toHaveLength(1);
  });
});
