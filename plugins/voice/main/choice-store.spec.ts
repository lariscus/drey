import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ChoiceStore } from './choice-store';

let root: string;
beforeEach(async () => void (root = await mkdtemp(path.join(tmpdir(), 'drey-choice-'))));
afterEach(() => rm(root, { recursive: true, force: true }));

it('writes one file for several who ask at once, and the last word counts', async () => {
  const store = new ChoiceStore(root);
  const texts = [...Array.from({ length: 20 }, () => 'the same'), 'another'];
  const file = path.join(root, 'voice', 'german.yaml');
  expect(new Set(await Promise.all(texts.map((text) => store.write('german.yaml', text))))).toEqual(new Set([file]));
  expect([await readFile(file, 'utf8'), await readdir(path.dirname(file))]).toEqual(['another', ['german.yaml']]);
});
