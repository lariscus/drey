import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';
import { applyExtendedMarkdown } from './markdown-it-extended';

const render = (text: string): string => {
  const md = new MarkdownIt();
  applyExtendedMarkdown(md, { footnotes: true });
  return md.render(text);
};

describe('footnotes in a full-document render, read as the editor reads them', () => {
  it('a label may hold spaces', () => {
    const html = render('Said[^the owner].\n\n[^the owner]: In the meeting.\n');
    expect(html).toContain('class="footnote-ref"');
    expect(html).toContain('In the meeting.');
    expect(html).not.toContain('[^the');
  });

  it('`^[...]` stays text', () => {
    const html = render('Said^[in passing].\n');
    expect(html).toContain('^[in passing]');
    expect(html).not.toContain('footnote');
  });

  it('a label without spaces and one in code are as before', () => {
    const html = render('A[^1] and `[^a b]`.\n\n[^1]: One.\n');
    expect(html).toContain('<code>[^a b]</code>');
    expect(html).toContain('One.');
  });
});
