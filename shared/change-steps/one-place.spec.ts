import { describe, expect, it } from 'vitest';
import { shownChange, undoPlace } from './steps';

/** Numbers that are the same in every run. */
function dice(seed: number): (sides: number) => number {
  let state = seed;
  return (sides) => (state = (state * 48271) % 2147483647) % sides;
}

type Roll = ReturnType<typeof dice>;

/** Every word of a random note stands in it once, so a lost one is seen. */
function randomNote(roll: Roll): string {
  let word = 0;
  const words = (n: number): string => Array.from({ length: n }, () => `w${++word}`).join(' ');
  const some = (n: number, make: (i: number) => string): string => Array.from({ length: n }, (_, i) => make(i)).join('\n');
  const blocks = [
    () => some(1 + roll(3), () => `${words(2 + roll(3))}.`),
    () => `## ${words(2)}`,
    () => some(2 + roll(3), () => `- ${words(2)}`),
    () => some(2 + roll(3), (i) => `${i + 1}. ${words(2)}`),
    () => ['| A | B |', '| --- | --- |', some(2 + roll(3), () => `| ${words(1)} | ${words(2)} |`)].join('\n'),
  ];
  return `${Array.from({ length: 2 + roll(4) }, () => blocks[roll(blocks.length)]!()).join('\n\n')}\n`;
}

/** One to three changes at random lines; every word that comes in begins with `mark`. */
function typed(text: string, mark: string, roll: Roll): string {
  const lines = text.split('\n');
  for (let i = 0; i <= roll(3); i++) {
    const at = roll(lines.length);
    const line = lines[at] ?? '';
    const word = `${mark}${i}`;
    const row = line.startsWith('|');
    const changes = [
      () => lines.splice(at, 1, row ? line.replace(/ \|$/, ` ${word} |`) : line === '' ? word : `${line}, ${word}`),
      () => lines.splice(at, 1),
      () => lines.splice(at, 0, row ? `| ${word} | ${word}b |` : word),
      () => lines.splice(at, 0, '', word, ''),
      () => lines.splice(at, 1, line.replace(/w\d+/, word)),
      () => lines.splice(Math.max(0, lines.indexOf('')), lines.includes('') ? 1 : 0),
    ];
    changes[roll(changes.length)]!();
  }
  return lines.join('\n');
}

const wordsOf = (text: string): Set<string> => new Set(text.match(/\w*\d\w*/g));

describe('taking back one place', () => {
  it('never takes a line along that the neighbouring place would have brought back', () => {
    const before = 'Alpha one.\nAlpha two.\n\nBeta.\n';
    const now = 'Alpha one., mine\nAlpha two.\nBeta.\n';
    const change = { before, after: 'Alpha one.\nAlpha two.\nBeta.\n' };
    for (const place of shownChange(change, now).places) {
      expect(undoPlace(now, change, place.id)).toEqual({ kind: 'write', text: 'Alpha one., mine\nAlpha two.\n\nBeta.\n' });
    }
  });

  it('loses no word he typed, and none of before for good, without asking (random notes)', () => {
    const lost: string[] = [];
    let [places, asked] = [0, 0];
    for (let seed = 1; seed <= 1500; seed++) {
      const roll = dice(seed * 7919);
      const before = randomNote(roll);
      const after = typed(before, 'model', roll);
      const now = typed(after, 'mine', roll);
      const change = { before, after };
      for (const place of shownChange(change, now).places) {
        places++;
        const plan = undoPlace(now, change, place.id);
        if (plan.kind !== 'write') {
          asked++;
          continue;
        }
        const left = wordsOf(plan.text);
        // What stood there before may go as long as another place still brings it back; what he typed may not go at all.
        const back = wordsOf(shownChange(change, plan.text).places.map((one) => one.old).join(' '));
        const old = wordsOf(before);
        const gone = [...wordsOf(now)].filter((word) => !left.has(word) && (word.startsWith('mine') || (old.has(word) && !back.has(word))));
        if (gone.length > 0) {
          lost.push(JSON.stringify({ seed, before, after, now, text: plan.text, gone }));
        }
      }
    }
    expect(lost.slice(0, 3)).toEqual([]);
    expect(places).toBeGreaterThan(2000);
    // A question is the exception, not the way out.
    expect(asked / places).toBeLessThan(0.3);
  }, 60_000);
});
