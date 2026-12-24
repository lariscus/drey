import { describe, expect, it } from 'vitest';
import { filesIn, textOf } from './files';
import { rows } from './lists';

describe('who reads the code tokens (req-976)', () => {
  it('lets only code highlighting read --code-*: notes, callouts, chat marks and diffs have values of their own', () => {
    const readers = filesIn(['src', 'libs', 'apps', 'plugins', 'packages', 'shared'], /\.(css|ts|html)$/).filter((file) => textOf(file).includes('--code-'));
    expect(readers.filter((file) => !rows('codeTokenReaders').includes(file))).toEqual([]);
  });
});
