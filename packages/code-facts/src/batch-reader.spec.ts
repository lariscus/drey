import { describe, expect, it } from 'vitest';
import { readBatch } from './batch-reader';

const ID = 'a'.repeat(40);

describe('the files out of git', () => {
  it('reads names with blanks and contents with line ends', () => {
    const tree = readBatch(Buffer.from(`${ID} blob 4 a b.ts\nx\ny\n\n${ID} blob 0 c.ts\n\n`));
    expect([...tree.texts]).toEqual([['a b.ts', 'x\ny\n'], ['c.ts', '']]);
    expect(tree.ids.get('a b.ts')).toBe(ID);
  });

  it.each([[`${ID} missing\n`], [`${ID} blob 40 a.ts\nxy`]])('says that something is missing instead of leaving it out: %s', (printed) => {
    expect(() => readBatch(Buffer.from(printed))).toThrow(/git/);
  });
});
