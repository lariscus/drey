import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import config from '../eslint.config.mjs';
import { withImporters } from './lint-changed.mjs';
import { groupsOf, homesOf, lintedFiles, partsOf, projectsOf } from './lint-plan.mjs';

const root = path.resolve(import.meta.dirname, '..');
const files = (count, name) => Array.from({ length: count }, (_, at) => `${name}/${at}.ts`);
const flat = (parts) => parts.flat().flatMap((group) => group.files);

describe('how the lint is divided', () => {
  it('a file goes to the first project that names it, one that none names to no project', () => {
    const homes = new Map([['a.ts', 'one.json'], ['b.ts', 'two.json'], ['c.ts', 'one.json']]);
    expect(groupsOf(['a.ts', 'b.ts', 'c.ts', 'd.ts'], homes)).toEqual([
      { project: 'one.json', files: ['a.ts', 'c.ts'] },
      { project: 'two.json', files: ['b.ts'] },
      { project: null, files: ['d.ts'] },
    ]);
  });

  it('divides a large project and puts small ones together, and loses and doubles no file', () => {
    const groups = [{ project: 'big', files: files(1000, 'big') }, { project: 'a', files: files(60, 'a') }, { project: 'b', files: files(40, 'b') }, { project: 'c', files: files(30, 'c') }];
    const parts = partsOf(groups, 400);
    expect(parts.map((part) => part.map((group) => group.project))).toEqual([['big'], ['big'], ['big'], ['a', 'b', 'c']]);
    expect(flat(parts)).toEqual(groups.flatMap((group) => group.files));
  });

  it('of this repository every file is in exactly one part', () => {
    const all = lintedFiles(root);
    const parts = partsOf(groupsOf(all, homesOf(ts, root, projectsOf(config))));
    expect(all.length).toBeGreaterThan(500);
    expect(flat(parts).sort()).toEqual(all);
    expect(parts.length).toBeGreaterThan(1);
  });

  it('the specs of the built app can be linted too: each has a project', () => {
    const homes = homesOf(ts, root, projectsOf(config));
    const specs = lintedFiles(root, ['e2e']);
    expect(specs.length).toBeGreaterThan(50);
    expect(specs.filter((file) => !homes.has(file))).toEqual([]);
  });

  it('a change that touches a promise takes its importers in, another change does not', () => {
    const importersOf = (file) => (file === 'a.ts' ? ['x.ts', 'b.ts'] : ['y.ts']);
    expect(withImporters(['a.ts', 'b.ts'], ['a.ts'], importersOf)).toEqual(['a.ts', 'b.ts', 'x.ts']);
  });
});
