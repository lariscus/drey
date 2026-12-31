import { isChatNotePath } from '../structural-folders';
import {
  chatsDirsOf,
  filterChatHits,
  formatSearchResultsDoc,
  patchContent,
  patternError,
  replaceInNote,
  runTagSearch,
  sectionRecordsFor,
  type SearchableSection,
  type TagSearchQuery,
} from './index';

const SECTIONS: SearchableSection[] = [
  { path: 'a.md', heading: 'Alpha', line: 1, tags: ['x'], text: 'Foo foo FOO barfoobar foobaz' },
  { path: 'b.md', heading: 'Beta', line: 5, tags: [], text: 'plain body only' },
];
const words = (text: string, match: TagSearchQuery['match'] = {}): TagSearchQuery => ({ tags: [], text, match });
const found = (text: string, match?: TagSearchQuery['match']): string[] => runTagSearch(SECTIONS, words(text, match)).map((hit) => hit.path);

/** What a search marks in a line, and the line after Replace with `X`. */
function markedAndReplaced(line: string, text: string, match?: TagSearchQuery['match']): { marked: string[]; replaced: string } {
  const note = `# H\n\n${line}\n`;
  const query = words(text, match);
  const marked = runTagSearch(sectionRecordsFor('a.md', note), query).flatMap((hit) => (hit.marks ?? []).map(({ from, to }) => hit.snippet.slice(from, to)));
  return { marked, replaced: (patchContent('a.md', note, query, 'X')?.after ?? note).split('\n')[2]! };
}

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

describe('how the text of a query matches', () => {
  it('takes each word as a part of the text, in any case', () => {
    expect(found('FOO')).toEqual(['a.md']);
    expect(found('Foo', { caseSensitive: true })).toEqual(['a.md']);
    expect(found('FOOX', { caseSensitive: true })).toEqual([]);
    expect(runTagSearch(SECTIONS, { ...words('FOO', { caseSensitive: true }), tags: ['x'] }).map((hit) => hit.heading)).toEqual(['Alpha']);
  });

  it('takes whole words only where asked', () => {
    expect(found('foo', { wholeWord: true })).toEqual(['a.md']);
    expect(found('barfoo', { wholeWord: true })).toEqual([]);
  });

  it('takes a regular expression as one pattern, and says what is wrong with it', () => {
    expect(found('f(o+) ', { regex: true })).toEqual(['a.md']);
    expect(patternError(words('f(o', { regex: true }))?.toLowerCase()).toContain('regular expression');
    expect(found('f(o', { regex: true })).toEqual([]);
  });
});

describe('other forms of a word', () => {
  const forms = (text: string): TagSearchQuery => words(text, { forms: true });
  const search = (note: string, query: TagSearchQuery) => runTagSearch(sectionRecordsFor('a.md', `# H\n${note}\n`), query);
  const marked = (line: string, query: TagSearchQuery): string[] =>
    search(line, query).flatMap((hit) => (hit.marks ?? []).filter(({ kind }) => kind === 'form').map(({ from, to }) => hit.snippet.slice(from, to)));

  it.each<[string, string, string[]]>([
    ['Rechnungen', 'Rechnung, Rechen, Rechnungswesen', ['Rechnung']],
    ['Häuser', 'Haus, Hauses, Hausen', ['Haus', 'Hauses']],
    ['Hauses', 'Häuser Hauser', ['Häuser']],
    ['Tagen', 'Tag tag Tages', ['Tag', 'Tages']],
    ['Seiten', 'Seite, seit', ['Seite']],
    ['Kunden', 'Kunde Kundin', ['Kunde']],
    ['Kundinnen', 'Kundin Kunde', ['Kundin']],
    ['Wanderung', 'Wand wandern', []],
    ['wichtiger', 'wichtig wichtige', ['wichtig', 'wichtige']],
    ['bestellte', 'bestellt bestellen', ['bestellt', 'bestellen']],
    ['Mächte', 'machen', []],
    ['Lager', 'Lage', []],
    ['invoices', 'invoice', ['invoice']],
    ['companies', 'company', ['company']],
    ['changing', 'change changed', ['change', 'changed']],
    ['universities', 'universe university', ['university']],
    ['dies', 'die', []],
    ['string', 'str', []],
  ])('%s in "%s"', (typed, line, found) => {
    expect(marked(line, forms(typed))).toEqual(found);
  });

  it('are left out where the words are taken as written', () => {
    for (const match of [{ forms: false }, { caseSensitive: true }, { wholeWord: true }, { regex: true }]) {
      expect(search('Rechnung', words('Rechnungen', { forms: true, ...match }))).toEqual([]);
    }
    expect(search('"neue Rechnung heute"', forms('"neue Rechnungen heute"'))).toEqual([]);
  });

  it('are never replaced, not even beside a word that is', () => {
    const note = '# A\nRechnung\n# B\nRechnungen, Rechnung\n';
    expect(replaceInNote('a.md', note, forms('Rechnungen'), 'X')).toEqual({
      patch: { before: note, after: '# A\nRechnung\n# B\nX, Rechnung\n', occurrences: 1, sections: 1 },
      unreplaced: 0,
    });
  });

  it('come after every note that holds the word as typed, and after it in its note', () => {
    const notes = { 'a.md': '# 1\nRechnung\n', 'b.md': '# 1\nRechnung\n# 2\nRechnung\n\nRechnungen\n' };
    const hits = runTagSearch(Object.entries(notes).flatMap(([path, text]) => sectionRecordsFor(path, text)), forms('Rechnungen'));
    expect(hits.map(({ path, matchLine, form }) => [path, matchLine, form])).toEqual([['b.md', 6, undefined], ['b.md', 2, true], ['a.md', 2, true]]);
  });
});

