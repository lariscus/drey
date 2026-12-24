import { describe, expect, it } from 'vitest';
import { tarEntries } from '../tar-entries.mjs';
import { tarOf } from './tar-write.mjs';

const read = (archive) => [...tarEntries(archive)].map(({ name, data }) => [name, data.toString('utf8')]);

describe('the archive of a kit', () => {
  it('gives back the files, also an empty one, one of a whole block and one with a long path', () => {
    const long = `kit/${'folder/'.repeat(20)}file-${'x'.repeat(60)}.js`;
    const files = [['a.txt', 'one'], ['empty', ''], ['block', 'b'.repeat(512)], [long, 'ä']];
    expect(read(tarOf(files.map(([name, text]) => ({ name, data: Buffer.from(text) }))))).toEqual(files);
  });

  it('refuses a path the format cannot hold instead of cutting it', () => {
    expect(() => tarOf([{ name: `${'x'.repeat(101)}`, data: Buffer.alloc(0) }])).toThrow('too long for the archive');
  });
});
