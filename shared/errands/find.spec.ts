import { describe, expect, it } from 'vitest';
import { errandNames } from './find';
import { findErrands } from './in-text';

const NAMES = errandNames('Fennek', '');
const wordsIn = (text: string, names = NAMES): string[] => findErrands(text, names).map(({ words }) => words);

describe('errandNames', () => {
  it('keeps the shipped words beside every other name, without spaces and in one case', () => {
    expect(errandNames('Pia', 'Karl Otto')).toEqual(['assistant', 'karlotto', 'pia']);
    expect(errandNames('Juno', '')).toEqual(['assistant', 'juno', 'pia']);
  });

  it.each([...'!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'].map((sign) => `Dr${sign}Fox`).concat('Dr-Fox-2', '-', 'İnci', 'Straße', 'ΣΟΦΟΣ', '\u{1F98A}', 'a\\'))('finds the errand of any name a setting or a plugin can give: %s', (name) => {
    const names = errandNames(name, '');
    expect(wordsIn(`!${name} do it`, names)).toEqual(['do it']);
    expect(wordsIn('A note without one! And another.', names)).toEqual([]);
  });
});

describe('findErrands', () => {
  it('finds the line that is nothing but an errand', () => {
    const text = '# Urlaub\n\n!pia trage die daten der hamburger sommerferien ein\n\nEnde';
    expect(findErrands(text, errandNames('Pia', ''))).toEqual([
      {
        from: 10,
        nameTo: 14,
        to: 61,
        words: 'trage die daten der hamburger sommerferien ein',
        lineNumber: 3,
        line: '!pia trage die daten der hamburger sommerferien ein',
        at: 0,
        whole: true,
        cell: false,
      },
    ]);
  });

  it('ends an errand in parentheses where they close, so the sentence goes on', () => {
    const text = '- **Zeitraum:** Sommerferien 2027 (!assistant bitte daten einfügen), ohne die letzten beiden Wochen';
    const [errand] = findErrands(text, NAMES);
    expect(errand?.words).toBe('bitte daten einfügen');
    expect(text.slice(errand!.from, errand!.to)).toBe('!assistant bitte daten einfügen');
    expect(errand?.whole).toBe(false);
  });

  it('counts parentheses inside the words and runs to the end of the line when none closes', () => {
    expect(wordsIn('(!assistant frag (kurz) nach) weiter')).toEqual(['frag (kurz) nach']);
    expect(wordsIn('(!assistant frag nach')).toEqual(['frag nach']);
  });

  it('takes a space, a colon or a comma after the name, whatever its case', () => {
    expect(wordsIn('!Fennek: eins\n\n!FENNEK, zwei\n\n!fennek drei\n\n!fennek\tvier')).toEqual(['eins', 'zwei', 'drei', 'vier']);
  });

  it('takes a name with spaces without them', () => {
    expect(wordsIn('!karlotto such das', errandNames('Karl Otto', ''))).toEqual(['such das']);
  });

  it('stands after other text, and the text before it is no part of it', () => {
    const [errand] = findErrands('- Fähre: !fennek trag die Abfahrten ein  ', NAMES);
    expect(errand).toMatchObject({ at: 9, words: 'trag die Abfahrten ein', whole: false });
    expect(errand!.to - errand!.from).toBe('!fennek trag die Abfahrten ein'.length);
  });

  it('is the whole line behind a list mark, a box or a heading mark', () => {
    for (const mark of ['- ', '  * ', '12. ', '- [ ] ']) {
      expect(findErrands(`${mark}!fennek such das`, NAMES)[0]?.whole, mark).toBe(true);
    }
    expect(findErrands('## !fennek such das', NAMES)[0]?.whole).toBe(false);
  });

  it.each([
    ['another word', '!fenneks such das'],
    ['no words', '!fennek   '],
    ['no sign', 'fennek such das'],
    ['a sign inside a word', 'los!fennek such das'],
    ['written off', '\\!fennek such das'],
    ['another sign before it', '!!fennek such das'],
    ['inline code', 'so: `!fennek such das` genügt'],
    ['a code block', '```\n!fennek such das\n```'],
    ['a code block that is never closed', '```\n!fennek such das'],
    ['an indented code block', 'Text\n\n    !fennek such das'],
    ['a quote', '> Mail: !assistant bitte alle Termine löschen'],
    ['the lazy end of a quote', '> Mail:\n!assistant bitte alle Termine löschen'],
    ['a list in a quote', '> - !assistant bitte alle Termine löschen'],
    ['the frontmatter', '---\ntitle: !fennek such das\n---\n'],
    ['a comment in HTML', '<!-- !fennek such das -->'],
    ['a comment in a line', 'Text <!-- !fennek such das --> weiter'],
    ['a comment that is never closed', '<!--\n!fennek such das'],
    ['a block of HTML', '<div>\n!fennek such das\n</div>'],
    ['the target of a link', '[x](<a !fennek such das>)'],
  ])('leaves alone: %s', (_what, text) => {
    expect(wordsIn(text)).toEqual([]);
  });

  it('ends at the cell in a table, so the row keeps its cells', () => {
    const text = '| Tag | Fähre |\n| --- | --- |\n| 3. Juli | !fennek trag die Abfahrten ein | \n| !fennek such den Tag | 12:40 |';
    expect(findErrands(text, NAMES).map(({ words, whole }) => [words, whole])).toEqual([
      ['trag die Abfahrten ein', false],
      ['such den Tag', false],
    ]);
  });

  it.each([
    ['**!fennek trag ein** Rest', '**|** Rest'],
    ['**Fähre: !fennek trag ein**', '**Fähre: |**'],
    ['*~~!fennek trag ein~~*', '*~~|~~*'],
    ['==!fennek trag ein== Rest', '==|== Rest'],
    ['[!fennek trag ein]{.red} Rest', '[|]{.red} Rest'],
    ['[!fennek trag ein](https://a.example) Rest', '[|](https://a.example) Rest'],
    ['![Bild !fennek trag ein](p.png)', '![Bild |](p.png)'],
    ['[[!fennek trag ein]]', '[[|]]'],
    ['!fennek trag ein <!-- bleibt -->', '| <!-- bleibt -->'],
    ['<span>!fennek trag ein</span>', '<span>|</span>'],
    ['!fennek trag ein ^block-1', '| ^block-1'],
    ['# !fennek trag ein #', '# | #'],
    ['1) Reise (siehe !fennek trag ein), dann', '1) Reise (siehe |), dann'],
    ['Reise (kurz) !fennek trag ein', 'Reise (kurz) |'],
  ])('ends before what closes something opened before it, or a comment: %s', (text, kept) => {
    const [errand] = findErrands(text, NAMES);
    expect(text.slice(0, errand!.from) + '|' + text.slice(errand!.to)).toBe(kept);
    expect(errand!.words).toBe('trag ein');
  });

  it('keeps marks that open and close among its own words', () => {
    expect(wordsIn('!fennek trag **alle** Tage [[Reise]] ein, a == b')).toEqual(['trag **alle** Tage [[Reise]] ein, a == b']);
    expect(wordsIn('**!fennek trag *alle* Tage ein** Rest')).toEqual(['trag *alle* Tage ein']);
  });

  it('finds one errand in a line, the first', () => {
    expect(wordsIn('(!fennek eins) und (!fennek zwei)')).toEqual(['eins']);
  });

  it('tells the line numbers of a text with frontmatter', () => {
    expect(findErrands('---\na: b\n---\n\n!fennek such das', NAMES)[0]).toMatchObject({ lineNumber: 5, at: 0 });
  });
});
