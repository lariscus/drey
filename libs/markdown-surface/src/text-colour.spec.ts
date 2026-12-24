import { applyTextColour, colourAttribute, textColourAt } from './text-colour';
import type { TextColour } from './text-colour';

/** Applies the edit to the text, like a dispatch would. */
function run(text: string, from: number, to: number, colour: TextColour | null): { text: string; selected: string } {
  const edit = applyTextColour(text, from, to, colour);
  const next = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
  return { text: next, selected: next.slice(edit.selFrom, edit.selTo) };
}

describe('text colour (req-440)', () => {
  it('writes a theme colour as a class', () => {
    expect(colourAttribute('blue')).toBe('.blue');
  });

  it('wraps the selection, the text staying selected', () => {
    expect(run('a word here', 2, 6, 'blue')).toEqual({ text: 'a [word]{.blue} here', selected: 'word' });
  });

  it('recolours the span the selection sits in, and keeps its other attributes', () => {
    expect(run('a [word]{.blue #w} here', 4, 6, 'red').text).toBe('a [word]{.red #w} here');
    expect(run('a [word]{.blue} here', 2, 15, 'green').text).toBe('a [word]{.green} here');
  });

  it('takes the colour away for no colour; outside a span no colour changes nothing', () => {
    expect(run('a [word]{.blue} here', 3, 7, null)).toEqual({ text: 'a word here', selected: 'word' });
    expect(run('a [word]{.blue #w} here', 3, 7, null).text).toBe('a [word]{#w} here');
    expect(run('a word here', 2, 6, null).text).toBe('a word here');
  });

  it('reads the colour at the selection for the picker; a hand-written style is no colour', () => {
    expect(textColourAt('a [word]{.blue} here', 4, 5)).toBe('blue');
    expect(textColourAt('a [word]{style="color:#8ecbef"} here', 4, 5)).toBeNull();
    expect(textColourAt('a word here', 2, 6)).toBeNull();
  });
});
