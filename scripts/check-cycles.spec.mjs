import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runtimeGraph } from './check-cycles-core.mjs';
import { chainOf, compareWithBaseline, rings } from './check-cycles-rings.mjs';

let root;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'check-cycles-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Writes the files of a fixture tree under the temp root and returns their repo-relative names. */
function tree(files) {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }
  return Object.keys(files);
}

const graphOf = (files, paths) => runtimeGraph({ rootDir: root, files: tree(files), paths });
const ringsOf = (files, paths) => rings(graphOf(files, paths));

describe('check-cycles: the graph (D-198)', () => {
  it('finds two files that import each other, whether named relative or absolute', () => {
    const files = { 'a.ts': "import { b } from './b';\nexport const a = () => b;\n", 'b.ts': "import { a } from './a';\nexport const b = () => a;\n" };
    expect(ringsOf(files)).toEqual([['a.ts', 'b.ts']]);
    const absolute = runtimeGraph({ rootDir: root, files: [path.join(root, 'a.ts')] });
    expect(absolute.get('a.ts')).toEqual([]); // b.ts is not in the set: no edge out of it
    const both = runtimeGraph({ rootDir: root, files: ['a.ts', path.join(root, 'b.ts')] });
    expect(both.get('a.ts')).toEqual(['b.ts']);
    expect(both.get('b.ts')).toEqual(['a.ts']);
  });

  it('keys nested files repo-relative with `/` and follows `..` imports', () => {
    const graph = graphOf({ 'x/one.ts': "import { two } from '../y/two';\nexport const one = two;\n", 'y/two.ts': 'export const two = 2;\n' });
    expect(graph.get('x/one.ts')).toEqual(['y/two.ts']);
  });

  it('does not count `import type` of a class, nor names marked `type` one by one', () => {
    const files = {
      'host.ts': "import type { Announcer } from './announcer';\nimport { type Other } from './other';\nexport class Host { constructor(readonly a: Announcer, readonly o: Other) {} }\n",
      'announcer.ts': "import { Host } from './host';\nexport class Announcer { host?: Host; }\n",
      'other.ts': "import { Host } from './host';\nexport class Other { host?: Host; }\n",
    };
    expect(graphOf(files).get('host.ts')).toEqual([]);
    expect(ringsOf(files)).toEqual([]);
  });

  it('still counts an import whose names are interfaces only as no edge, and a class as one', () => {
    const files = { 'use.ts': "import { Shape } from './shape';\nimport { Klass } from './klass';\nexport const k = new Klass();\nexport type S = Shape;\n", 'shape.ts': 'export interface Shape { x: number }\n', 'klass.ts': 'export class Klass {}\n' };
    expect(graphOf(files).get('use.ts')).toEqual(['klass.ts']);
  });

  it('keeps a value re-export when an `export type … from` of the same file follows', () => {
    const files = {
      'index.ts': "export { proposals } from './proposals';\nexport type { Proposal } from './proposals';\n",
      'proposals.ts': "import { proposals as again } from './index';\nexport interface Proposal { id: string }\nexport const proposals = (): unknown => again;\n",
    };
    expect(graphOf(files).get('index.ts')).toEqual(['proposals.ts']);
    expect(ringsOf(files)).toEqual([['index.ts', 'proposals.ts']]);
  });

  it('does not count a barrel that re-exports types only', () => {
    const files = { 'index.ts': "export type { T } from './t';\nexport { type U } from './t';\n", 't.ts': "import './index';\nexport type T = string;\nexport type U = number;\n" };
    expect(graphOf(files).get('index.ts')).toEqual([]);
  });

  it('counts `require()` at load time and `import x = require()`, not one inside a function', () => {
    const files = {
      'loader.ts': "declare const require: (s: string) => unknown;\nconst eager = require('./eager');\nexport function later(): unknown { return require('./lazy'); }\nexport { eager };\n",
      'eager.ts': "import './loader';\nexport const e = 1;\n",
      'lazy.ts': "import './loader';\nexport const l = 1;\n",
      'equals.ts': "import mod = require('./eager');\nexport const m = mod;\n",
    };
    const graph = graphOf(files);
    expect(graph.get('loader.ts')).toEqual(['eager.ts']);
    expect(graph.get('equals.ts')).toEqual(['eager.ts']);
    expect(rings(graph)).toEqual([['eager.ts', 'loader.ts']]);
  });

  it('does not count a dynamic `import()`: it runs after the importer has loaded', () => {
    const files = { 'page.ts': "export const open = () => import('./lazy-page');\n", 'lazy-page.ts': "import { open } from './page';\nexport const again = open;\n" };
    expect(graphOf(files).get('page.ts')).toEqual([]);
    expect(ringsOf(files)).toEqual([]);
  });

  it('resolves the tsconfig path aliases', () => {
    const files = { 'libs/ui/src/button.ts': "import { app } from '../../../app';\nexport const button = () => app;\n", 'app.ts': "import { button } from '@ui/button';\nexport const app = () => button;\n" };
    expect(ringsOf(files, { '@ui/*': ['./libs/ui/src/*'] })).toEqual([['app.ts', 'libs/ui/src/button.ts']]);
  });
});

describe('check-cycles: rings and the baseline', () => {
  const graph = new Map([
    ['a', ['b']],
    ['b', ['c']],
    ['c', ['a', 'd']],
    ['d', []],
    ['e', ['e']],
  ]);

  it('finds each ring once, sorted, a self-import included, and a shortest chain through it', () => {
    expect(rings(graph)).toEqual([['a', 'b', 'c'], ['e']]);
    expect(chainOf(graph, ['a', 'b', 'c'])).toEqual(['a', 'b', 'c', 'a']);
  });

  it('passes held and shrunken rings, fails a new or grown ring, and names a stale baseline', () => {
    expect(compareWithBaseline([['a', 'b']], [['a', 'b', 'c']])).toEqual({ grown: [], stale: [['a', 'b', 'c']] });
    expect(compareWithBaseline([['a', 'b', 'c']], [['a', 'b', 'c']])).toEqual({ grown: [], stale: [] });
    expect(compareWithBaseline([['a', 'b', 'c', 'd']], [['a', 'b', 'c']]).grown).toEqual([['a', 'b', 'c', 'd']]);
    expect(compareWithBaseline([['x', 'y']], [['a', 'b']])).toEqual({ grown: [['x', 'y']], stale: [['a', 'b']] });
  });

  it('walks a long chain without overflowing the stack', () => {
    const long = new Map(Array.from({ length: 20000 }, (_, i) => [`f${i}`, [`f${(i + 1) % 20000}`]]));
    expect(rings(long)[0]).toHaveLength(20000);
  });
});
