import { describe, expect, it } from 'vitest';
import { parseChange, weaveChange, type Finding, type PageReading } from './index';

const CHAPTER = '### Architecture change\n- verdict: changes\n- why: x\n- asks: behaviour; missing: "Something is new about the parts here."\n\n';
const PAGE = ['---', 'title: x', '---', '# T', '', 'intro', '', '## A', '', 'a', '', '### A1', '', 'a1', '', '### A2', '', 'a2', '', '## B', '', '```md', '## A', '```', '', 'b', ''].join('\n');

function weave(pages: string, now: PageReading = PAGE, confirmed: PageReading = now): string | null | readonly Finding['kind'][] {
  const woven = weaveChange(parseChange(`${CHAPTER}${pages}\n<!-- end of pages -->\n`), () => now, () => confirmed);
  return woven.woven ? (woven.result[0]?.text ?? null) : woven.findings.map(({ kind }) => kind);
}
const step = (rest: string, text = ''): string => `<!-- page: docs/a.md${rest} -->\n${text === '' ? '' : `\n\`\`\`\`markdown\n${text}\n\`\`\`\`\n`}\n`;

describe('weaveChange', () => {
  it('replaces a section and leaves every other line as it is, in a page of either line end', () => {
    const planned = PAGE.replace('\na1\n', '\nnew\n');
    expect(weave(step('', '### A1\n\nnew'))).toBe(planned);
    const crlf = (text: string): string => `\uFEFF${text.replaceAll('\n', '\r\n')}`;
    expect(weave(step('', '### A1\n\nnew'), crlf(PAGE))).toBe(crlf(planned));
    expect(weave(step('', '### A1\n\nnew'), `${PAGE}mixed\r\nlast`)).toBe(`${planned}mixed\r\nlast`);
  });

  it('ends the page as it ended, with or without a line break', () => {
    expect(weave(step('', '## B\n\nnew'), '## B\n\nb')).toBe('## B\n\nnew');
    expect(weave(step('; after: ## B', '## C\n\nc'), '## B\n\nb')).toBe('## B\n\nb\n\n## C\n\nc');
    expect(weave(step('; gone: ## C'), '## B\n\nb\n\n## C\n\nc\n')).toBe('## B\n\nb\n');
  });

  it('renames, adds, removes and changes only the text above the first section below', () => {
    expect(weave(step('; was: ### A2', '### Z\n\nz'))).toBe(PAGE.replace('### A2\n\na2', '### Z\n\nz'));
    expect(weave(step('; before: ### A2', '### Z\n\nz'))).toBe(PAGE.replace('### A2', '### Z\n\nz\n\n### A2'));
    expect(weave(`${step('; gone: ### A1')}${step('; intro: ## A', '## A\n\nnew')}`)).toBe(PAGE.replace('\n\na\n\n### A1\n\na1\n', '\n\nnew\n'));
  });

  it('changes nothing where the page does not read as at confirmation, and does elsewhere', () => {
    const elsewhere = PAGE.replace('\nb\n', '\nother\n');
    expect(weave(step('', '### A1\n\nnew'), elsewhere, PAGE)).toBe(elsewhere.replace('\na1\n', '\nnew\n'));
    expect(weave(step('', '### A1\n\nnew'), PAGE.replace('\na1\n', '\nother\n'), PAGE)).toEqual(['section_changed']);
    expect(weave(step('', '### A1\n\nnew'), PAGE.replace('### A1', '### X'), PAGE)).toEqual(['no_section']);
    expect(weave(step('; gone'), `${PAGE}more\n`, PAGE)).toEqual(['page_changed']);
  });

  it('gives a page that has the text already back as it is', () => {
    const planned = weave(step('; after: ## A', '## C\n\nc'));
    expect(weave(step('; after: ## A', '## C\n\nc'), planned as string, PAGE)).toBe(planned);
    expect(weave(step('; new', '# N'), null)).toBe('# N\n');
    expect(weave(step('; new', '# N'), '# N\n', null)).toBe('# N\n');
    expect(weave(step('; new', '# N'), '# Other\n', null)).toEqual(['page_there']);
  });

  it('does not guess between two headings of one name, but takes the one named by the heading above it', () => {
    const twice = '## A\n\n### Example\n\n1\n\n## B\n\n### Example\n\n2\n';
    expect(weave(step('', '### Example\n\nnew'), twice)).toEqual(['section_twice']);
    expect(weave(step('; was: ## B > ### Example', '### Example\n\nnew'), twice)).toBe(twice.replace('2', 'new'));
  });

  it.each([
    ['a section below it that the new text forgets', step('', '## A\n\nnew\n\n### A1\n\na1'), 'drops_heading'],
    ['a new section that is there already', step('; after: ## B', '## A\n\nx'), 'section_there'],
    ['a moved text that stays at its old place too', step('', '## B\n\nb\n\n### A1\n\na1'), 'section_there'],
    ['a heading that would take over the sections after it', step('; after: ### A1', '## C\n\nc'), 'splits_section'],
    ['a comment that swallows what follows', step('', '### A1\n\n<!-- open'), 'breaks_page'],
    ['two texts for one place', `${step('', '### A1\n\nx')}${step('; intro: ### A1', '### A1\n\ny')}`, 'overlap'],
  ])('refuses %s', (_, pages, kind) => {
    expect(weave(pages)).toContain(kind);
  });

  it('refuses a place inside a code block nobody closed', () => {
    expect(weave(step('; after: ## A', '## B\n\nb'), '## A\n\n```\na\n')).toEqual(['breaks_page']);
  });

  it('leaves a section out of a new text only when it is said to go', () => {
    expect(weave(`${step('', '## A\n\nnew\n\n### A1\n\na1')}${step('; gone: ### A2')}`)).toBe(PAGE.replace('\n\na\n', '\n\nnew\n').replace('### A2\n\na2\n\n', ''));
  });

  it('takes two spellings of one path for a mistake', () => {
    expect(weave(`${step('', '### A1\n\nx')}${step('', '## B\n\ny').replace('docs/a.md', 'docs/A.md')}`)).toEqual(['page_spelled']);
  });

  it.each(['<!-- x -->', '    code', '<div>x</div>', '```\nq\n```', 'text'])('puts a section after a page that ends in %j without a line break', (last) => {
    expect(weave(step('; after: ## A', '## C\n\nnew'), `# T\n\n## A\n\n${last}`)).toBe(`# T\n\n## A\n\n${last}\n\n## C\n\nnew`);
  });

  it('refuses a link definition that comes or goes when a section that stays has the link', () => {
    const linked = '# T\n\n[Ref]\n\n## A\n\na\n';
    expect(weave(step('', '## A\n\n[ref]: http://new'), linked)).toEqual(['breaks_page']);
    expect(weave(step('', '## A\n\na'), `${linked}\n[ref]: http://old\n`)).toEqual(['breaks_page']);
    expect(weave(step('', '## A\n\n[other]: http://new'), linked)).toBe(linked.replace('\na\n', '\n[other]: http://new\n'));
  });

  it('takes a long text, and stops at a page that is too long', () => {
    const long = `## B\n\n${'a\n'.repeat(150_000)}`.trimEnd();
    expect(weave(step('', long), '## B\n\nb\n')).toBe(`${long}\n`);
    expect(weave(step('', '## B\n\nnew'), `## B\n\n${'a\n'.repeat(250_000)}`)).toEqual(['page_too_large']);
  });

  it('says of a page that could not be read that it was not read', () => {
    expect(weave(step('', '### A1\n\nnew'), { unread: 'locked' })).toEqual(['page_unread']);
    expect(weave(step('', '### A1\n\nnew'), null)).toEqual(['no_page']);
  });
});
