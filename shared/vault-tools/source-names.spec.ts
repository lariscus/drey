import { describe, expect, it } from 'vitest';
import { vaultAccessOf, type AccessWorkspace } from './access';
import { PRIVATE_SOURCE, sourcesForFile } from './source-names';

const VAULTS = [{ id: 'n', name: 'Notes' }];
const SOURCES = ['example.org', 'Notes/mails', 'Notes/diary/2026', 'Notes/chats/Doctor.md', 'elsewhere/x'];
const access = (pia: AccessWorkspace['pia']) => vaultAccessOf([{ active: true, sources: [{ name: 'Notes', kind: 'main', vaultId: 'n' }], ...(pia === undefined ? {} : { pia }) }], true);

describe('the names of sources in a file', () => {
  it('leave out a Private folder, a conversation, and a place that cannot be told', () => {
    const right = access({ default: 'open', folders: { 'main/diary': 'local' } });
    expect(sourcesForFile(SOURCES, right, VAULTS)).toEqual(['example.org', 'Notes/mails', PRIVATE_SOURCE]);
  });

  it('are all there while nothing is Private', () => {
    expect(sourcesForFile(SOURCES, access(undefined), VAULTS)).toEqual(SOURCES);
  });
});