describe('what is marked is exactly what is replaced', () => {
  const E = 'e\u0301'; // é in two characters
  it.each<[string, string, string, string[], string, TagSearchQuery['match']?]>([
    ['an accent in one character', 'im Café Linden', 'cafe', ['Café'], 'im X Linden'],
    ['an accent in two', `im Caf${E} Linden`, 'cafe', [`Caf${E}`], 'im X Linden'],
    ['an accent in the query', `cafe, café, caf${E}`, 'CAFÉ', ['cafe', 'café', `caf${E}`], 'X, X, X'],
    ['the last letter of a part', `Caf${E}s`, 'fe', [`f${E}`], 'CaXs'],
    ['accents stay ignored when the case counts', 'Café café', 'Cafe', ['Café'], 'X café', { caseSensitive: true }],
    ['two accents on one letter', 'Việt Vie\u0323\u0302t', 'viet', ['Việt', 'Vie\u0323\u0302t'], 'X X'],
    ['a whole word with an accent', 'Café Cafés', 'cafe', ['Café'], 'X Cafés', { wholeWord: true }],
    ['umlauts without their dots', 'Bär', 'bar', ['Bär'], 'X'],
    ['a ligature is one letter', 'eﬃcient official', 'fi', ['fi'], 'eﬃcient ofXcial'],
    ['the Turkish İ is an i, ı is none', 'İstanbul ıstanbul istanbul', 'istanbul', ['İstanbul', 'istanbul'], 'X ıstanbul X'],
    ['places after a letter that grows in lower case', 'İİ foo bar', 'foo', ['foo'], 'İİ X bar'],
    ['the Greek final s', 'ΟΔΟΣ οδός', 'οδοσ', ['ΟΔΟΣ', 'οδός'], 'X X'],
    ['places after an emoji', '👩‍🌾 café 👍🏽 cafe', 'cafe', ['café', 'cafe'], '👩‍🌾 X 👍🏽 X'],
    ['no part of a joined emoji', '👩‍🌾 👩', '👩', ['👩'], '👩‍🌾 X'],
    ['no thumb without its skin', '👍🏽 👍', '👍', ['👍'], '👍🏽 X'],
    ['no digit of a key', '1️⃣ and 1', '1', ['1'], '1️⃣ and X'],
    ['no half of two flags', '🇦🇩🇪 🇩🇪', '🇩🇪', ['🇩🇪'], '🇦🇩🇪 X'],
    ['no stroke is cut off', '≠ =', '=', ['='], '≠ X'],
    ['no stroke is cut off, in two characters', '=\u0338 =', '=', ['='], '=\u0338 X'],
    ['a syllable is one letter', '한글 하', '하', ['하'], '한글 X'],
    ['of two that overlap the longer one', 'foobar', 'foo foobar', ['foobar'], 'X'],
    ['the replacement is no pattern', 'aa bb aa', '(a+)', ['aa', 'aa'], 'X bb X', { regex: true }],
    ['a pattern sees accents', 'café cafe', 'caf.\\b', ['cafe'], 'café X', { regex: true, caseSensitive: true }],
    ['a pattern begins at each line', 'foo foo', '^foo', ['foo'], 'X foo', { regex: true }],
    ['a typed ue finds a real ü', 'Überweisung Ueberweisung Uberweisung', 'Ueberweisung', ['Überweisung', 'Ueberweisung'], 'X X Uberweisung'],
    ['a typed ü finds ue, and ü as before', 'Überweisung Ueberweisung Uberweisung', 'überweisung', ['Überweisung', 'Ueberweisung', 'Uberweisung'], 'X X X'],
    ['ae, oe and ss alike, in one word', 'Größenmaß und Umlaut ü', 'groessenmass', ['Größenmaß'], 'X und Umlaut ü'],
    ['a typed ß finds ss', 'Strasse Straße', 'Straße', ['Strasse', 'Straße'], 'X X'],
    ['a typed ß finds ss, with no umlaut beside it', 'Strasse', 'Straße', ['Strasse'], 'X'],
    ['a typed ss finds ß', 'Strasse Straße', 'strasse', ['Strasse', 'Straße'], 'X X'],
    ['an umlaut in two characters', 'U\u0308bung', 'uebung', ['U\u0308bung'], 'X'],
    ['ue stays ue, and stands for no plain u', 'neue Steuer blue blu', 'blue', ['blue'], 'neue Steuer X blu'],
    ['neu still finds neue', 'neue', 'neu', ['neu'], 'Xe'],
    ['nothing begins in the middle of an umlaut', 'Füssen essen', 'essen', ['essen'], 'Füssen X'],
    ['an end in the middle takes the whole letter', 'bloß', 'bloes', [], 'bloß'],
    ['a half ß at the end takes all of it', 'Fuß', 'fues', [], 'Fuß'],
    ['the case counts for a written-out umlaut', 'Über ÜBER über', 'Ueber', ['Über'], 'X ÜBER über', { caseSensitive: true }],
    ['capitals write out in capitals', 'Über ÜBER', 'UEBER', ['ÜBER'], 'Über X', { caseSensitive: true }],
    ['a whole word written out', 'Müller Müllers', 'mueller', ['Müller'], 'X Müllers', { wholeWord: true }],
    ['a pattern is taken as written', 'Müller Mueller', 'Muell', ['Muell'], 'Müller Xer', { regex: true }],
  ])('%s', (_name, line, text, marked, replaced, match) => {
    expect(markedAndReplaced(line, text, match)).toEqual({ marked, replaced });
  });

  it('keeps the indent, the heading signs and everything around the section', () => {
    const note = '---\ntitle: x\n---\n\n##  Fóo ##\n\n\n  - foo one \n\tfoo\n\n# Other\nbar\n';
    expect(patchContent('a.md', note, words('foo'), 'X')).toMatchObject({
      after: '---\ntitle: x\n---\n\n##  X ##\n\n\n  - X one \n\tX\n\n# Other\nbar\n',
      occurrences: 3,
    });
    expect(patchContent('a.md', '## Foo\nbar', words('#'), 'X')).toBeNull();
  });

  it('marks a tag of the query, and never replaces it', () => {
    const note = '# H\n#work alpha\n';
    const query = { tags: ['work'], text: 'alpha' };
    expect(runTagSearch(sectionRecordsFor('a.md', note), query)[0]!.marks).toEqual([{ from: 0, to: 5, kind: 'tag' }, { from: 6, to: 11 }]);
    expect(patchContent('a.md', note, query, 'X')?.after).toBe('# H\n#work X\n');
    expect(patchContent('a.md', note, { tags: ['work'], text: '' }, 'X')).toBeNull();
  });
});

