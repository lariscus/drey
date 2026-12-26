import { describe, expect, it } from 'vitest';
import { errandNames } from './find';
import { errandAt, findErrands } from './in-text';
import { placeOf } from './place';

const NAMES = errandNames('Fennek', '');
const AT = { vaultId: 'v', path: 'a.md' };

describe('the place of an errand', () => {
  it('is found again after a change elsewhere', () => {
    const before = 'Eins\n\n!fennek such das';
    const place = placeOf(AT, findErrands(before, NAMES), 0);
    expect(errandAt(`Neu\n\n${before}`, NAMES, place)).toMatchObject({ lineNumber: 5, words: 'such das' });
  });

  it('is gone when the line says something else, and when it is no errand any more', () => {
    const place = placeOf(AT, findErrands('!fennek such das', NAMES), 0);
    expect(errandAt('!fennek such alles', NAMES, place)).toBeNull();
    expect(errandAt('x !fennek such das', NAMES, place)).toBeNull();
    expect(errandAt('> !fennek such das', NAMES, place)).toBeNull();
  });

  it('tells equal lines apart by their order, and gives up when their number changed', () => {
    const text = '- !fennek such das\n- !fennek such das';
    const place = placeOf(AT, findErrands(text, NAMES), 1);
    expect(place).toMatchObject({ nth: 1, of: 2 });
    expect(errandAt(text, NAMES, place)?.lineNumber).toBe(2);
    expect(errandAt(`${text}\n- !fennek such das`, NAMES, place)).toBeNull();
  });
});
