import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { ImportPaths } from './import-paths';
import { changeWith, TINY } from './tiny-tree.fake';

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
    ['an import that leads nowhere', { [FROM]: "import { a } from './generated';\nexport const b = a;\n" }, { imports: [`${FROM} > ./generated`], files: [] }],
    ['changed code it does not read', {}, { files: ['main.py', 'scripts/release.mjs', 'packages/core/testing/bench.ts'].sort() }],
    ['a changed file with a mistake in it', { [FROM]: 'export class More { go(: void {{{\n' }, { files: [FROM] }],
  ])('says so of %s', (_what, files, unread) => {
    const paths = 'files' in unread && unread.files.length === 3 ? [...unread.files, 'README.md', 'packages/core/src/a.spec.ts'] : [];
    expect(changeWith(files, { paths }).unread).toMatchObject(unread);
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
