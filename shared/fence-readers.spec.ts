import { describe, expect, it } from 'vitest';
import { hasMermaidFence, replaceTaskMarkers, rewriteEmbedWikilinks } from './pdf-html';
import { blankCode, extractTagOccurrences } from './tag-grammar';

/** A ``` inside a ```` block is content: only a fence of the same kind, at least as long, closes. */
const inner = (line: string): string => ['````md', '```', line, '```', '````'].join('\n');

describe('readers of fenced code follow the fence by its kind and length', () => {
  it('tags', () => {
    expect(extractTagOccurrences(inner('#inside'))).toEqual([]);
    expect(extractTagOccurrences(`${inner('x')}\n#after`).map((t) => t.tag)).toEqual(['after']);
    expect(blankCode(inner('x'))).toHaveLength(inner('x').length);
  });

  it('the PDF export: task marks, embeds and mermaid', () => {
    expect(replaceTaskMarkers(inner('- [ ] a'))).toBe(inner('- [ ] a'));
    expect(rewriteEmbedWikilinks(inner('![[a.png]]'))).toBe(inner('![[a.png]]'));
    expect(hasMermaidFence(inner('```mermaid'))).toBe(false);
    expect(hasMermaidFence('```\n```\n```mermaid\ngraph TD\n```')).toBe(true);
  });
});
