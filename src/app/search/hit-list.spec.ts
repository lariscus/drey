/**
 * The Search panel's list helpers (`hit-list.ts`) and its stored prefs
 * (`search-prefs.ts`): pure functions, tested without a DOM.
 */
import { describe, expect, it } from 'vitest';
import type { TagSearchHit } from '../../../shared/plugin-api/renderer';
import { groupHits, markedParts, mergeLoadedHits, shownSnippet, splitPath } from './hit-list';
import { DEFAULT_PREFS, parsePrefs } from './search-prefs';

function hit(path: string, line: number, vaultId?: string): TagSearchHit {
  return { path, line, heading: 'H', snippet: 's', vaultId } as TagSearchHit;
}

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

describe('markedParts', () => {
  it('cuts a text at its marks and keeps their kinds', () => {
    expect(markedParts('The new Logo #logo', [{ from: 8, to: 12 }, { from: 13, to: 18, kind: 'tag' }])).toEqual([
      { text: 'The new ' },
      { text: 'Logo', mark: { from: 8, to: 12 } },
      { text: ' ' },
      { text: '#logo', mark: { from: 13, to: 18, kind: 'tag' } },
    ]);
    expect(markedParts('abc')).toEqual([{ text: 'abc' }]);
  });
});

describe('shownSnippet', () => {
  const shown = (snippet: string, word: string): string => {
    const from = snippet.indexOf(word);
    return shownSnippet({ snippet, marks: from === -1 ? [] : [{ from, to: from + word.length }] })
      .map((part) => part.text)
      .join('');
  };

  it('cuts a long lead at a word, so the match stands in the two lines the panel shows', () => {
    const line = 'Some long words come first and there is more before the word Relaunch in the line';
    expect(shown(line, 'Relaunch')).toBe('…is more before the word Relaunch in the line');
  });

  it('leaves a short lead and a line without a match alone', () => {
    expect(shown('The Relaunch', 'Relaunch')).toBe('The Relaunch');
    expect(shown('Only the heading had the word that was looked for', 'Relaunch')).toBe('Only the heading had the word that was looked for');
  });
});

describe('splitPath', () => {
  it('splits the name from its folder', () => {
    expect(splitPath('projects/website-relaunch.md')).toEqual({ name: 'website-relaunch.md', folder: 'projects' });
    expect(splitPath('a.md')).toEqual({ name: 'a.md', folder: '' });
  });
});
