import { expect, it } from 'vitest';
import { PartMap } from './part-map';
import { proposeParts } from './propose-parts';
import { factsWith } from './tiny-tree.fake';

it('proposes the folders as parts, a large one in pieces, and the file reads back', () => {
  const facts = factsWith();
  const many = Object.fromEntries(Array.from({ length: 260 }, (_, i) => [`packages/big/src/${i < 200 ? 'store' : 'rest'}/f${i}.ts`, '']));
  const text = proposeParts({ ...facts, files: { ...facts.files, ...many } });
  const map = new PartMap(text);
  expect(map.part('packages/big/src/store/f1.ts')).toBe('big/store');
  expect(map.part('packages/core/src/notes/store.ts')).toBe('core');
  expect(map.isGuard('packages/core/src/access/access.ts')).toBe(true);
  expect(map.isFormat('specs/note-schema.md')).toBe(true);
});

it('refuses a file that names no folders', () => {
  expect(() => new PartMap('parts: [a, b]')).toThrow('parts-of-code.yaml');
  expect(() => new PartMap('parts:\n  a: 3')).toThrow('parts.a');
});
