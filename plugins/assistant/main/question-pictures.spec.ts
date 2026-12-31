import { describe, expect, it } from 'vitest';
import { lookedLine } from '../../../shared/pictures';
import { questionPictures } from './question-pictures';
import type { ReadVerdict } from './replay-access';

const HASH = 'a'.repeat(32);

/** Two vaults; `verdicts` says of `<vault>:<path>` what the read point does, all else is closed. */
function finder(verdicts: Record<string, Partial<ReadVerdict>>, vaults = [{ id: 'v1', name: 'Home' }, { id: 'v2', name: 'Flat' }]) {
  const bound: true[] = [];
  const find = questionPictures({
    judge: async (path, { vaultId }) => ({ closed: 'Error: there is no such file', private: false, ...verdicts[`${vaultId}:${path}`] }),
    mayReadPrivate: true,
    vaults,
    onPrivate: async () => void bound.push(true),
  });
  return { find, bound };
}
const open = { closed: null };

describe('the picture beside an answer', () => {
  it('is a file of a vault the chat reaches, where the read point opens it', async () => {
    const { find, bound } = finder({ 'v2:drafts/a.png': open });
    expect(await find('drafts/a.png')).toEqual({ vaultId: 'v2', path: 'drafts/a.png' });
    expect(await find('Flat:drafts/a.png')).toEqual({ vaultId: 'v2', path: 'drafts/a.png' });
    expect(await find('Home:drafts/a.png')).toBe('there is no such file');
    expect(await find('drafts/a.md')).toContain('neither the path of a png');
    expect(await finder({ 'v2:drafts/a.png': open }, []).find('v2:drafts/a.png')).toBe('this chat reaches no such vault');
    expect(bound).toEqual([]);
  });

  it('of a Private folder binds the chat, and a closed one is not shown', async () => {
    const { find, bound } = finder({ 'v1:p/a.png': { ...open, private: true }, 'v1:p/b.png': { closed: 'Error: closed.', private: true } });
    expect(await find('p/a.png')).toEqual({ vaultId: 'v1', path: 'p/a.png' });
    expect(bound).toHaveLength(1);
    expect(await find('v1:p/b.png')).toBe('closed.');
    expect(bound).toHaveLength(1);
  });

  it('is the very one she looked at: judged by its file, or in no vault', async () => {
    const { find } = finder({ 'v1:a.pdf': open });
    const pages = { from: 2, to: 3, count: 9 };
    expect(await find(lookedLine({ vaultId: 'v1', path: 'a.pdf', hashes: [HASH, HASH], pages }))).toEqual({ vaultId: 'v1', path: 'a.pdf', hash: HASH, page: 2 });
    expect(await find(lookedLine({ vaultId: 'v1', path: 'closed.png', hashes: [HASH] }))).toBe('there is no such file');
    expect(await find(lookedLine({ vaultId: 'ability', path: 'Viewport', hashes: [HASH] }))).toEqual({ vaultId: 'ability', path: 'Viewport', hash: HASH });
  });
});
