import { planRename } from './link-rewrite/plan';
import { growsWithLength } from '../test-support/growth';
import { scanLinks } from './link-scan';

const targets = (text: string): string[] => scanLinks(text).map((ref) => `${ref.kind} ${ref.target}`);

/** The `n.md` that a rename of `a.md` to `b.md` leaves behind. */
function renamed(text: string): string {
  const contents = new Map([['a.md', ''], ['n.md', text]]);
  const { patches } = planRename({ files: ['a.md', 'n.md'], fromRel: 'a.md', toRel: 'b.md', contents });
  return patches[0]?.after ?? text;
}

describe('scanLinks: code and comments are no text', () => {
  it.each([
    ['a longer fence with a shorter one inside', '````\n```\n[x](a.md) [[a]]\n```\n````'],
    ['a fence that is never closed', '```\n[x](a.md) [[a]]'],
    ['an indented block', 'Text\n\n    [x](a.md) [[a]]\n'],
    ['a span of two backticks', '`` ` [x](a.md) [[a]] ``'],
    ['a span over two lines', 'see `one\n[x](a.md) [[a]]` end'],
    ['a comment', '<!-- [x](a.md) [[a]] -->'],
    ['a comment inside HTML', '<div>\n<!-- [[a]] <a href="a.md">x</a> -->\n</div>'],
    ['a line in a paragraph that looks like a definition', 'Text\n[r]: a.md\n'],
    ['a formula', 'so $[x](a.md)$ holds'],
  ])('leaves %s alone', (_, text) => {
    expect(renamed(text)).toBe(text);
  });

  it.each([
    ['between two mentions of a fence', 'Use ``` here [x](a.md) and [[a]]', 'Use ``` here [x](b.md) and [[b]]'],
    ['between two fences of different length', 'Use ``` here [x](a.md) and ```` there [[a]]\n\nthen ```', 'Use ``` here [x](b.md) and ```` there [[b]]\n\nthen ```'],
    ['after a fence of the other kind inside one', '```\n~~~\n```\n[x](a.md)\n\n~~~\ncode\n~~~\n', '```\n~~~\n```\n[x](b.md)\n\n~~~\ncode\n~~~\n'],
    ['in a list, a quote and a table', '- [x](a.md)\n\n> [[a]]\n\n| h |\n|---|\n| [x](a.md) |', '- [x](b.md)\n\n> [[b]]\n\n| h |\n|---|\n| [x](b.md) |'],
    ['in a highlight and a coloured span', '==[x](a.md)== [red [[a]] [y](a.md)]{.red}', '==[x](b.md)== [red [[b]] [y](b.md)]{.red}'],
    ['in HTML', '<p><a href="a.md">x</a></p>\n\nand <a href="a.md">y</a>', '<p><a href="b.md">x</a></p>\n\nand <a href="b.md">y</a>'],
  ])('finds a link %s', (_, text, want) => {
    expect(renamed(text)).toBe(want);
  });

  it('keeps an attachment with a note that shows it between two mentions of a fence', () => {
    const contents = new Map([['a/n.md', '![](f.pdf)'], ['a/o.md', 'Use ``` here ![](f.pdf) and\n\nthen ``` there']]);
    expect(planRename({ files: ['a/n.md', 'a/o.md', 'a/f.pdf'], fromRel: 'a/n.md', toRel: 'b/n.md', contents }).assets).toEqual([]);
  });

  it('reads a text with Windows line endings the same', () => {
    expect(targets('---\r\nx: [[no]]\r\n---\r\n```\r\n[[no]]\r\n```\r\n[[yes]] [r](a.md)\r\n')).toEqual(['wikilink yes', 'link a.md']);
  });
});

describe('scanLinks: a long paragraph', () => {
  it('leaves an attachment with the note that shows it behind 4,000 characters of code and words', () => {
    const unit = 'Set `the option value` in the file and see [x](Old.md) for more. ';
    for (let lead = 0; lead < unit.length; lead++) {
      const keep = `${'x'.repeat(lead)} ${unit.repeat(63)}![](p.png) ${unit.repeat(5)}`;
      const contents = new Map([['a/n.md', '![](p.png)'], ['a/keep.md', keep]]);
      const { assets } = planRename({ files: ['a/n.md', 'a/keep.md', 'a/p.png'], fromRel: 'a/n.md', toRel: 'b/n.md', contents });
      expect({ lead, assets }).toEqual({ lead, assets: [] });
    }
  });
});

describe('scanLinks: time', () => {
  it('finds every link of a paragraph of 300,000 characters', () => {
    const line = 'Some words before [x](a.md) and then [[n]] `[[no]]`.\n';
    expect(scanLinks(line.repeat(6000))).toHaveLength(12_000);
  });

  it('finds every link of a line of 300,000 characters', () => {
    const line = 'Words [a link of words](a.md) and ![a picture](<b c.png>) or [[a note|of words]] ';
    expect(scanLinks(line.repeat(3700))).toHaveLength(11_100);
  });

  it.each<[string, number, (size: number) => string]>([
    ['a code block of 3,000 characters after a bracket', 3000, (size) => `[a](b \`${'x'.repeat(size)}\``],
    ['a code block of a million characters after a bracket', 1_000_000, (size) => `[a](b \`${'x'.repeat(size)}\``],
    ['a run of 100,000 spaces', 100_000, (size) => `[a](b${' '.repeat(size)}x`],
    ['20,000 brackets that close nothing', 20_000, (size) => '](b)'.repeat(size)],
    ['20,000 links that never end', 20_000, (size) => '[a]('.repeat(size)],
    ['20,000 addresses that never end', 20_000, (size) => `${'<a:'.repeat(size)} >`],
    ['20,000 comments and instructions that never end', 20_000, (size) => '<!--a <?b <!C '.repeat(size)],
    ['20,000 open brackets', 20_000, (size) => '['.repeat(size)],
    ['20,000 pictures that never end before 20,000 links', 20_000, (size) => `${'!['.repeat(size)}${'[x](a.md) '.repeat(size)}`],
    ['20,000 open brackets before 20,000 links', 20_000, (size) => `${'[ '.repeat(size)}${'[x](a.md) '.repeat(size)}`],
    ['40,000 links in a picture that never ends', 40_000, (size) => `![${'[x](a.md) '.repeat(size)}`],
    ['20,000 dollar signs and backticks', 20_000, (size) => '$a ` '.repeat(size)],
    ['20,000 titles that never end', 20_000, (size) => '[a](b (c '.repeat(size)],
    ['20,000 open brackets before the end of a coloured span', 20_000, (size) => `${'[a '.repeat(size)}[x](y)]{.red}`],
    ['500,000 backticks in runs of 1 to 1,000', 500_000, (size) => `${Array.from({ length: Math.round(Math.sqrt(2 * size)) }, (_, index) => '`'.repeat(index + 1)).join(' ')} [x](a.md)`],
    ['20,000 open tags in HTML', 20_000, (size) => `<div>\n${'<a '.repeat(size)}`],
  ])('reads %s in time that grows with the length', (_, size, textOf) => {
    expect(growsWithLength(scanLinks, textOf, size)).toMatchObject({ linear: true });
  });
});

describe('scanLinks: an empty frontmatter block', () => {
  it('reads the links between it and a rule further down', () => {
    expect(scanLinks('---\n---\n[[Kept]]\n\n---\n')).toHaveLength(1);
  });
});