describe('a hit', () => {
  it('names the line of its first match', () => {
    const note = '# One\n\nfirst\n\nthe  needle\nneedle\n# Needle\ntext\n';
    const hits = runTagSearch(sectionRecordsFor('a.md', note), words('needle'));
    expect(hits.map(({ line, matchLine }) => [line, matchLine])).toEqual([[1, 5], [7, 7]]);
    expect(hits[1]!.headingMarks).toEqual([{ from: 0, to: 6 }]);
  });

  it('cuts its snippet around the match, however long the text before it is', () => {
    const text = `${'İ'.repeat(400)} ${'a  '.repeat(200)}Néedle ${'b '.repeat(200)}`;
    const [hit] = runTagSearch([{ path: 'a.md', heading: 'H', line: 1, tags: [], text }], words('Needle'));
    const [mark] = hit!.marks!;
    expect(hit!.snippet.slice(mark!.from, mark!.to)).toBe('Néedle');
  });
});

describe('the tags of a section', () => {
  const tagsOf = (content: string) => sectionRecordsFor('a.md', content).map(({ tags }) => tags);

  it('are those of its text, never of the frontmatter', () => {
    expect(tagsOf('---\ntags: #garden\nupdated: 2026-01-01\n---\nabout #seeds\n')).toEqual([['seeds']]);
    expect(tagsOf('---\n# a comment\ntags: #garden\n---\nabout #seeds\n')).toEqual([[], ['seeds']]);
    expect(tagsOf('---\n\nno frontmatter #garden')).toEqual([['garden']]);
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

describe('Replace in the sections the search shows', () => {
  it('also where a word is only in the file name', () => {
    const content = 'alpha is here\n';
    expect(runTagSearch(sectionRecordsFor('a/Projekt.md', content), words('projekt alpha'))).toHaveLength(1);
    expect(patchContent('a/Projekt.md', content, words('projekt alpha'), 'X')).toMatchObject({ after: 'X is here\n', occurrences: 1 });
  });

  it('counts a shown section in which nothing can be replaced', () => {
    expect(replaceInNote('Projekt.md', 'text\n# H\nx', words('projekt'), 'X')).toEqual({ patch: null, unreplaced: 1 });
    const acrossLines = words('two\\s+lines', { regex: true });
    expect(runTagSearch(sectionRecordsFor('a.md', '# H\ntwo\nlines\n'), acrossLines)[0]!.marks).toEqual([{ from: 0, to: 9, kind: 'lines' }]);
    expect(replaceInNote('a.md', '# H\ntwo\nlines\n', acrossLines, 'X')).toEqual({ patch: null, unreplaced: 1 });
    expect(replaceInNote('a.md', 'nothing', words('alpha'), 'X')).toEqual({ patch: null, unreplaced: 0 });
  });
});
