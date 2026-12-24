import { GFM, parser } from '@lezer/markdown';
import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';
import { linkGrammar } from './link-grammar';
import { applyExtendedMarkdown } from './markdown-it-extended';

/** The editor's grammar and the PDF's renderer read one `$$` rule. */

const grammar = parser.configure([GFM, ...linkGrammar]);
const md = new MarkdownIt();
applyExtendedMarkdown(md, { math: 'placeholder' });

/** The lines of each display block, first and last, counted from 0. */
function editorBlocks(doc: string): number[][] {
  const lineOf = (pos: number): number => doc.slice(0, pos).split('\n').length - 1;
  const found: number[][] = [];
  grammar.parse(doc).iterate({
    enter: ({ name, from, to }) => {
      if (name === 'MathBlock') {
        found.push([lineOf(from), lineOf(to)]);
      }
    },
  });
  return found;
}

function pdfBlocks(doc: string): number[][] {
  return md
    .parse(doc, {})
    .filter((token) => token.type === 'math_block')
    .map((token) => [token.map![0], token.map![1] - 1]);
}

describe('a $$ block', () => {
  it.each([
    ['closed', '$$\nx = 1\n$$\nafter', [[0, 2]]],
    ['on one line, with text right below', '$$ x = 1 $$\nafter', [[0, 0]]],
    ['with a line that would start a list or a heading', '$$\na\n- b\n=\n# c\n$$\nafter', [[0, 5]]],
    ['without a closer', '$$\nx = 1\n\n# Rest\n\ntext', [[0, 1]]],
    ['with a blank line inside', '$$\na\n\nb\n\nafter', [[0, 1]]],
    ['interrupting a paragraph', 'before\n$$\nx\n$$\nafter', [[1, 3]]],
    ['in a quote', '> $$\n> x = 1\n> $$\n\nafter', [[0, 2]]],
    ['in a quote without a closer', '> $$\n> x = 1\n\nafter', [[0, 1]]],
    ['in a list item', '- item\n\n  $$\n  x\n  $$\n\nafter', [[2, 4]]],
  ])('%s ends at the same line in the editor and the PDF', (_name, doc, blocks) => {
    expect(editorBlocks(doc)).toEqual(blocks);
    expect(pdfBlocks(doc)).toEqual(blocks);
  });

  it('leaves the text behind a forgotten closer readable', () => {
    expect(md.render('$$\nx\n\n**kept**')).toContain('<strong>kept</strong>');
  });
});
