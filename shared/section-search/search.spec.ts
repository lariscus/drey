import {
  buildTextMatcher,
  chatsDirsOf,
  filterChatHits,
  formatSearchResultsDoc,
  isChatNotePath,
  patchContent,
  replaceInNote,
  replaceInRanges,
  runTagSearch,
} from './search';
import { sectionRecordsFor } from './section-records';
import type { SearchableSection, TagSearchHit } from './search';

/**
 * The matcher flags (milestone 33): match-case, whole word, regex — plus
 * the range-limited replace used by the cross-file replace backend.
 */

const SECTIONS: SearchableSection[] = [
  { path: 'a.md', heading: 'Alpha', line: 1, tags: ['x'], text: 'Foo foo FOO barfoobar foobaz' },
  { path: 'b.md', heading: 'Beta', line: 5, tags: [], text: 'plain body only' },
];

describe('filterChatHits — the panel\'s "Include chats" toggle', () => {
  const HITS = [
    { path: 'chats/2026/10/frage.md' },
    { path: 'daily/2026/10/2026-10-10.md' },
    { path: 'notes/chats/not-a-chat.md' },
    { path: 'chatsworth.md' },
  ];

  it('drops chat notes unless they were asked for', () => {
    expect(filterChatHits(HITS, false).map((h) => h.path)).toEqual([
      'daily/2026/10/2026-10-10.md',
      'notes/chats/not-a-chat.md',
      'chatsworth.md',
    ]);
    expect(filterChatHits(HITS, true)).toEqual(HITS);
  });

  it('only the vault-root chats/ folder counts', () => {
    expect(isChatNotePath('chats/a.md', 'chats')).toBe(true);
    expect(isChatNotePath('chats', 'chats')).toBe(true);
    expect(isChatNotePath('archive/chats/a.md', 'chats')).toBe(false);
  });

  it("reads each hit against its own vault's chats folder (req-599)", () => {
    const hits = [
      { path: '6 - Ressources/AI Chats/2026/11/q.md', vaultId: 'work' },
      { path: 'chats/2026/11/old.md', vaultId: 'work' },
      { path: 'chats/2026/11/q.md', vaultId: 'home' },
    ];
    const dirs = chatsDirsOf([{ id: 'work', chatsDir: '6 - Ressources/AI Chats' }, { id: 'home' }]);
    expect(filterChatHits(hits, false, dirs).map((h) => h.path)).toEqual(['chats/2026/11/old.md']);
  });
});

describe('buildTextMatcher', () => {
  it('defaults to case-insensitive substring terms (historical behavior)', () => {
    const m = buildTextMatcher({ tags: [], text: 'foo' });
    expect(m.ok && m.matches(SECTIONS[0].text.toLowerCase())).toBe(true);
    const hits = runTagSearch(SECTIONS, { tags: [], text: 'FOO' });
    expect(hits.map((h) => h.path)).toEqual(['a.md']);
  });

  it('caseSensitive: true keeps the case', () => {
    const hits = runTagSearch(SECTIONS, { tags: [], text: 'Foo', match: { caseSensitive: true } });
    expect(hits).toHaveLength(1); // 'Foo foo FOO' all still contain 'Foo'
    const exact = runTagSearch(SECTIONS, { tags: [], text: 'FOOX', match: { caseSensitive: true } });
    expect(exact).toHaveLength(0);
  });

  it('wholeWord respects Unicode letter boundaries', () => {
    const hits = runTagSearch(SECTIONS, { tags: [], text: 'foo', match: { wholeWord: true } });
    expect(hits).toHaveLength(1); // a.md: standalone 'foo' occurrences exist
    const inside = runTagSearch(SECTIONS, { tags: [], text: 'barfoo', match: { wholeWord: true } });
    expect(inside).toHaveLength(0); // only as a substring inside barfoobar
  });

  it('regex mode treats the text as ONE pattern and reports compile errors', () => {
    const hits = runTagSearch(SECTIONS, { tags: [], text: 'f(o+) ', match: { regex: true } });
    expect(hits).toHaveLength(1);
    const bad = buildTextMatcher({ tags: [], text: 'f(o', match: { regex: true } });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.toLowerCase()).toContain('regular expression');
    }
    // A non-compiling query matches nothing instead of throwing.
    expect(runTagSearch(SECTIONS, { tags: [], text: 'f(o', match: { regex: true } })).toEqual([]);
  });

  it('empty text matches everything (the tag half decides)', () => {
    const m = buildTextMatcher({ tags: [], text: '   ' });
    expect(m.ok && m.matches('')).toBe(true);
  });
});

describe('runTagSearch with flags', () => {
  it('combines tags AND flagged text', () => {
    const hits = runTagSearch(SECTIONS, {
      tags: ['x'],
      text: 'FOO',
      match: { caseSensitive: true },
    });
    expect(hits).toHaveLength(1);
    expect(hits[0].heading).toBe('Alpha');
  });
});

