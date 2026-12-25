import { describe, expect, it } from 'vitest';
import { parseChange } from '../../../shared/architecture-change';
import { compareBuilt, type BuiltChange } from '../../../shared/architecture-change/built';
import type { ArchitectureRule } from '../../../shared/architecture-levels';
import { compareTrees } from './compare';
import { changeFactsOf } from './facts-for-change';
import { factsOf, factsWith } from './tiny-tree.fake';

type Files = Readonly<Record<string, string>>;
const PARTS = 'docs/architecture/parts-of-code.yaml';
const partsOf = (lines: string): Files => ({ [PARTS]: `parts:\n${lines}` });

function built(from: Files, to: Files, { lines = null, rules = [] }: { readonly lines?: readonly string[] | null; readonly rules?: readonly ArchitectureRule[] } = {}): BuiltChange {
  const [before, after] = [factsOf(from), factsOf(to)];
  const plan = lines === null ? null : parseChange(['### Architecture change', '- verdict: changes', '- why: x', '- asks: behaviour; missing: "Something is new about the parts here."', ...lines, '<!-- end of pages -->'].join('\n'));
  return compareBuilt(plan, compareTrees(before, after, { renames: [], paths: [] }), changeFactsOf(after, []), { base: changeFactsOf(before, []), rules, named: new Set() });
}
const said = ({ verdict, items }: BuiltChange): readonly string[] => [verdict, ...items.map(({ level, kind, name, label = name }) => `${level} ${kind} ${label}`)];

const APP: Files = { 'app/main.ts': 'export const main = 1;\n' };
const SERVER: Files = { 'server/serve.ts': 'export const serve = 1;\n' };
const PARTS_FILE = 'stop fixed-rule parts-of-code.yaml';

describe('what the file of the parts cannot hide', () => {
  it('is a new block under the name of a part that is there, or was', () => {
    const before = { ...APP, ...partsOf('  app: [app]\n') };
    expect(said(built(before, { ...APP, ...SERVER, ...partsOf('  app: [app, server]\n') }))).toEqual(['differs', 'stop new-part server', PARTS_FILE]);
    expect(said(built(before, { ...APP, ...SERVER, ...partsOf('  front: [app]\n  app: [server]\n') }))).toEqual(['differs', 'stop new-part app', PARTS_FILE]);
    expect(said(built(before, { ...APP, ...SERVER, ...partsOf('  front: [app, server]\n') }))).toEqual(['differs', 'stop new-part server', PARTS_FILE]);
    expect(said(built(before, { ...APP, ...SERVER, ...partsOf('  app: [app]\n  back: [server]\n') }))).toEqual(['differs', 'stop new-part back']);
  });

  it('is a new file in the folder of one part that goes to another one', () => {
    const before = { ...APP, 'app/notes/a.ts': 'export const a = 1;\n', ...partsOf('  notes: [app/notes]\n') };
    expect(said(built(before, { ...before, 'app/log.ts': 'export const log = 1;\n', ...partsOf('  notes: [app/notes, app/log.ts]\n') }))).toEqual(['differs', PARTS_FILE]);
  });

  it('is that it is gone, empty or cannot be read', () => {
    const before = { ...APP, ...partsOf('  app: [app]\n') };
    expect(said(built(before, APP))).toEqual(['differs', PARTS_FILE]);
    expect(said(built(before, { ...APP, [PARTS]: 'parts: [no, names]\n' }))).toEqual(['differs', PARTS_FILE]);
    expect(said(built(before, { ...APP, [PARTS]: '' }))).toEqual(['differs', PARTS_FILE]);
    expect(said(built(APP, { ...APP, [PARTS]: 'parts: [no, names]\n' }))).toEqual(['differs', PARTS_FILE]);
  });

  it('is that a rule over the levels names a part no more, or another one now', () => {
    const rule = (where: string): ArchitectureRule => ({ fact: 'new-component', where, level: 'stop', since: '2026-01-01', because: 'x' });
    const [before, after] = [{ ...APP, ...partsOf('  view: [app]\n') }, { ...APP, ...partsOf('  window: [app]\n') }];
    const under = (where: string): readonly string[] => said(built(before, after, { rules: [rule(where)] }));
    expect([under('view'), under('vi*'), under('window')]).toEqual([['differs', PARTS_FILE], ['differs', PARTS_FILE], ['differs', PARTS_FILE]]);
    expect([under('**'), under('server')]).toEqual([['agrees'], ['agrees']]);
  });
});

