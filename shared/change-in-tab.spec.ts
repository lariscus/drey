import { describe, expect, it } from 'vitest';
import { changeInTab, holdsChange, type TabChangeOutcome } from './change-in-tab';

const BEFORE = '---\nupdated: 1\n---\n#old one\nkept\n';
const AFTER = '---\nupdated: 1\n---\n#new one\nkept\n';

/** One tab whose save ends as `save` says: it answers the saved and the shown text, or null for a closed tab. */
function change(save: (buffer: string, saved: string) => { saved: string; buffer: string } | null): Promise<TabChangeOutcome> {
  let tab: { saved: string; buffer: string } | null = { saved: '#old one\n', buffer: BEFORE };
  return changeInTab(
    {
      get: () => tab,
      setBuffer: (_path, content) => {
        tab = { saved: tab!.saved, buffer: content };
        return true;
      },
      save: async () => {
        tab = save(tab!.buffer, tab!.saved);
      },
    },
    { path: 'a.md', vaultId: 'v' },
    BEFORE,
    AFTER,
  );
}

describe('holdsChange', () => {
  it('does not ask for the `updated:` date the change wrote: the save sets it anew', () => {
    const after = AFTER.replace('updated: 1', 'updated: 2');
    expect(holdsChange(AFTER.replace('updated: 1', 'updated: 3'), BEFORE, after)).toBe(true);
    expect(holdsChange(BEFORE, BEFORE, after)).toBe(false);
  });
});

describe('changeInTab', () => {
  it('is saved when the file holds the change, whatever else the save or the user changed', async () => {
    await expect(change((buffer) => ({ saved: buffer, buffer }))).resolves.toBe('saved');
    const bumped = AFTER.replace('updated: 1', 'updated: 2');
    await expect(change(() => ({ saved: bumped, buffer: bumped }))).resolves.toBe('saved');
    await expect(change((buffer) => ({ saved: buffer, buffer: `${buffer}typed since\n` }))).resolves.toBe('saved');
    const merged = `${AFTER}from the other side\n`;
    await expect(change(() => ({ saved: merged, buffer: merged }))).resolves.toBe('saved');
  });

  it('is unsaved when the save left the text in the tab (a cancelled conflict, a failed write)', async () => {
    await expect(change((buffer, saved) => ({ saved, buffer }))).resolves.toBe('unsaved');
  });

  it('is undone when the user took the version on disk, or the tab is gone', async () => {
    const theirs = '#old one\ntheirs\n';
    await expect(change(() => ({ saved: theirs, buffer: theirs }))).resolves.toBe('undone');
    await expect(change(() => null)).resolves.toBe('undone');
  });
});
