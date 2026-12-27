import { expect, it } from 'vitest';
import { spokenParts } from './spoken-parts';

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
