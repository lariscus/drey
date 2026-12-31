import { describe, expect, it } from 'vitest';
import { readOfferedList } from './offered-list';

const entry = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'pictures', name: 'Pictures', description: 'View pictures', version: '0.2.0', requires: { sdk: '1.280' }, file: 'packages/pictures-0.2.0.zip', size: 2_000_000, sha256: 'a'.repeat(64), ...over,
});
const idsOf = (...plugins: unknown[]): string[] | undefined => readOfferedList({ format: 1, plugins })?.map(({ id }) => id);

describe('the list of the publisher', () => {
  it('is no list in another form', () => {
    for (const foreign of [null, 'text', [], {}, { format: 2, plugins: [entry()] }, { format: 1, plugins: { pictures: entry() } }]) {
      expect(readOfferedList(foreign), JSON.stringify(foreign)).toBeNull();
    }
  });

  it('leaves out an entry that is wrong and keeps the others in their order', () => {
    const wrong = [
      null, { id: '../crew' }, { id: 'conversation' }, { name: ' ' }, { version: 2 }, { description: undefined }, { requires: undefined }, { requires: { sdk: 'new' } },
      { file: '../pictures.zip' }, { file: 'packages/../../x.zip' }, { file: 'packages/a/b.zip' }, { file: 'packages/a.zip\nHEAD' }, { file: '--upload-pack=x.zip' }, { file: 'https://elsewhere.example/a.zip' },
      { size: 0 }, { size: 1.5 }, { size: '7' }, { size: 300 * 1024 * 1024 }, { sha256: 'A'.repeat(64) }, { sha256: 'a'.repeat(63) },
    ];
    for (const over of wrong) {
      expect(idsOf(over === null ? null : entry(over), entry({ id: 'larchitect' })), JSON.stringify(over)).toEqual(['larchitect']);
    }
    expect(idsOf(entry({ id: 'larchitect' }), entry(), entry({ version: '9.0.0' }))).toEqual(['larchitect', 'pictures']);
  });
});
