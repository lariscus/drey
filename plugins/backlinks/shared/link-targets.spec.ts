import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractLinkTargets, type LinkOccurrence } from './link-targets.js';
import { splitSections } from '../../../shared/heading-sections.js';
import { blankCode } from '../../../shared/tag-grammar.js';
import { extractWikilinks } from '../../../shared/wikilinks.js';

/** The scan before D-162: the whole note split into lines once per link. */
function extractLinkTargetsByRepeatedSplit(content: string): LinkOccurrence[] {
  const fm = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(content);
  const fmLines = fm !== null ? (fm[0].match(/\n/g) ?? []).length : 0;
  const raw = fm !== null ? content.slice(fm[0].length) : content;
  const sections = splitSections(content);
  const out: LinkOccurrence[] = [];
  let line = 1 + fmLines;
  let cursor = 0;
  for (const link of extractWikilinks(blankCode(raw))) {
    for (let i = cursor; i < link.index; i++) {
      if (raw.charCodeAt(i) === 10) line++;
    }
    cursor = link.index;
    if (link.target === '') continue;
    let heading = '';
    for (const s of sections) {
      if (s.line <= line) heading = s.heading;
      else break;
    }
    const flat = (content.split('\n')[line - 1] ?? '').trim();
    out.push({
      target: link.target,
      anchor: link.anchor,
      line,
      heading,
      snippet: flat.length > 160 ? `${flat.slice(0, 160).trimEnd()}…` : flat,
    });
  }
  return out;
}

const NOTES: Record<string, string> = {
  empty: '',
  plain: 'See [[Plan]] and [[docs/note.md#Goals|the goals]].',
  headings: '# Log\n\n## Trip\n\nWent to ![[kehl]] by bike.\n\n## Home\n[[a]] [[b#c]]\n',
  frontmatter: '---\ntitle: x\nlink: "[[in-fm]]"\n---\n# H\n[[after]]\ntext [[two]] [[three]]',
  frontmatterOnly: '---\na: 1\n---',
  fences: '```\n[[in-fence]]\n```\n[[out]]\n~~~\n[[tilde]]\n~~~\n`[[inline]]` [[real]]',
  crlf: '---\r\nt: 1\r\n---\r\n# A\r\n[[one]] x\r\n\r\n## B\r\n  [[two]]  \r\n',
  selfAndEmpty: '[[#heading]] [[]] [[|alias]] [[ok]]',
  longLine: `${'x'.repeat(300)} [[far]] ${'y'.repeat(300)}`,
  blankLines: '\n\n\n[[a]]\n\n\n\n[[b]]\n\n',
  noTrailingNewline: 'line one\n[[last]]',
};

function bigNote(links: number): string {
  const rows: string[] = ['## Section'];
  for (let i = 0; i < links; i++) rows.push(`item ${i} links [[Target ${i % 50}]] and text`);
  return rows.join('\n');
}

describe('extractLinkTargets — same result as the repeated-split scan', () => {
  for (const [name, content] of Object.entries(NOTES)) {
    it(`matches on "${name}"`, () => {
      expect(extractLinkTargets(content)).toEqual(extractLinkTargetsByRepeatedSplit(content));
    });
  }

  it('matches on a large generated note', () => {
    const content = bigNote(500);
    const result = extractLinkTargets(content);
    expect(result).toHaveLength(500);
    expect(result).toEqual(extractLinkTargetsByRepeatedSplit(content));
  });
});

describe('extractLinkTargets: the rule for links is the rest of Drey\'s', () => {
  it.each([
    ['indented code', 'text\n\n    [[hidden]]\n\nsee [[shown]]'],
    ['a comment block', '<!--\n[[hidden]]\n-->\nsee [[shown]]'],
    ['a comment in a line', 'see <!-- [[hidden]] --> [[shown]]'],
    ['code in a quote', '> ```\n> [[hidden]]\n> ```\n\n[[shown]]'],
  ])('takes no link from %s', (_name, content) => {
    expect(extractLinkTargets(content).map((link) => link.target)).toEqual(['shown']);
  });
});

describe('extractLinkTargets — cost is linear in the note', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Characters handed to String#split on large strings while extracting. */
  function splitWork(content: string): number {
    const real = String.prototype.split;
    let chars = 0;
    vi.spyOn(String.prototype, 'split').mockImplementation(function (this: string, ...args: unknown[]) {
      chars += this.length;
      return (real as (...a: unknown[]) => string[]).apply(this, args);
    });
    extractLinkTargets(content);
    vi.restoreAllMocks();
    return chars;
  }

  it('does not split the note again for every link', () => {
    const few = bigNote(100);
    const many = bigNote(1000);
    // Ten times the links must cost at most about ten times the splitting
    // (the old scan: a hundred times, one note-length split per link).
    expect(splitWork(many)).toBeLessThanOrEqual(splitWork(few) * 12);
    expect(splitWork(many)).toBeLessThanOrEqual(many.length * 4);
  });
});

describe('extractLinkTargets and the fence', () => {
  it('finds a link between an empty block and a rule, and skips a block closed with blanks', () => {
    expect(extractLinkTargets('---\n---\n[[Kept]]\n\n---\n').map((l) => l.line)).toEqual([3]);
    expect(extractLinkTargets('---\nup: "[[No]]"\n--- \nbody')).toEqual([]);
  });
});
