/**
 * The Search panel's list helpers (`hit-list.ts`) and its stored prefs
 * (`search-prefs.ts`): pure functions, tested without a DOM.
 */
import { describe, expect, it } from 'vitest';
import type { TagSearchHit, TagSearchQuery } from '../../../shared/plugin-api/renderer';
import { groupHits, mergeLoadedHits, searchOpenBuffers, shownParts, snippetParts, splitPath } from './hit-list.js';
import { DEFAULT_PREFS, parsePrefs } from './search-prefs.js';

function hit(path: string, line: number, vaultId?: string): TagSearchHit {
  return { path, line, heading: 'H', snippet: 's', vaultId } as TagSearchHit;
}

const QUERY: TagSearchQuery = {
  tags: [],
  text: 'alpha',
  match: { caseSensitive: false, wholeWord: false, regex: false },
};

describe('searchOpenBuffers', () => {
  it('marks what an unsaved buffer matches, in its vault', () => {
    const hits = searchOpenBuffers([{ path: 'a.md', vaultId: 'v1', buffer: '# Title\n\nalpha here\n' }], QUERY);
    expect(hits.map((h) => [h.path, h.vaultId, h.unsaved, h.text.trim()])).toEqual([['a.md', 'v1', true, 'alpha here']]);
  });

  it('answers nothing for a buffer that no longer matches', () => {
    expect(searchOpenBuffers([{ path: 'a.md', vaultId: 'v1', buffer: '# Title\n\nbeta\n' }], QUERY)).toEqual([]);
  });

  it('sorts by path, then vault, then line', () => {
    const hits = searchOpenBuffers(
      [
        { path: 'b.md', vaultId: 'v1', buffer: 'alpha' },
        { path: 'a.md', vaultId: 'v2', buffer: 'alpha\n# Two\nalpha' },
        { path: 'a.md', vaultId: 'v1', buffer: 'alpha' },
      ],
      QUERY,
    );
    expect(hits.map((h) => `${h.path} ${h.vaultId} ${h.line}`)).toEqual(['a.md v1 1', 'a.md v2 1', 'a.md v2 2', 'b.md v1 1']);
  });
});

describe('mergeLoadedHits (D-163)', () => {
  it('returns the disk hits unchanged without buffer hits', () => {
    const disk = [hit('a.md', 1, 'v1'), hit('b.md', 1, 'v1')];
    expect(mergeLoadedHits(disk, [], false)).toEqual(disk);
  });

  it('folds a buffer hit in at its place in the order', () => {
    const disk = [hit('a.md', 1, 'v1'), hit('c.md', 1, 'v1')];
    const merged = mergeLoadedHits(disk, [hit('b.md', 4, 'v1')], true);
    expect(merged.map((h) => h.path)).toEqual(['a.md', 'b.md', 'c.md']);
  });

  it('holds back a buffer hit past the last loaded page until the result is complete', () => {
    const disk = [hit('a.md', 1, 'v1'), hit('c.md', 1, 'v1')];
    const buffer = [hit('b.md', 1, 'v1'), hit('d.md', 1, 'v1')];
    expect(mergeLoadedHits(disk, buffer, false).map((h) => h.path)).toEqual(['a.md', 'b.md', 'c.md']);
    expect(mergeLoadedHits(disk, buffer, true).map((h) => h.path)).toEqual(['a.md', 'b.md', 'c.md', 'd.md']);
  });
});

describe('groupHits', () => {
  it('groups per file and sorts the files by path', () => {
    const groups = groupHits([hit('b.md', 1, 'v1'), hit('a.md', 4, 'v1'), hit('b.md', 8, 'v1')]);
    expect(groups.map((g) => [g.path, g.hits.map((h) => h.line)])).toEqual([
      ['a.md', [4]],
      ['b.md', [1, 8]],
    ]);
  });

  it('keeps the same path of two vaults apart', () => {
    const groups = groupHits([hit('a.md', 1, 'v2'), hit('a.md', 1, 'v1')]);
    expect(groups.map((g) => g.vaultId)).toEqual(['v1', 'v2']);
  });

  it('gives a hit without a vault a null vault id', () => {
    expect(groupHits([hit('a.md', 1)])[0].vaultId).toBeNull();
  });
});

describe('parsePrefs', () => {
  it('falls back to the defaults for nothing stored or broken JSON', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{')).toEqual(DEFAULT_PREFS);
  });

  it('reads stored choices', () => {
    expect(parsePrefs('{"scope":"all","regex":true}')).toEqual({
      ...DEFAULT_PREFS,
      scope: 'all',
      regex: true,
    });
  });

  it('ignores an unknown scope and non-boolean flags', () => {
    expect(parsePrefs('{"scope":"galaxy","matchCase":"yes"}')).toEqual(DEFAULT_PREFS);
  });
});

describe('snippetParts', () => {
  const text = (q: Partial<TagSearchQuery['match']> & { text: string }): TagSearchQuery => ({
    tags: [],
    text: q.text,
    match: { caseSensitive: false, wholeWord: false, regex: false, ...q },
  });

  it('marks every occurrence of each term, case-insensitive by default', () => {
    expect(snippetParts('The new Logo and the logo', text({ text: 'logo' }))).toEqual([
      { text: 'The new ', mark: false },
      { text: 'Logo', mark: true },
      { text: ' and the ', mark: false },
      { text: 'logo', mark: true },
    ]);
  });

  it('respects match case and regex, and survives an invalid pattern', () => {
    expect(snippetParts('Logo logo', text({ text: 'logo', caseSensitive: true })).filter((p) => p.mark)).toHaveLength(1);
    expect(snippetParts('a1 b22', text({ text: '[0-9]+', regex: true })).filter((p) => p.mark).map((p) => p.text)).toEqual(['1', '22']);
    expect(snippetParts('x(', text({ text: 'logo(', regex: true }))).toEqual([{ text: 'x(', mark: false }]);
    // A pattern only Unicode mode refuses finds its hits all the same, so they are marked too.
    expect(snippetParts('a foo-bar', text({ text: 'foo\\-bar', regex: true })).filter((p) => p.mark).map((p) => p.text)).toEqual(['foo-bar']);
  });

  it('returns the snippet as one plain run without text', () => {
    expect(snippetParts('abc', { tags: ['x'], text: '' })).toEqual([{ text: 'abc', mark: false }]);
  });
});

describe('shownParts', () => {
  const shown = (snippet: string, tags: string[], text: string): string =>
    shownParts(snippetParts(snippet, { tags, text })).map((part) => part.text).join('');

  it('cuts a long lead, so the searched word or tag stands in the part the panel shows', () => {
    const line = 'Some long words come first and there is more before the word Relaunch in the line #client';
    expect(shown(line, [], 'relaunch')).toBe('…the word Relaunch in the line #client');
    expect(shown(line, ['client'], '')).toBe('…in the line #client');
  });

  it('leaves a short lead and a line without a match alone', () => {
    expect(shown('The Relaunch', [], 'relaunch')).toBe('The Relaunch');
    expect(shown('Only the heading had the word that was looked for', [], 'relaunch')).toBe('Only the heading had the word that was looked for');
  });
});

describe('splitPath', () => {
  it('splits the name from its folder', () => {
    expect(splitPath('projects/website-relaunch.md')).toEqual({ name: 'website-relaunch.md', folder: 'projects' });
    expect(splitPath('a.md')).toEqual({ name: 'a.md', folder: '' });
  });
});
