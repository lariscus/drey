import { describe, expect, it } from 'vitest';
import { namedByOwner, olderOf, searchItems } from './memory-match';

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
/** `replaces` without a click, `asks` on a card, `new` beside what stands. */
const becomes = (old: string, sentence: string): string => {
  const { replaced: found, clear } = olderOf([item('a', old)], sentence, '');
  return found === null ? 'new' : clear ? 'replaces' : 'asks';
};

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

  it('leaves alone what is new, and names two that fit alike instead of guessing', () => {
    expect(replaced('ich arbeite freitags nie, plan da bitte nix mit rückfragen an mich ein')).toBeNull();
    expect(replaced('das gerät beim kunden läuft übrigens noch mit windows 10 ltsc')).toBeNull();
    expect(replaced('im märz ist bei uns betriebsruhe vom 8. bis 19., da kann keiner abnehmen')).toBeNull();
    const two = [item('a', 'Abnahme Halle 1 am 3. Mai'), item('b', 'Abnahme Halle 2 am 4. Mai')];
    expect(olderOf(two, 'die abnahme der halle ist jetzt am 9. mai', '')).toMatchObject({ replaced: null, near: [{ id: 'a' }, { id: 'b' }] });
  });
});

describe('whether it takes the old place without a click', () => {
  it.each([
    ['Die Abnahme beim Kunden ist am 15. Januar 2027.', 'der kunde hat angerufen, die abnahme ist jetzt am 29. januar', 'replaces'],
    ['Das Meeting mit Anna ist montags.', 'das meeting mit anna ist jetzt mittwochs', 'replaces'],
    ['Alarm ab 78 Grad.', 'alarm jetzt ab 76 grad', 'replaces'],
    ['ich arbeite freitags nie', 'ich arbeite jetzt montags nie', 'replaces'],
    ['Keine Meetings am Freitag.', 'das meeting ist jetzt um 10', 'asks'],
    ['ich trinke morgens kaffee', 'ich trinke jetzt abends auch kaffee', 'asks'],
    ['Das Meeting mit Anna ist montags.', 'das meeting mit anna ist mittwochs', 'asks'],
    ['Halle 2 ist ab 3. Mai frei.', 'halle 1 ist jetzt ab 9. mai frei', 'asks'],
    ['Die Abnahme ist am 15. Januar.', 'die abnahme ist jetzt am 29. januar, aber nur für halle 2', 'asks'],
    ['Die Abnahme ist am 15. Januar.', 'das testgerät ist jetzt am 29. januar da', 'new'],
    ['Keine Meetings am Freitag.', 'meetings sind jetzt am montag', 'asks'],
    ['ich arbeite freitags nie', 'er arbeitet jetzt montags nie', 'asks'],
    ['Abgabe bis 3. Mai.', 'die abgabe ist jetzt ab 9. mai', 'asks'],
  ])('%s <- %s: %s', (old, sentence, result) => expect(becomes(old, sentence)).toBe(result));
});

describe('whether his words name the line that goes', () => {
  const lines = [item('b', 'Der Kunde in Berlin zahlt spät.'), item('k', 'ich trinke morgens kaffee'), item('t', 'Das Testgerät steht in Raum 2.14.')];
  it.each([
    ['lösch bitte die alte notiz zu berlin', 'b', true],
    ['lösch bitte die alte notiz zu berlin', 'k', false],
    ['das mit dem testgerät stimmt nicht mehr, das haben wir zurückgegeben. kannst du vergessen', 't', true],
    ['lösch die notiz zum testgerät in berlin', 't', false],
    ['lösch das', 'k', false],
    ['vergiss nicht, das testgerät steht in raum 2.14', 't', false],
    ['soll ich das testgerät löschen?', 't', false],
    ['wie wird das wetter in berlin', 'b', false],
  ])('%s, %s: %s', (message, id, result) => expect(namedByOwner(message, lines, id)).toBe(result));
  it('two lines about the same are named by nobody', () => {
    expect(namedByOwner('vergiss das mit berlin', [...lines, item('b2', 'Der Zug nach Berlin geht um 7.')], 'b')).toBe(false);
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
