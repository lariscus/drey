import { describe, expect, it } from 'vitest';
import { parseChange, weaveChange, type Finding, type PageReading } from './index';

const CHAPTER = '### Architecture change\n- verdict: changes\n- why: x\n\n';
const PAGE = ['---', 'title: x', '---', '# T', '', 'intro', '', '## A', '', 'a', '', '### A1', '', 'a1', '', '### A2', '', 'a2', '', '## B', '', '```md', '## A', '```', '', 'b', ''].join('\n');

function weave(pages: string, now: PageReading = PAGE, confirmed: PageReading = now): string | null | readonly Finding['kind'][] {
  const woven = weaveChange(parseChange(`${CHAPTER}${pages}\n\n<!-- end of pages -->\n`), () => now, () => confirmed);
  return woven.woven ? (woven.result[0]?.text ?? null) : woven.findings.map(({ kind }) => kind);
}
const mark = (rest = ''): string => `<!-- page: docs/a.md${rest} -->\n\n`;

describe('weaveChange', () => {
  it('replaces a section and leaves every other line as it is, in a page of either line end', () => {
    const planned = PAGE.replace('\na1\n', '\nnew\n');
    expect(weave(`${mark()}### A1\n\nnew`)).toBe(planned);
    const crlf = (text: string): string => `\uFEFF${text.replaceAll('\n', '\r\n')}`;
    expect(weave(`${mark()}### A1\n\nnew`, crlf(PAGE))).toBe(crlf(planned));
    expect(weave(`${mark()}### A1\n\nnew`, `${PAGE}mixed\r\nlast`)).toBe(`${planned}mixed\r\nlast`);
  });

  it('ends the page as it ended, with or without a line break', () => {
    expect(weave(`${mark()}## B\n\nnew`, '## B\n\nb')).toBe('## B\n\nnew');
    expect(weave(`${mark('; after: ## B')}## C\n\nc`, '## B\n\nb')).toBe('## B\n\nb\n\n## C\n\nc');
    expect(weave(`${mark('; gone: ## C')}`, '## B\n\nb\n\n## C\n\nc\n')).toBe('## B\n\nb\n');
  });

  it('renames, adds, removes and changes only the text above the first section below', () => {
    expect(weave(`${mark('; was: ### A2')}### Z\n\nz`)).toBe(PAGE.replace('### A2\n\na2', '### Z\n\nz'));
    expect(weave(`${mark('; before: ### A2')}### Z\n\nz`)).toBe(PAGE.replace('### A2', '### Z\n\nz\n\n### A2'));
    expect(weave(`${mark('; gone: ### A1')}\n${mark('; intro: ## A')}## A\n\nnew`)).toBe(PAGE.replace('\n\na\n\n### A1\n\na1\n', '\n\nnew\n'));
  });

  it('changes nothing where the page does not read as at confirmation, and does elsewhere', () => {
    const elsewhere = PAGE.replace('\nb\n', '\nother\n');
    expect(weave(`${mark()}### A1\n\nnew`, elsewhere, PAGE)).toBe(elsewhere.replace('\na1\n', '\nnew\n'));
    expect(weave(`${mark()}### A1\n\nnew`, PAGE.replace('\na1\n', '\nother\n'), PAGE)).toEqual(['section_changed']);
    expect(weave(`${mark()}### A1\n\nnew`, PAGE.replace('### A1', '### X'), PAGE)).toEqual(['no_section']);
    expect(weave(`${mark('; gone')}`, `${PAGE}more\n`, PAGE)).toEqual(['page_changed']);
  });

  it('gives a page that has the text already back as it is', () => {
    const planned = weave(`${mark('; after: ## A')}## C\n\nc`);
    expect(weave(`${mark('; after: ## A')}## C\n\nc`, planned as string, PAGE)).toBe(planned);
    expect(weave(`${mark('; new')}# N`, null)).toBe('# N\n');
    expect(weave(`${mark('; new')}# N`, '# N\n', null)).toBe('# N\n');
    expect(weave(`${mark('; new')}# N`, '# Other\n', null)).toEqual(['page_there']);
  });

  it('does not guess between two headings of one name, but takes the one named by the heading above it', () => {
    const twice = '## A\n\n### Example\n\n1\n\n## B\n\n### Example\n\n2\n';
    expect(weave(`${mark()}### Example\n\nnew`, twice)).toEqual(['section_twice']);
    expect(weave(`${mark('; was: ## B > ### Example')}### Example\n\nnew`, twice)).toBe(twice.replace('2', 'new'));
  });

  it.each([
    ['a section below it that the new text forgets', `${mark()}## A\n\nnew\n\n### A1\n\na1`, 'drops_heading'],
    ['a new section that is there already', `${mark('; after: ## B')}## A\n\nx`, 'section_there'],
    ['a moved text that stays at its old place too', `${mark()}## B\n\nb\n\n### A1\n\na1`, 'section_there'],
    ['a heading that would take over the sections after it', `${mark('; after: ### A1')}## C\n\nc`, 'splits_section'],
    ['a comment that swallows what follows', `${mark()}### A1\n\n<!-- open`, 'hidden_page'],
    ['two texts for one place', `${mark()}### A1\n\nx\n\n${mark('; intro: ### A1')}### A1\n\ny`, 'overlap'],
  ])('refuses %s', (_, pages, kind) => {
    expect(weave(pages)).toContain(kind);
  });

  it('refuses a place inside a code block nobody closed', () => {
    expect(weave(`${mark('; after: ## A')}## B\n\nb`, '## A\n\n```\na\n')).toEqual(['breaks_page']);
  });

  it('leaves a section out of a new text only when it is said to go', () => {
    expect(weave(`${mark()}## A\n\nnew\n\n### A1\n\na1\n\n${mark('; gone: ### A2')}`)).toBe(PAGE.replace('\n\na\n', '\n\nnew\n').replace('### A2\n\na2\n\n', ''));
  });

  it('takes two spellings of one path for a mistake', () => {
    expect(weave(`${mark()}### A1\n\nx\n\n<!-- page: docs/A.md -->\n\n## B\n\ny`)).toEqual(['page_spelled']);
  });

  it('says of a page that could not be read that it was not read', () => {
    expect(weave(`${mark()}### A1\n\nnew`, { unread: 'locked' })).toEqual(['page_unread']);
    expect(weave(`${mark()}### A1\n\nnew`, null)).toEqual(['no_page']);
  });
});
