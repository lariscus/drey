import { rankTags, suggestTags, takeTag, tagTokenAt } from './tag-suggest';

const TAGS = [
  { tag: 'sales', count: 2 },
  { tag: 'sailing', count: 9 },
  { tag: 'sail', count: 1 },
  { tag: 'project/frontend', count: 5 },
  { tag: 'project/backend', count: 5 },
];

/** `|` marks the caret. */
const at = (marked: string): { text: string; caret: number } => ({ text: marked.replace('|', ''), caret: marked.indexOf('|') });

describe('the tag at the caret', () => {
  it.each([
    ['#sa|', 'sa'],
    ['buy rope #Sa|', 'sa'],
    ['line one\n#project/|', 'project/'],
    ['#project/front| next', 'project/front'],
    ['# Trip #sa|', 'sa'],
    ['`code` #sa|', 'sa'],
    ['```\ncode\n```\n#sa|', 'sa'],
  ])('%j is being typed', (marked, query) => {
    const { text, caret } = at(marked);
    expect(tagTokenAt(text, caret)).toEqual({ from: text.lastIndexOf('#', caret), to: caret, query });
  });

  it.each([
    '#|',
    '##|',
    '# Heading|',
    'issue #12|',
    'a#sa|',
    'page.html#sa|',
    '#sa|il',
    '#sailing |',
    '`#sa|`',
    'run `echo #sa|` now',
    '```\n#sa|',
    '~~~\n#sa|\n~~~',
  ])('%j is none', (marked) => {
    const { text, caret } = at(marked);
    expect(tagTokenAt(text, caret)).toBeNull();
  });
});

describe('what is offered', () => {
  it('is what starts with the text, by use and then by name', () => {
    expect(rankTags(TAGS, 'sa').map((entry) => entry.tag)).toEqual(['sailing', 'sales', 'sail']);
    expect(rankTags(TAGS, 'project/').map((entry) => entry.tag)).toEqual(['project/backend', 'project/frontend']);
    expect(rankTags(TAGS, 'ailing')).toEqual([]);
  });

  it('puts a tag that is written out first, and stops after eight', () => {
    expect(suggestTags(TAGS, 'sail').map((entry) => entry.tag)).toEqual(['sail', 'sailing']);
    const many = Array.from({ length: 12 }, (_, n) => ({ tag: `t${n}`, count: 1 }));
    expect(suggestTags(many, 't')).toHaveLength(8);
  });
});

describe('the text after taking a tag', () => {
  it.each([
    ['buy #sa|', 'buy #sailing |'],
    ['#sa| for Sunday', '#sailing |for Sunday'],
    ['#sa|\nnext', '#sailing |\nnext'],
    ['#sa|, then', '#sailing |, then'],
    ['#SA|', '#sailing |'],
    ['#sailing| now', '#sailing |now'],
  ])('%j becomes %j', (marked, expected) => {
    const { text, caret } = at(marked);
    const edit = takeTag(text, tagTokenAt(text, caret)!, 'sailing');
    const after = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
    expect(`${after.slice(0, edit.caret)}|${after.slice(edit.caret)}`).toBe(expected);
  });
});
