import { describe, expect, it } from 'vitest';
import { compareTrees } from './compare';
import { changeWith, factsWith, TINY } from './tiny-tree.fake';

const STORE = 'packages/core/src/notes/store.ts';
const LIST = 'packages/view/src/list/list.ts';
const NO_GIT = { renames: [], paths: [] };
const ACCESS = 'packages/core/src/access/access.ts';

describe('what changed between two trees', () => {
  it('finds nothing where only a body, a comment or a private member changed', () => {
    const change = changeWith({ [STORE]: `// new words\n${TINY[STORE]?.replace('return name;', 'return name.trim();').replace('hidden()', 'other()')}` });
    expect({ ...change, files: [] }).toEqual({ ...changeWith({}), files: [] });
    expect(change.files).toEqual([STORE]);
  });

  it('names a new part, a new region and a part that is gone', () => {
    const change = changeWith({ 'packages/mail/src/send/send.ts': 'export const a = 1;\n', 'packages/core/src/mail/mail.ts': 'export const b = 1;\n', 'app/main.ts': null });
    expect(change.newParts).toEqual(['packages/mail']);
    expect(change.goneParts).toEqual(['app']);
    expect(change.newRegions).toEqual([
      { part: 'packages/core', region: 'packages/core/mail' },
      { part: 'packages/mail', region: 'packages/mail/send' },
    ]);
  });

  it('tells an edge at run time from one in types, and says who used the target before', () => {
    const runs = `${TINY[STORE]}export const make = (): unknown => new List(new FileStore());\n`;
    expect(changeWith({ [STORE]: `import { List } from '../../../view/src/list/list';\n${runs}` }).partEdges).toEqual([
      { part: 'packages/core', from: 'packages/core', to: 'packages/view', runtime: true, at: `${STORE} > ${LIST} [List]`, uses: [`${STORE} > ${LIST}`], others: 1 },
    ]);
    const typed = changeWith({ [STORE]: `import type { List } from '../../../view/src/list/list';\n${TINY[STORE]}export type Made = List;\n` });
    expect(typed.partEdges).toMatchObject([{ from: 'packages/core', to: 'packages/view', runtime: false }]);
  });

  it('takes a field or a method that is reached through a value for a use in types', () => {
    const row = 'export interface Row { readonly id: string }\nexport class Rows { static first(): Row { return { id: "a" }; } all(): string { return ""; } }\n';
    const uses = (line: string): unknown => changeWith({ 'packages/view/src/list/row.ts': row, 'packages/core/src/notes/use.ts': `${line}\n` }).partEdges.map(({ runtime }) => runtime);
    expect(uses("import type { Row, Rows } from '../../../view/src/list/row';\nexport const f = ({ id }: Row, row: Row, rows: Rows): string => id + row.id + rows.all();")).toEqual([false]);
    expect(uses("import { Rows } from '../../../view/src/list/row';\nexport const f = (): string => Rows.first().id;")).toEqual([true]);
  });

  it('counts the first use at run time of a part that was known in types only', () => {
    const change = changeWith({ [LIST]: `import { FileStore } from '@core/notes/store';\n${TINY[LIST]}export const store = new FileStore();\n` });
    expect(change.partEdges).toMatchObject([{ from: 'packages/view', to: 'packages/core', runtime: true }]);
  });

  it('follows an import of the folder a file lies in, or of the one above', () => {
    const files = { 'packages/core/src/words/index.ts': "export { upper } from './text';\n", 'packages/core/src/words/deep/loud.ts': "import { upper } from '..';\nexport const loud = (text: string): string => upper(text);\n", 'packages/core/src/words/near.ts': "import { upper } from '.';\nexport const near = upper('');\n" };
    expect(changeWith(files).unread.imports).toEqual([]);
  });

  it('finds a new edge between two folders of one part', () => {
    const change = changeWith({ [STORE]: `import { upper } from '../words/text';\n${TINY[STORE]?.replace('return name;', 'return upper(name);')}` });
    expect(change.partEdges).toEqual([]);
    expect(change.regionEdges).toMatchObject([{ part: 'packages/core', from: 'packages/core/notes', to: 'packages/core/words', runtime: true, others: 0 }]);
    expect(change.regionEdges[0]?.uses).toEqual([`${STORE} > packages/core/src/words/text.ts`]);
  });

  it('says of an interface what is gone, what changed and who uses it', () => {
    const [shape] = changeWith({ [STORE]: TINY[STORE]!.replace('interface Store { read(name: string): string; }', 'interface Store { read(name: string, line: number): string; list(): string[]; }') }).shapes;
    expect(shape).toMatchObject({ name: 'Store', kind: 'interface', added: ['list'], removed: [], parts: ['packages/view'] });
    expect(shape?.changed).toMatchObject([{ name: 'read', compatible: false }]);
  });

  it('takes an optional parameter at the end for growth', () => {
    const [shape] = changeWith({ [STORE]: TINY[STORE]!.replace('interface Store { read(name: string): string; }', 'interface Store { read(name: string, line?: number): string; }') }).shapes;
    expect(shape?.changed).toMatchObject([{ name: 'read', compatible: true }]);
  });

  it('names new and gone classes, and none that only moved', () => {
    const [store = '', file = ''] = (TINY[STORE] ?? '').split('\n');
    const moved = changeWith({ [STORE]: `${store}\n`, 'packages/core/src/notes/file-store.ts': `import type { Store } from './store';\n${file}\n`, 'app/main.ts': TINY['app/main.ts']!.replace('notes/store', 'notes/file-store') });
    expect([moved.added, moved.gone]).toEqual([[], []]);
    const change = changeWith({ [LIST]: 'export class Table {}\n', 'app/main.ts': 'export const list = 1;\n' });
    expect(change.added).toEqual([{ file: LIST, name: 'Table', kind: 'class', parts: [] }]);
    expect(change.gone).toEqual([{ file: LIST, name: 'List', kind: 'class', parts: ['app'] }]);
  });

  it('takes a renamed file for the same one', () => {
    const now = 'packages/core/src/words/letters.ts';
    const change = changeWith({ 'packages/core/src/words/text.ts': null, [now]: TINY['packages/core/src/words/text.ts']! }, { renames: [['packages/core/src/words/text.ts', now]] });
    expect([change.added, change.gone, change.shapes, change.newRegions]).toEqual([[], [], [], []]);
  });

  it.each([
    ['fetch', 'export const a = () => fetch("x");'],
    ['http', "import http from 'node:http';\nexport const a = () => http.request('x');"],
    ['socket', "import net from 'node:net';\nexport const a = () => net.connect(1);"],
    ['listen', "import http from 'node:http';\nexport const a = () => http.createServer();"],
    ['browser', "import { shell } from 'electron';\nexport const a = () => shell.openExternal('x');"],
    ['process', "import { spawn } from 'node:child_process';\nexport const a = () => spawn('x');"],
    ['watch', "import { watch } from 'node:fs';\nexport const a = () => watch('x');"],
    ['write', "import { promises as fs } from 'node:fs';\nexport const a = () => fs.writeFile('x', 'y');"],
  ])('sees that a folder can now do more: %s', (ability, text) => {
    const file = 'packages/core/src/words/more.ts';
    expect(changeWith({ [file]: text }).abilities).toEqual([{ file, ability, first: true }]);
  });

  it('knows an ability its folder already had', () => {
    const had = { 'packages/core/src/words/more.ts': 'export const a = () => fetch("x");' };
    const { change } = compareTrees(factsWith(had), factsWith({ ...had, 'packages/core/src/words/again.ts': 'export const b = () => fetch("y");' }), NO_GIT);
    expect(change.abilities).toEqual([{ file: 'packages/core/src/words/again.ts', ability: 'fetch', first: false }]);
  });

  it('sees an ability move into a folder that had none, and no news in a folder with another name', () => {
    const [text, from] = ['export const a = () => fetch("x");', 'packages/core/src/words/more.ts'];
    const moved = (to: string, before: Readonly<Record<string, string>>): unknown => {
      const { [from]: _gone, ...rest } = before;
      return compareTrees(factsWith(before), factsWith({ ...rest, 'packages/core/src/words/text.ts': null, [to]: text }), { renames: [[from, to]], paths: [from, to] }).change.abilities;
    };
    expect(moved('packages/core/src/notes/more.ts', { [from]: text })).toEqual([{ file: 'packages/core/src/notes/more.ts', ability: 'fetch', first: true }]);
    expect(moved('packages/core/src/letters/more.ts', { [from]: text })).toEqual([]);
  });

  it('names a package that is only removed, not one that moves to another manifest', () => {
    const whole = '{ "name": "tiny", "devDependencies": { "check": "1.0.0" } }';
    expect(changeWith({ 'package.json': whole })).toMatchObject({ packages: [], packagesGone: [{ name: 'left', dev: false, in: 'package.json' }] });
    expect(changeWith({ 'package.json': whole, 'packages/core/package.json': '{ "name": "@tiny/core", "dependencies": { "left": "1.0.0" } }' }).packagesGone).toEqual([]);
  });

  it('names new packages, and one that is needed at run time now', () => {
    const change = changeWith({ 'package.json': '{ "dependencies": { "left": "2.0.0", "check": "1.0.0" }, "devDependencies": { "lint": "1.0.0" } }' });
    expect(change.packages.map(({ name, dev }) => [name, dev]).sort()).toEqual([['check', false], ['lint', true]]);
  });

  it('reads keys and places out of a format description', () => {
    const change = changeWith({ 'specs/note-schema.md': '```yaml\ntitle: a\ncolour: b\n```\n\nThey lie in `notes/` and `notes/old/`.\n' });
    expect(change.formats).toEqual([{ file: 'specs/note-schema.md', keysNew: ['colour'], keysGone: ['topic'], placesNew: ['notes/old/'] }]);
  });

  it('tells a new decision, a changed status and a changed text apart', () => {
    const file = 'docs/adr/0001-files.md';
    const text = TINY[file]!;
    expect(changeWith({ 'docs/adr/0002-more.md': text }).decisions).toEqual([{ file: 'docs/adr/0002-more.md', what: 'new', before: '', after: 'Accepted' }]);
    expect(changeWith({ [file]: text.replace('Accepted', 'Superseded') }).decisions).toMatchObject([{ what: 'status', before: 'Accepted', after: 'Superseded' }]);
    expect(changeWith({ [file]: text.replace('Files.\n\n##', 'Folders.\n\n##') }).decisions).toMatchObject([{ what: 'text' }]);
    expect(changeWith({ [file]: text.replace('None.', 'Some.') }).decisions).toEqual([]);
  });

  it('sees the fixed rules change, and not the text beside them', () => {
    expect(changeWith({ 'CLAUDE.md': TINY['CLAUDE.md']!.replace('Text.', 'Words.') }).invariants).toBe(false);
    expect(changeWith({ 'CLAUDE.md': TINY['CLAUDE.md']!.replace('No server.', 'One server.') }).invariants).toBe(true);
    const change = changeWith({ 'scripts/cycles-baseline.json': '[["a", "b"], ["c", "d"]]', 'eslint.config.mjs': 'export default [1];\n' });
    expect([change.cycles, change.ruleFiles]).toEqual([2, ['eslint.config.mjs']]);
  });

  it('measures a change by the parts named before it, not by those it names', () => {
    const file = 'docs/architecture/parts-of-code.yaml';
    const parts = 'parts:\n  notes: packages/core/src/notes\nguards:\n  - packages/core/src/words\n';
    const words = { 'packages/core/src/words/text.ts': `import { FileStore } from '../notes/store';\n${TINY['packages/core/src/words/text.ts']}export const s = new FileStore();\n` };
    const { change, places } = compareTrees(factsWith({ [file]: parts }), factsWith({ [file]: 'parts: {}\n', ...words }), NO_GIT);
    expect(change.partEdges).toMatchObject([{ from: 'packages/core', to: 'notes' }]);
    expect(change.partsFile).toBe(true);
    expect(places['packages/core/src/words/text.ts']).toEqual({ part: 'packages/core', region: 'packages/core/words', guard: true });
  });

  it('tells a file of the parts that only follows the code from one that takes a border away', () => {
    const file = 'docs/architecture/parts-of-code.yaml';
    const parts = 'parts:\n  notes: packages/core/src/notes\n  words: packages/core/src/words\nguards:\n  - packages/core/src/access\n';
    const follows = (text: string): boolean => compareTrees(factsWith({ [file]: parts }), factsWith({ [file]: text }), NO_GIT).change.partsFollow === true;
    expect(follows(parts.replace('  notes:', '  the notes:'))).toBe(true);
    expect(follows(parts.replace('packages/core/src/words', 'packages/core/src/words/text.ts').replace('  words:', '  view: packages/view\n  words:'))).toBe(true);
    expect(follows(`${parts}  - packages/core/src/notes\n`)).toBe(true);
    expect(follows(parts.replace('  notes: packages/core/src/notes\n  words: packages/core/src/words', '  notes: [packages/core/src/notes, packages/core/src/words]'))).toBe(false);
    expect(follows(parts.replace('packages/core/src/access', 'packages/core/src/words'))).toBe(false);
    expect(follows('parts: [no, names]\n')).toBe(false);
  });

  it('puts a new file no part named before into the part the change gives it, and knows what a part is called now', () => {
    const file = 'docs/architecture/parts-of-code.yaml';
    const added = { 'packages/core/src/log/log.ts': 'export const log = 1;\n' };
    const { change, called } = compareTrees(factsWith({ [file]: 'parts:\n  notes: packages/core/src/notes\n' }), factsWith({ [file]: 'parts:\n  stored notes: packages/core/src/notes\n  shown log: packages/core/src/log\n', ...added }), NO_GIT);
    expect([change.newParts, called]).toEqual([['shown log'], { notes: 'stored notes' }]);
  });

  it('knows a type that only holds values from one whose members can be called', () => {
    const code = `export interface Row { readonly id: string; readonly at?: Date | undefined; readonly rows: readonly Row[]; readonly by: Record<string, { readonly n: number }> }
export type Answer = 'yes' | { readonly why: string };
export type Channels = { today: { payload: undefined; result: Row } };
export interface Store { read(id: string): Row }
export interface Hooks { readonly row: Row; readonly on: { readonly done: () => void } }
export type Run = (row: Row) => void;
export type Many = readonly Store[];
export type Any = Partial<Hooks>;
`;
    const { declarations } = factsWith({ 'app/types.ts': code });
    const data = Object.entries(declarations).filter(([key, { isData }]) => key.startsWith('app/types.ts') && isData === true).map(([key]) => key.split('::')[1]);
    expect(data.sort()).toEqual(['Answer', 'Channels', 'Row']);
  });

  it('knows a guard by its name where the project names none', () => {
    const { places } = compareTrees(factsWith(), factsWith({ [ACCESS]: 'export function mayRead(name: string, who: string): boolean { return name !== who; }\n' }), NO_GIT);
    expect(places[ACCESS]).toMatchObject({ guard: true });
  });
});

describe('a tree is read and never followed', () => {
  it('takes no import path out of the tree and no file that lies only on the disk', () => {
    const facts = factsWith({
      'tsconfig.json': '{ "extends": "../../outside.json", "compilerOptions": { "plugins": [{ "name": "evil" }], "paths": { "@out/*": ["../../../*"], "@abs/*": ["C:/Windows/*"], "@core/*": ["packages/core/src/*"] } } }',
      'app/main.ts': "import { x } from '@out/package.json';\nimport { y } from 'C:/Windows/win.ini';\nimport { FileStore } from '@core/notes/store';\nexport const a = [x, y, new FileStore()];\n",
    });
    expect(Object.keys(facts.edges).filter((edge) => edge.startsWith('app/'))).toEqual([`app/main.ts>${STORE}`]);
  });

  it('reads a package of the tree from the tree, whatever is installed under its name', () => {
    const facts = factsWith({ 'app/main.ts': "import { FileStore } from '@tiny/core/notes/store';\nexport const a = new FileStore();\n" });
    expect(facts.users[`${STORE}::FileStore`]).toEqual(['app/main.ts']);
  });
});