it('calls a part by its own name, not by that of the part it seems to lie in', () => {
  const before = { 'core/a.ts': 'export const a = 1;\n', 'words/b.ts': 'export const b = 1;\n', ...partsOf('  core: [core]\n  core/words: [words]\n') };
  const after = { ...before, 'core/a.ts': "import { b } from '../words/b';\nexport const a = b;\n", 'core/deep/c.ts': 'export const c = 1;\n', ...partsOf('  heart: [core]\n  core/words: [words]\n') };
  expect(said(built(before, after))).toEqual(['differs', 'stop part-edge heart > core/words', 'list new-region heart/deep']);
});

describe('a type that is no data for certain', () => {
  const dataIn = (code: string, more: Files = {}): readonly string[] => Object.entries(factsWith({ 'app/types.ts': code, ...more }).declarations).filter(([key, { isData }]) => key.startsWith('app/types.ts') && isData === true).map(([key]) => key.split('::')[1]!).sort();

  it.each([
    ['any', 'export interface A { readonly it: any }'],
    ['unknown', 'export interface A { readonly it: unknown }'],
    ['object', 'export interface A { readonly it: object }'],
    ['an empty form', 'export interface A {}'],
    ['a package nobody read', "import type { Client } from 'far';\nexport interface A { readonly client: Client }"],
    ['a socket', 'export interface A { readonly socket: WebSocket }'],
    ['a promise', 'export interface A { readonly done: Promise<string> }'],
    ['a conditional type', 'export type A<T> = T extends string ? () => void : string;'],
    ['a mapped type', "export type A = { readonly [K in 'on' | 'off']: () => void };"],
    ['a mapped type over a parameter', 'export type A<T> = { readonly [K in keyof T]: () => void };'],
    ['a generic with a border', 'export interface A<T extends () => void> { readonly run: T }'],
    ['a value beside it', 'export interface A { readonly id: string }\nexport const A = { save(): void {} };'],
    ['a value before it', 'export const A = { save(): void {} };\nexport interface A { readonly id: string }'],
  ])('%s', (_name, code) => {
    expect(dataIn(code)).toEqual([]);
  });

  it('is not the server of a package that describes itself', () => {
    const more = { 'app/node.d.ts': "declare module 'node:http' { export class Server { listen(port: number): void } }\n" };
    expect(dataIn("import type { Server } from 'node:http';\nexport interface A { readonly server: Server }", more)).toEqual([]);
  });

  it('and one that is', () => {
    const code = "export interface A { readonly at: Date; readonly by: Map<string, readonly number[]>; readonly all: ReadonlySet<'a' | 'b'>; readonly two: readonly [string, number?]; readonly again?: A; readonly part: Partial<B>; readonly picked: Pick<B, 'n'> }\nexport interface B { readonly n: number; readonly bytes: Uint8Array | null }\nexport enum C { a, b }\nexport type D = Readonly<Record<C, `x-${string}`>>;";
    expect(dataIn(code)).toEqual(['A', 'B', 'D']);
  });

  it('is a stop from the change on that puts something into it that can be called', () => {
    const [use, row] = ["import type { Row } from '../core/row';\nexport const id = (row: Row): string => row.id;\n", 'export interface Row { readonly id: string }\n'];
    const before = { 'app/use.ts': use, 'core/row.ts': row };
    const after = (text: string): Files => ({ ...before, 'core/row.ts': text });
    expect(said(built(before, after('export interface Row { readonly id: string; readonly n: number }\n')))).toEqual(['agrees', 'list grown-interface Row']);
    const opened = after('export interface Row { readonly id: string; save(): void }\n');
    expect(said(built(before, opened))).toEqual(['differs', 'stop interface-between-parts Row']);
    expect(said(built(before, opened, { lines: ['- new: Row.save: keeps it'] }))).toEqual(['agrees', 'stop new Row.save']);
    const inner = (member: string): Files => ({ 'app/use.ts': use, 'core/row.ts': `interface Inner { ${member} }\nexport interface Row { readonly id: string; readonly inner: Inner }\n` });
    const [closed, open] = [inner('readonly n: number'), inner('save(): void')];
    expect(said(built(closed, open))).toEqual(['differs', 'stop interface-between-parts Row']);
    expect(said(built(closed, open, { lines: ['- change: Row.id in core/row.ts: x'] }))).toContain('stop interface-between-parts Row');
  });
});

