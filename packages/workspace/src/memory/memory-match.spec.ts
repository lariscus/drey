import { describe, expect, it } from 'vitest';
import { olderOf, searchItems } from './memory-match';

const item = (id: string, title: string, text = title) => ({ id, title, text });
const STORED = [
  item('s2', 'Keine Emojis', 'Henrik möchte in Antworten und Dokumenten keine Emojis.'),
  item('s3', 'Lieferant der Messfühler', 'Die Temperaturfühler kommen von Firma Hartwig. Lieferzeit sechs Wochen, Ansprechpartnerin ist der Vertrieb, nicht die Technik.'),
  item('s4', 'Entscheidung Ablage der Messwerte', 'Messwerte liegen als CSV-Datei je Tag, keine Datenbank. Grund: der Kunde will sie in Excel öffnen.'),
  item('s5', 'Abnahme beim Kunden', 'Die Abnahme beim Kunden ist am 15. Januar 2027.'),
  item('s6', 'Testgerät im Labor', 'Das Testgerät steht in Raum 2.14 und ist nur dienstags und donnerstags frei.'),
  item('s8', 'Schwelle für den Alarm', 'Alarm ab 78 Grad. Grund: ab 80 Grad verformt sich das Gehäuse.'),
];
const replaced = (sentence: string, named = ''): string | null => olderOf(STORED, sentence, named).replaced?.id ?? null;
describe('which older item a sentence puts right', () => {
  it('finds it by what both speak of', () => {
    expect(replaced('der kunde hat angerufen, die abnahme ist jetzt am 29. januar')).toBe('s5');
    expect(replaced('die abnahme beim kunden ist am 29. januar 2027')).toBe('s5');
    expect(replaced('das mit dem testgerät stimmt nicht mehr, das haben wir zurückgegeben', 'testgerät')).toBe('s6');
  });

  it('takes an id or some words from the model when the sentence says too little', () => {
    const sentence = 'doch lieber ne datenbank für die messwerte, der kunde will jetzt grafana statt excel';
    expect(replaced(sentence, 's4')).toBe('s4');
    expect(replaced(sentence, 'Ablage der Messwerte')).toBe('s4');
  });

  it.each([
    ['Waren', 'Das war jetzt falsch, der Bus ist blau'],
    ['Arten', 'Diese Art Kaffee trinke ich jetzt'],
    ['Noten', 'In der Not hilft jetzt Oma'],
  ])('takes no short word for a form of "%s"', (title, sentence) => {
    expect(olderOf([item('a', title)], sentence, '')).toEqual({ replaced: null, near: [] });
  });

  it('leaves alone what is new, and names two that fit alike instead of guessing', () => {
    expect(replaced('ich arbeite freitags nie, plan da bitte nix mit rückfragen an mich ein')).toBeNull();
    expect(replaced('das gerät beim kunden läuft übrigens noch mit windows 10 ltsc')).toBeNull();
    expect(replaced('im märz ist bei uns betriebsruhe vom 8. bis 19., da kann keiner abnehmen')).toBeNull();
    const two = [item('a', 'Abnahme Halle 1 am 3. Mai'), item('b', 'Abnahme Halle 2 am 4. Mai')];
    expect(olderOf(two, 'die abnahme der halle ist jetzt am 9. mai', '')).toMatchObject({ replaced: null, near: [{ id: 'a' }, { id: 'b' }] });
  });
});

describe('the search', () => {
  const found = (query: string): readonly string[] => searchItems(STORED, query).map(({ id }) => id);

  it('finds words with another ending, a slip, or inside a longer word', () => {
    expect(found('messwert')).toEqual(['s4']);
    expect(found('lieferzeit der fühler')[0]).toBe('s3');
    expect(found('abname kunde')[0]).toBe('s5');
    expect(found('s6')).toEqual(['s6']);
    expect(found('bootshaus')).toEqual([]);
  });
});
