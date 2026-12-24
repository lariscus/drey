import { describe, expect, it } from 'vitest';
import { folderAccessOf, type FolderWorkspace, type RuledFolder } from './folder-access';

/** The read point's answer over folders: every workspace's lists added up, for an agent and for the owner's device. */
const ONE: FolderWorkspace = {
  id: 'one',
  name: 'One',
  active: true,
  pia: { default: 'open', sources: { app: 'ask' }, folders: { 'main/diary': 'local', 'main/safe': 'none', 'app/free': 'open' } },
  deny: ['*.sql'],
  sources: [
    { name: 'One', kind: 'main', path: 'C:/one', vaultId: 'v1' },
    { name: 'app', kind: 'repository', path: 'C:/app', vaultId: '' },
  ],
};
const TWO: FolderWorkspace = { id: 'two', name: 'Two', active: false, sources: [{ name: 'Two', kind: 'main', path: 'C:/two', vaultId: 'v2' }, { name: 'shared', kind: 'folder', path: 'C:/one', vaultId: 'v1' }] };
const places = (folders: readonly RuledFolder[]): string[] => folders.map(({ root, folder }) => `${root}:${folder}`);

describe('folderAccessOf', () => {
  it('closes nothing without workspaces', () => {
    expect(folderAccessOf([], 'agent')).toEqual({ closed: [], marked: [], neverRead: [], unread: [] });
  });

  it('closes Private and Deny to an agent, to the owner\'s device only Deny', () => {
    expect(places(folderAccessOf([ONE], 'agent').closed)).toEqual(expect.arrayContaining(['C:/one:diary', 'C:/one:safe']));
    expect(places(folderAccessOf([ONE], 'owner').closed)).toEqual(['C:/one:safe']);
  });

  it('counts the lists of a workspace that is not in front like those of the active one', () => {
    const closing = { ...TWO, pia: { default: 'open' as const, sources: { shared: 'none' as const } } };
    expect(folderAccessOf([{ ...ONE, pia: { default: 'open' } }, closing], 'agent').closed).toEqual([expect.objectContaining({ workspace: 'Two', root: 'C:/one', folder: '' })]);
  });

  it('closes the conversation records of every vault to an agent once a folder is Private, and none otherwise', () => {
    const store = { ...ONE, ticketStore: 'C:/store', chats: 'talk' };
    const agent = folderAccessOf([store, TWO], 'agent');
    expect(agent.privateIn).toBe('One');
    expect(places(agent.closed)).toEqual(expect.arrayContaining(['C:/one:talk', 'C:/one:tickets/_meta/chat', 'C:/two:chats', 'C:/store:_meta/chat']));
    const denyOnly = folderAccessOf([{ ...store, pia: { default: 'open', folders: { 'main/safe': 'none' } } }], 'agent');
    expect(denyOnly.privateIn).toBeUndefined();
    expect(places(denyOnly.closed)).toEqual(['C:/one:safe']);
    expect(folderAccessOf([store], 'owner').privateIn).toBeUndefined();
  });

  it('names the workspace whose Private folder closes the records of the others', () => {
    const chats = folderAccessOf([TWO, ONE], 'agent').closed.filter(({ folder }) => folder === 'chats');
    expect(chats.every(({ workspace }) => workspace === 'One')).toBe(true);
  });

  it('closes for a workspace that cannot be read only the records it may have written, and all where its last lists hold a Private folder', () => {
    const lost = { ...TWO, piaUnreadable: true as const, marksLastSent: true as const, ticketStore: 'D:/store', sources: [TWO.sources[0]!] };
    const open = { ...ONE, pia: { default: 'open' as const } };
    const { closed, privateIn } = folderAccessOf([open, lost], 'agent');
    expect(privateIn).toBeUndefined();
    expect(places(closed)).toEqual(expect.arrayContaining(['C:/two:', 'D:/store:tickets/_meta/chat']));
    expect(closed.some(({ root }) => root === 'C:/one')).toBe(false);
    const { marksLastSent: _known, ...sentUnreadable } = lost;
    expect(folderAccessOf([open, sentUnreadable], 'agent')).toMatchObject({ privateIn: 'Two', closed: expect.arrayContaining([expect.objectContaining({ workspace: 'Two', root: 'C:/one', folder: 'chats' })]) });
    const known = folderAccessOf([open, { ...lost, pia: { default: 'open', folders: { 'main/x': 'local' } } }], 'agent');
    expect(known.closed).toEqual(expect.arrayContaining([expect.objectContaining({ workspace: 'Two', root: 'C:/one', folder: 'chats' })]));
  });

  it('names every folder with a mark, whatever it says, and the Never read patterns of each folder', () => {
    const { marked, neverRead } = folderAccessOf([ONE, TWO], 'agent');
    expect(places(marked).sort()).toEqual(['C:/app:', 'C:/app:free', 'C:/one:diary', 'C:/one:safe']);
    expect(neverRead).toEqual([{ workspace: 'One', root: 'C:/one', patterns: ['*.sql'] }, { workspace: 'One', root: 'C:/app', patterns: ['*.sql'] }]);
  });

  it('closes every folder of a workspace whose marks cannot be read, to both readers, and says which list and why', () => {
    const lost = { ...TWO, piaUnreadable: true as const, listsProblem: 'its drive is away', sources: [{ ...TWO.sources[0]!, real: 'D:/two', inner: { link: 'D:/elsewhere' } }] };
    for (const reader of ['agent', 'owner'] as const) {
      const access = folderAccessOf([lost], reader);
      expect(places(access.closed)).toContain('C:/two:');
      expect(access.unread).toEqual([{ id: 'two', name: 'Two', reason: 'its drive is away', marks: true, neverRead: false, folders: ['C:/two', 'D:/two', 'D:/elsewhere'] }]);
    }
  });

  it('takes a Never read list with an entry that is no pattern for one it cannot read', () => {
    expect(folderAccessOf([{ ...ONE, deny: ['!config/**'] }], 'agent').unread).toEqual([expect.objectContaining({ id: 'one', marks: false, neverRead: true })]);
  });
});
