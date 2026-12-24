import { describe, expect, it } from 'vitest';
import { headingLine } from './heading-line';
import { linkAnchor } from './vault-link';

const NOTE = ['# Top', '', '## 13. Crew: the *board* ##', '', '```sh', '# Costs', '```', '', '## Costs', '', '## Costs', '', '## Größe C#'].join('\n');

describe('headingLine', () => {
  it('finds a heading by its text, whatever the case', () => {
    expect(headingLine(NOTE, 'top')).toBe(1);
    expect(headingLine(NOTE, '13. crew: the *board*')).toBe(3);
    expect(headingLine(NOTE, 'Größe C#')).toBe(13);
  });

  it('finds it by the short form a Markdown link uses', () => {
    expect(headingLine(NOTE, '13-crew-the-board')).toBe(3);
    expect(headingLine(NOTE, 'größe-c')).toBe(13);
  });

  it('takes no line of a code block for a heading, and tells equal headings apart', () => {
    expect(headingLine(NOTE, 'costs')).toBe(9);
    expect(headingLine(NOTE, 'costs-1')).toBe(11);
    expect(headingLine(NOTE, 'costs-2')).toBeNull();
  });
});

describe('linkAnchor', () => {
  it('is what follows the first #, decoded; null without one', () => {
    expect(linkAnchor('a.pdf#page=3')).toBe('page=3');
    expect(linkAnchor('#Last%20one')).toBe('Last one');
    expect(linkAnchor('a.md?x#100%')).toBe('100%');
    expect(linkAnchor('a%23b.md')).toBeNull();
    expect(linkAnchor('a.md#')).toBeNull();
  });
});