describe('who calls', () => {
  const UPPER = { 'core/upper.ts': 'export const upper = (text: string): string => text.toUpperCase();\n' };
  const after = (text: string): Files => ({ ...UPPER, 'app/use.ts': `import { upper } from '../core/upper';\n${text}` });
  const before = { ...UPPER, 'app/use.ts': 'export const A = (): string => "";\nexport const B = (): string => "";\n' };
  const answers = (text: string, line: string): unknown => built(before, after(text), { lines: [line] }).items.filter(({ kind }) => kind === 'edge').map(({ standing, seen }) => [standing, seen]);
  const BY_B = 'export const A = (): string => "";\nexport const B = (): string => upper("");\n';

  it('is the component the line names, not another one of its file', () => {
    const other = 'app/use.ts uses upper, but in B and not in A.';
    expect(answers(BY_B, '- edge: A -> upper: upper')).toEqual([['not_proven', other]]);
    expect(answers(BY_B, '- edge: A -> upper')).toEqual([['not_proven', other]]);
    expect(answers(BY_B, '- edge: B -> upper: upper')).toEqual([['as_confirmed', '']]);
  });

  it('counts making one as a call of the class, and says of a type beside it only that no call was found', () => {
    const core: Files = { 'core/store.ts': 'export interface Store { read(): string }\nexport class FileStore implements Store { read(): string { return ""; } }\n' };
    const text = (a: string, b: string): Files => ({ ...core, 'app/use.ts': `import { FileStore } from '../core/store';\nexport const A = (): unknown => ${a};\nexport const B = (): unknown => ${b};\n` });
    const answer = (line: string, to = text('new FileStore()', '1')): unknown => built({ ...core, 'app/use.ts': 'export const A = 1;\nexport const B = 1;\n' }, to, { lines: [line] }).items.filter(({ kind }) => kind === 'edge').map(({ standing, seen }) => [standing, seen]);
    expect(answer('- edge: A -> FileStore: FileStore')).toEqual([['as_confirmed', '']]);
    expect(answer('- edge: A -> FileStore: Store')).toEqual([['not_proven', 'A uses FileStore, but no call of Store was found.']]);
    expect(answer('- edge: A -> FileStore: FileStore', text('1', 'new FileStore()'))).toEqual([['not_proven', 'app/use.ts uses FileStore, but in B and not in A.']]);
    expect(answer('- edge: A -> FileStore: Shop')).toEqual([['missing', 'FileStore has no Shop.']]);
  });

  it('is not known where a helper of several calls, and is where the file offers one component', () => {
    const helper = 'const help = (): string => upper("");\nexport const A = (): string => help();\n';
    expect(answers(`${helper}export const B = (): string => help();\n`, '- edge: A -> upper: upper')).toEqual([['not_proven', 'app/use.ts uses upper, but nothing says that A does it.']]);
    expect(answers(`${helper}export interface B { readonly n: number }\n`, '- edge: A -> upper: upper')).toEqual([['as_confirmed', '']]);
  });
});
