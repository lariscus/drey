import { describe, expect, it } from 'vitest';
import MarkdownIt from 'markdown-it';
import { growsWithLength } from '../../test-support/growth';
import { applyExtendedMarkdown } from './markdown-it-extended';
import { scanBracketedSpan, spanColorOf, splitBracketedSpans } from './color-span';

describe('bracketed spans (req-432)', () => {
  it('finds a span, its close and end, and its palette colour', () => {
    expect(scanBracketedSpan('[failed]{.red} x', 0)).toEqual({ close: 7, end: 14, color: 'red' });
    expect(scanBracketedSpan('a [ok]{.green .bold #id key="v"}', 2)?.color).toBe('green');
  });

  it('keeps a span whose classes name no palette colour, uncoloured', () => {
    expect(scanBracketedSpan('[x]{.pink}', 0)).toEqual({ close: 2, end: 10, color: null });
    expect(spanColorOf('{#only-id}')).toBeNull();
  });

  it('holds balanced brackets and escapes inside', () => {
    expect(scanBracketedSpan('[see [a](b)]{.blue}', 0)?.close).toBe(11);
    expect(scanBracketedSpan('[a \\] b]{.muted}', 0)?.close).toBe(7);
  });

  it('is never a link, a wikilink, a footnote, a task box or an empty or broken span', () => {
    for (const text of ['[x](y)', '[[Note]]{.red}', '[^1]{.red}', '[ ] task', '[]{.red}', '[ ]{.red}', '[x]', '[x] {.red}', '[x]{}', '[x]{.red', '[a\nb]{.red}']) {
      expect(scanBracketedSpan(text, 0), text).toBeNull();
    }
  });

  it('splits a line into text and spans for a renderer without a grammar', () => {
    expect(splitBracketedSpans('run [failed]{.red}, [x](y) and [kept]{.nope}')).toEqual([
      { kind: 'text', text: 'run ' },
      { kind: 'span', text: 'failed', color: 'red' },
      { kind: 'text', text: ', [x](y) and ' },
      { kind: 'span', text: 'kept', color: null },
    ]);
  });

  it.each([
    ['20,000 pictures that never end', (size: number): string => '!['.repeat(size)],
    ['20,000 open brackets before a span', (size: number): string => `${'[a '.repeat(size)}[x]{.red}`],
  ])('reads %s in time that grows with the length', (_, textOf) => {
    const md = new MarkdownIt({ html: true });
    applyExtendedMarkdown(md);
    expect(splitBracketedSpans(textOf(3)).map((part) => part.text).join('')).toContain('[');
    expect(growsWithLength(splitBracketedSpans, textOf, 20_000)).toMatchObject({ linear: true });
    expect(growsWithLength((text) => md.render(text), textOf, 20_000)).toMatchObject({ linear: true });
  });
});