describe('replaceInRanges', () => {
  const lines = ['keep', 'foo says foo', 'bar', 'Foo stays'];

  it('replaces only inside the given ranges (1-based, inclusive)', () => {
    const r = replaceInRanges(lines, { tags: [], text: 'foo' }, 'X', [
      { start: 2, end: 3 },
    ]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      // Lines 2–3 are in range: 'foo says foo' is replaced, 'bar' has no
      // match, line 4 ('Foo stays') is out of range and untouched.
      expect(r.lines).toEqual(['keep', 'X says X', 'bar', 'Foo stays']);
      expect(r.occurrences).toBe(2);
    }
  });

  it('replaces every occurrence on a range line', () => {
    const r = replaceInRanges(lines, { tags: [], text: 'foo' }, 'X', [{ start: 2, end: 2 }]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.lines[1]).toBe('X says X');
      expect(r.occurrences).toBe(2);
    }
  });

  it('wholeWord leaves substrings alone (flag required)', () => {
    const r = replaceInRanges(['barfoobar foo'], { tags: [], text: 'foo', match: { wholeWord: true } }, 'X', [
      { start: 1, end: 1 },
    ]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.lines).toEqual(['barfoobar X']);
      expect(r.occurrences).toBe(1);
    }
    // Without the flag the historical substring default applies.
    const plain = replaceInRanges(['barfoobar foo'], { tags: [], text: 'foo' }, 'X', [
      { start: 1, end: 1 },
    ]);
    expect(plain.ok).toBe(true);
    if (plain.ok) {
      expect(plain.lines).toEqual(['barXbar X']);
    }
  });

  it('regex mode replaces literally (no $1 refs)', () => {
    const r = replaceInRanges(['aa bb aa'], { tags: [], text: '(a+)', match: { regex: true } }, '<X>', [
      { start: 1, end: 1 },
    ]);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.lines).toEqual(['<X> bb <X>']);
      expect(r.occurrences).toBe(2);
    }
  });

  it('surfaces a regex compile error', () => {
    const r = replaceInRanges(lines, { tags: [], text: 'f(o', match: { regex: true } }, 'X', [
      { start: 1, end: 1 },
    ]);
    expect(r.ok).toBe(false);
  });

  it('empty ranges are a no-op with zero occurrences', () => {
    const r = replaceInRanges(lines, { tags: [], text: 'foo' }, 'X', []);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.lines).toEqual(lines);
      expect(r.occurrences).toBe(0);
    }
  });
});

describe('the part before the first heading', () => {
  it('is found by the file name, not by its extension', () => {
    const sections = sectionRecordsFor('notes/garden.md', 'alpha\n');
    const find = (text: string, caseSensitive = false) => runTagSearch(sections, { tags: [], text, match: { caseSensitive } });
    expect(find('md')).toEqual([]);
    expect(find('md', true)).toEqual([]);
    expect(find('garden').map((hit) => hit.heading)).toEqual(['garden.md']);
  });
});

describe('an export over several vaults', () => {
  const hit = (path: string, vaultId: string) => ({ path, line: 1, text: 'x', vaultId });
  const name = (id: string): string => (id === 'v1' ? 'Work' : 'Home');

  it('names the vault of each hit, and only then', () => {
    const query = { tags: [], text: 'x' };
    const both = formatSearchResultsDoc(query, [hit('a.md', 'v1'), hit('a.md', 'v2')], name);
    expect(both).toContain('## a.md:1 (Work)');
    expect(both).toContain('## a.md:1 (Home)');
    expect(formatSearchResultsDoc(query, [hit('a.md', 'v1')], name)).toContain('## a.md:1\n');
  });
});

describe('positions of a case-insensitive match hold for the original line', () => {
  const replace = (line: string, text: string, wholeWord = false) =>
    replaceInRanges([line], { tags: [], text, match: { wholeWord } }, 'X', [{ start: 1, end: 1 }]);

  it('after a character whose lower case is longer (İ)', () => {
    expect(replace('İİ foo bar', 'foo')).toMatchObject({ lines: ['İİ X bar'], occurrences: 1 });
    expect(replace('in İstanbul today', 'İSTANBUL')).toMatchObject({ lines: ['in X today'], occurrences: 1 });
  });

  it('leaves such a character alone where only a part of its lower case matches', () => {
    expect(replace('İx', 'i')).toMatchObject({ lines: ['İx'], occurrences: 0 });
    expect(replace('İstanbul', 'stanbul', true)).toMatchObject({ lines: ['İstanbul'], occurrences: 0 });
  });

  it('finds the snippet window for the original text, whatever the case of the term', () => {
    const text = `${'İ'.repeat(400)} ${'a '.repeat(200)}Needle ${'b '.repeat(200)}`;
    const [hit] = runTagSearch([{ path: 'a.md', heading: 'H', line: 1, tags: [], text }], { tags: [], text: 'Needle' });
    expect(hit!.snippet).toContain('Needle');
  });
});

describe('patchContent replaces in the sections the search shows', () => {
  const query = { tags: [], text: 'projekt alpha' };

  it('also where a word is only in the file name', () => {
    const content = 'alpha is here\n';
    expect(runTagSearch(sectionRecordsFor('a/Projekt.md', content), query)).toHaveLength(1);
    expect(patchContent('a/Projekt.md', content, query, 'X')).toMatchObject({ after: 'X is here\n', occurrences: 1 });
  });

  it('counts a shown section in which nothing can be replaced', () => {
    expect(replaceInNote('Projekt.md', 'text\n# H\nx', { tags: [], text: 'projekt' }, 'X')).toEqual({ patch: null, unreplaced: 1 });
    expect(replaceInNote('a.md', '## Foo\nbar', { tags: [], text: '^Foo', match: { regex: true } }, 'X')).toEqual({ patch: null, unreplaced: 1 });
    expect(replaceInNote('a.md', 'nothing', query, 'X')).toEqual({ patch: null, unreplaced: 0 });
  });
});
