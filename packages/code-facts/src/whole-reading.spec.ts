import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { compareTrees } from './compare';
import { ImportPaths } from './import-paths';
import { changeWith, factsWith, TINY } from './tiny-tree.fake';

const STORE = 'packages/core/src/notes/store.ts';
const FROM = 'packages/core/src/words/more.ts';
const TO_VIEW = { from: 'packages/core', to: 'packages/view', runtime: true };
const LIST = '../../../view/src/list/list';
const can = (ability: string) => ({ abilities: [{ file: FROM, ability }] });

describe('a reading that says nothing changed has read all of it', () => {
  it.each([
    ['a name for a folder in the settings of a folder', { 'app/tsconfig.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@words/*": ["../packages/core/src/words/*"] } } }', 'app/more.ts': "import { upper } from '@words/text';\nexport const a = upper('x');\n" }, { regionEdges: [{ from: 'app', to: 'packages/core/words' }] }],
    ['settings that stand on others', { 'app/tsconfig.json': '{ "extends": "../conf/tsconfig.names" }', 'conf/tsconfig.names.json': '{ "compilerOptions": { "paths": { "@words/*": ["../packages/core/src/words/*"] } } }', 'app/more.ts': "import { upper } from '@words/text';\nexport const a = upper('x');\n" }, { regionEdges: [{ from: 'app', to: 'packages/core/words' }] }],
    ['an own package whose manifest names its build', { 'packages/view/package.json': '{ "name": "@tiny/view", "exports": { "./list": { "types": "./dist/list/list.d.ts", "default": "./dist/list/list.js" } } }', [FROM]: "import { List } from '@tiny/view/list';\nexport const a = (): unknown => List;\n" }, { partEdges: [TO_VIEW] }],
    ['a file ending in .mts', { 'packages/core/src/words/more.mts': 'export class More {}\n' }, { added: [{ name: 'More', kind: 'class' }] }],
    ['a file ending in .js', { 'packages/core/src/words/more.js': "import { List } from '../../../view/src/list/list';\nexport class More { list = new List(); }\n" }, { added: [{ name: 'More' }], partEdges: [TO_VIEW] }],
    ['the parent of a class', { [FROM]: `import { List } from '${LIST}';\nexport const a = 1;\nexport class More extends List {}\n` }, { partEdges: [TO_VIEW] }],
    ['a re-export', { [FROM]: `export { List } from '${LIST}';\n` }, { partEdges: [TO_VIEW] }],
    ['a re-export of everything', { [FROM]: `export * from '${LIST}';\n` }, { partEdges: [TO_VIEW] }],
    ['an import for its effect', { [FROM]: `import '${LIST}';\n` }, { partEdges: [TO_VIEW] }],
    ['an import at run time', { [FROM]: `export const a = async (): Promise<void> => void (await import('${LIST}'));\n` }, { partEdges: [TO_VIEW] }],
    ['a class exported apart', { [FROM]: 'class More {}\nexport { More };\n' }, { added: [{ name: 'More', kind: 'class' }] }],
    ['a name taken out of its module', { [FROM]: "import { request } from 'node:https';\nexport const a = (): unknown => request('x');\n" }, can('http')],
    ['a name that is handed on', { [FROM]: "import { execFile } from 'node:child_process';\nimport { promisify } from 'node:util';\nexport const run = promisify(execFile);\n" }, can('process')],
    ['a name taken under another one', { [FROM]: "import { spawn as start } from 'child_process';\nexport const a = (): unknown => start('x');\n" }, can('process')],
  ])('sees %s', (_what, files, change) => {
    expect(changeWith(files)).toMatchObject(change);
  });

  it.each([
    ['an import that leads nowhere', { [FROM]: "import { a } from './generated';\nexport const b = a;\n" }, { imports: [{ file: FROM, name: './generated', to: 'packages/core/src/words/generated' }], files: [] }],
    ['changed code it does not read', {}, { files: ['main.py', 'scripts/release.mjs', 'packages/core/testing/bench.ts'].sort() }],
    ['a changed file with a mistake in it', { [FROM]: 'export class More { go(: void {{{\n' }, { files: [FROM] }],
  ])('says so of %s', (_what, files, unread) => {
    const paths = 'files' in unread && unread.files.length === 3 ? [...unread.files, 'README.md', 'packages/core/src/a.spec.ts'] : [];
    expect(changeWith(files, { paths }).unread).toMatchObject(unread);
  });

  it.each([
    ['a test', './fixtures/net', 'packages/core/src/words/fixtures/net.ts', {}],
    ['a file named as one', './net.test', 'packages/core/src/words/net.test.ts', {}],
    ['a build', '../dist/net', 'packages/core/src/dist/net.js', {}],
    ['a script, by a name for its folder', '@tools/net', 'tools/net.mjs', { 'tsconfig.json': '{ "compilerOptions": { "paths": { "@tools/*": ["tools/*"] } } }' }],
    ['a script, by its package', '@my/net', 'tools/w/main.mjs', { 'tools/w/package.json': '{ "name": "@my/net", "main": "main.mjs" }' }],
    ['a script, by a name of the manifest', '#net', 'tools/net.mjs', { 'packages/core/package.json': '{ "name": "@tiny/core" }', 'package.json': '{ "imports": { "#net": "./tools/net.mjs" } }' }],
  ])('names %s the product imports', (_what, name, to, more) => {
    const from = name.startsWith('#') ? 'app/net.ts' : FROM;
    const { unread } = changeWith({ ...more, [from]: `import { go } from '${name}';\nexport const a = go;\n`, [to]: 'export const go = 1;\n' }, { paths: [to] });
    expect(unread).toMatchObject({ imports: [{ file: from, name, to }], files: [to] });
  });

  it('names code whose place or name keeps it from being read', () => {
    const paths = ['node_modules/evil/test/index.js', 'packages/core/src/dist/new.ts', 'packages/core/src/words/net.TS', 'app/a > b.ts'];
    const { unread, files } = changeWith(Object.fromEntries(paths.map((file) => [file, 'export const a = fetch("x");\n'])), { paths });
    expect([unread.files, files]).toEqual([[...paths].sort(), []]);
  });

  it('tells a gap the file had before from a new one', () => {
    const file = 'app/load.ts';
    const had = "export const load = (name: string): unknown => import(name);\nimport './generated';\n";
    const change = (now: string) => compareTrees(factsWith({ [file]: had }), factsWith({ [file]: now }), { renames: [], paths: [file] }).change.unread;
    const [computed, lost] = [{ file, name: 'name', to: '', computed: true }, { file, name: './generated', to: 'app/generated' }];
    expect(change(`${had}export const a = 1;\n`)).toMatchObject({ files: [], imports: [], known: [computed, lost] });
    expect(change(`${had}export const again = (name: string): unknown => import(name);\n`)).toMatchObject({ imports: [computed], known: [computed, lost] });
    expect(change(`${had}export const other = (at: string): unknown => import(at);\n`)).toMatchObject({ imports: [{ name: 'at' }] });
    expect(change(`${had}export class {{{\n`).files).toEqual([file]);
  });

  it('reads what a constant names, a program that is started, and names a loader that is handed on', () => {
    const to = 'tools/net.mjs';
    const change = (text: string) => changeWith({ [FROM]: text, 'packages/core/src/words/name.ts': "export const NAME = 'node:child_process';\n", [to]: '1;\n' });
    for (const text of ["const n = 'child_process';\nvoid import(n);\n", "import { NAME } from './name';\nvoid import(NAME);\n", "module.require(`child_process`);\n", "createRequire(import.meta.url)('child_process');\n"]) {
      expect(change(text)).toMatchObject({ abilities: [{ file: FROM }], unread: { imports: [] } });
    }
    for (const [text, name] of [["const r = require;\nr('fs');\n", 'require'], ["export const r = createRequire(import.meta.url);\n", 'createRequire'], ["const r = module.require;\nr('fs');\n", 'module.require']] as const) {
      expect(change(text).unread.imports).toEqual([{ file: FROM, name, to: '', computed: true }]);
    }
    expect(change("if (typeof require === 'function' && require.main === module) {}\n").unread.imports).toEqual([]);
    for (const text of ["new Worker('./tools/net.mjs');\n", "fork('tools/net.mjs');\n", "new URL('../../../../tools/net.mjs', import.meta.url);\n"]) {
      expect(change(text).unread.imports).toMatchObject([{ file: FROM, to }]);
    }
  });

  it('tells a changed file of the loader it uses', () => {
    const loader = { 'app/load.ts': 'export const load = (name: string): unknown => import(name);\n' };
    const { change } = compareTrees(factsWith(loader), factsWith({ ...loader, 'app/use.ts': "import { load } from './load';\nvoid load('child_process');\n" }), { renames: [], paths: ['app/use.ts'] });
    expect(change.unread).toMatchObject({ imports: [], known: [{ file: 'app/load.ts', name: 'name' }] });
  });

  it('follows settings that name themselves once', () => {
    const read = vi.fn(ts.parseConfigFileTextToJson);
    const itself = JSON.stringify({ extends: Array(5).fill('./tsconfig.json'), compilerOptions: { baseUrl: '.' } });
    const paths = new ImportPaths({ ...ts, parseConfigFileTextToJson: read }, new Map([['app/tsconfig.json', itself]]));
    expect([read.mock.calls.length, paths.placesOf('words/text', 'app/main.ts').places]).toEqual([1, ['app/words/text']]);
  });

  it('compares a class with members every object has', () => {
    const [shape] = changeWith({ [STORE]: TINY[STORE]!.replace('private hidden', 'toString(): string { return ""; } hasOwnProperty(): boolean { return true; } private hidden') }).shapes;
    expect(shape).toMatchObject({ name: 'FileStore', added: ['toString', 'hasOwnProperty'] });
  });
});
