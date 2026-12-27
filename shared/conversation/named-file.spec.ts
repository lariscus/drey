import { describe, expect, it } from 'vitest';
import { elementNoteText } from '../element-note-text';
import type { PageElement } from '../plugin-api/element-note';
import { namedOnly, RIDE_TOGETHER_MAX, RIDES_ALONG_MAX, ridesAlong } from './named-file';

const of = (length: number): string => 'x'.repeat(length);

describe('which texts of a message ride along', () => {
  it('a text up to the limit, a longer one not; what no tool reads always does', () => {
    expect(ridesAlong([of(RIDES_ALONG_MAX)])).toEqual([true]);
    expect(ridesAlong([of(RIDES_ALONG_MAX + 1), null])).toEqual([false, true]);
  });

  it('a PDF never rides, and a note that begins like its line is no PDF', () => {
    const line = '[named only: PDF, 2 KB, 3 pages]';
    expect(ridesAlong([line, line], ['a.pdf', 'a.md'])).toEqual([false, true]);
    expect(namedOnly('a.md', line)).toBe('[named only: Markdown note, 1 line, 32 characters]');
  });

  it('in their order until the room is full; a long one and one no tool reads take none of it', () => {
    const half = of(RIDE_TOGETHER_MAX / 2);
    expect(ridesAlong([of(RIDES_ALONG_MAX + 1), half, null, half, 'x', null, ''])).toEqual([false, true, true, true, false, true, false]);
  });

  it('the description of an element with full texts, usual styles and five places in the source rides', () => {
    const words = (length: number): string => 'word '.repeat(length).slice(0, length);
    const shadow = 'rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.06) 0px 1px 2px 0px';
    const styles = Object.fromEntries(['display', 'color', 'background-color', 'font-size', 'line-height', 'padding', 'margin', 'border'].map((name) => [name, 'rgba(12, 34, 56, 0.85)']));
    const foreign: PageElement = {
      page: { address: `http://localhost:4200/${words(200)}`, title: words(200) },
      selector: words(1000), tag: 'section', role: 'region', name: words(200), text: words(500),
      box: { x: 1234.5, y: 1234.5, width: 1234.5, height: 1234.5 }, viewport: { width: 1920, height: 1080 },
      styles: { ...styles, 'font-family': words(120), 'box-shadow': shadow },
      source: Array.from({ length: 5 }, () => ({ from: 'react' as const, component: 'ProfileCardComponent', file: 'src/app/features/account/settings/profile/profile-card.component.tsx', line: 1234, column: 56 })),
    };
    expect(ridesAlong([elementNoteText({ foreign, foreignSource: 'http://localhost:4200' })])).toEqual([true]);
  });
});
