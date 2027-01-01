import { describe, expect, it } from 'vitest';
import { licenceTextsOf } from './licence-texts';

describe('licenceTextsOf', () => {
  it('takes any other file as one entry with its path, also one with such a line in it', () => {
    expect(licenceTextsOf('bin/dk-license.txt', 'MIT License\n')).toEqual([{ name: 'bin/dk-license.txt', license: '', text: 'MIT License' }]);
    const own = `Title\n${'='.repeat(80)}\nbody`;
    expect(licenceTextsOf('LICENSE', own)).toEqual([{ name: 'LICENSE', license: '', text: own }]);
  });
});
