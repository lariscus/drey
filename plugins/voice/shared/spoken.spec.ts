import { describe, expect, it } from 'vitest';
import { sentencesOf } from './sentences';
import { spokenPieces } from './spoken';
import { languageOf } from './spoken-words';

const pieces = (markdown: string, done: boolean) => spokenPieces(markdown, done, languageOf(markdown) ?? 'en');
const said = (markdown: string): string[] => pieces(markdown, true).map((piece) => piece.text);

const GERMAN = [
  '## Stand der Dinge',
  '',
  'Der Build ist **grün**, z. B. läuft `npm run typecheck` jetzt in 12.5 Sekunden durch. Am 3. Mai kam der *Merge Request* dazu! Ist das gut?',
  '',
  '- [x] Datei `src/app/conversation/host/panel.ts` geändert',
  '- Commit 69c7d36a im Branch, siehe [die Doku](https://example.com/a/b?c=1. d)',
  '1. Zuerst testen',
  '',
  '```ts',
  "const a = 'Nie sprechen.';",
  '```',
  '',
  'Danach noch ein Block:',
  '',
  '```',
  'npm test',
  '```',
  '',
  '| Name | Zeit |',
  '|---|---:|',
  '| kurz | 1 s |',
  '| lang | 9 s |',
  '',
  '> [!note] Mehr steht auf https://www.github.com/lariscus/drey und bei hilfe@example.com 🎉',
].join('\n');

describe('what is spoken of an answer', () => {
  it('says words, and no signs, code, addresses or table cells', () => {
    expect(said(GERMAN)).toEqual([
      'Stand der Dinge.',
      'Der Bild ist grün, z. B. läuft npm rann typecheck jetzt in 12.5 Sekunden durch.',
      'Am 3. Mai kam der Mörtsch Request dazu!',
      'Ist das gut?',
      'Datei panel Punkt ts geändert.',
      'Commit eine Kennung im Branch, siehe die Doku.',
      '1: Zuerst testen.',
      'Hier steht Code.',
      'Danach noch ein Block:',
      'Eine Tabelle mit 2 Zeilen: Name, Zeit.',
      'Mehr steht auf Link zu github und bei eine Mailadresse.',
    ]);
  });

  it('follows the language of the answer', () => {
    expect(said('Run it with this command:\n```sh\nnpm test\n```\nIt takes 3 * 4 minutes → be patient.')).toEqual(['Run it with this command:', 'Here is some code.', 'It takes 3 times 4 minutes, be patient.']);
    expect([languageOf('Der Build ist da.'), languageOf('The build is there.'), languageOf('OK')]).toEqual(['de', 'en', null]);
  });

  it.each([
    ['[[projekte/plan|Der Plan]] und [[notizen/idee]]', 'Der Plan und idee.'],
    ['Das ist snake_case und __fett__, und/oder 3/4.', 'Das ist snake case und fett, und/oder 3/4.'],
    ['Siehe C:\\Users\\name\\bericht.docx und ./scripts/run.mjs', 'Siehe bericht Punkt docx und rann Punkt mjs.'],
    ['Ein <b>Wort</b><br/> mit ![Bild](a.png) dabei', 'Ein Wort mit dabei.'],
    ['Eine Zeile,\ndie umbricht. Fertig', 'Eine Zeile, die umbricht.|Fertig.'],
  ])('reads %s', (markdown, words) => {
    expect(said(markdown).join('|')).toBe(words);
  });

  it('puts English words of a German sentence for a German voice, whole words with their German endings', () => {
    expect(said('Ich habe die Builds gemergt, der gemergte Merge-Request ist im Release. Update und Bugs, deployt.')).toEqual([
      'Ich habe die Bilds gemörtscht, der gemörtschte Mörtsch-Request ist im Riliehs.',
      'Abdäit und Baggs, dieploit.',
    ]);
    expect(said('Die Runde im Gebuild ist rund, die Merge2 und der Debugger sind es nicht.')).toEqual(['Die Runde im Gebuild ist rund, die Merge2 und der Debugger sind es nicht.']);
    expect(said('The build is merged and the release is out.')).toEqual(['The build is merged and the release is out.']);
  });

  it('says nothing for signs alone', () => {
    expect(said('---\n\n**\n\n🎉\n\n$$\nx^2. Und\n$$\n<!-- Nicht sprechen. -->')).toEqual([]);
  });

  it('pauses longer after a heading and an item than inside a paragraph', () => {
    const pauses = pieces('# Kopf\n\nEins. Zwei.\n\n- Punkt', true).map((piece) => piece.pause);
    expect(pauses[0]).toBeGreaterThan(pauses[2]!);
    expect(pauses[3]).toBeGreaterThan(pauses[1]!);
  });
});

describe('an answer that is still written', () => {
  const steps = Array.from({ length: GERMAN.length + 1 }, (_one, length) => pieces(GERMAN.slice(0, length), false).map((piece) => piece.text));

  it('never takes back or changes a sentence it gave, wherever the stream is cut', () => {
    const whole = said(GERMAN);
    steps.forEach((pieces) => expect(pieces).toEqual(whole.slice(0, pieces.length)));
  });

  it('gives a sentence as soon as the next word begins, not at the end of the paragraph', () => {
    expect(pieces('Der erste Satz ist fertig. D', false).map((piece) => piece.text)).toEqual(['Der erste Satz ist fertig.']);
    expect(pieces('Der erste Satz ist fertig.', false)).toEqual([]);
    expect(pieces('Ich sehe nach.\n\n', false)).toHaveLength(1);
  });

  it('keeps an abbreviation, a number and a link in one sentence', () => {
    expect(sentencesOf('Dr. Muster kam am 24. Dezember um 3.30 Uhr usw. und ging. Dann [siehe hier. Dort](https://x.de/a) weiter! Ende').whole).toEqual([
      'Dr. Muster kam am 24. Dezember um 3.30 Uhr usw. und ging.',
      'Dann [siehe hier. Dort](https://x.de/a) weiter!',
    ]);
  });
});
