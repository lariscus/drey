import MarkdownIt from 'markdown-it';
import { expect, it } from 'vitest';
import { asMarkdown, fromMarkdown } from './plain-text';

const markdown = new MarkdownIt({ html: true, linkify: true });
const LINES = ['![a](https://a.example/p.png) and [b](https://b.example)', '- https://a.example www.a.example xwww.evil.com a@b.example', '1. one', '2) two', '+ x', '# head #tag', '> <img src=x> &amp; [[note]] [^1]', '`c` **b** _i_ ~~s~~ ==m== $x$ C:\\_x\\*', '---', '| a | b |', '\\u202e'];

it('writes words that every reader of Markdown shows as they stand, and reads them back', () => {
  for (const line of LINES) {
    const page = markdown.render(asMarkdown(line));
    expect(page).toMatch(/^<p>[^<]*<\/p>\n$/);
    expect(page.slice(3, -5).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')).toBe(line);
    expect(fromMarkdown(asMarkdown(line))).toBe(line);
    // What Drey itself finds in a note.
    expect(asMarkdown(line)).not.toMatch(/(^|\s)#|\[\[|:\/\/|www\./);
  }
});
