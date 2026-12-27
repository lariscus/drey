import { expect, it } from 'vitest';
import { PART_BYTES, spokenParts } from './spoken-parts';

it.each([
  ['Kurz.', 40, ['Kurz.']],
  ['Eins ist da. Zwei ist da. Drei ist da.', 30, ['Eins ist da. Zwei ist da.', 'Drei ist da.']],
  ['eins, zwei, drei vier', 14, ['eins, zwei,', 'drei vier']],
  ['eins zwei drei', 9, ['eins zwei', 'drei']],
  ['äöüäöü', 5, ['äö', 'üä', 'öü']],
  ['🎉🎉', 5, ['🎉', '🎉']],
])('%s in parts of %i bytes', (text, limit, parts) => {
  expect(spokenParts(text, limit)).toEqual(parts);
});

it('no part is so long that the program ends it for its length', () => {
  const most = 2_048; // steps of the model for one text, `kFramesMost` of the program: 75 and 3 for each byte
  expect(75 + 3 * PART_BYTES).toBeLessThan(most);
  const long = 'Das ist ein langer Satz ohne Punkt und er geht immer weiter '.repeat(66).trim();
  expect(spokenParts(long).join(' ')).toBe(long);
  expect(Math.max(...spokenParts(long).map((part) => 75 + 3 * Buffer.byteLength(part)))).toBeLessThan(most);
});
