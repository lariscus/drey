import { describe, expect, it } from 'vitest';
import type { MemberUse, TreeFacts } from './facts';
import { factsWith } from './tiny-tree.fake';

const STORE = 'packages/core/src/notes/store.ts';
const shown = ({ file, line, name, member, inside, how, through, handedAs }: MemberUse): string => `${file}:${line} ${name}.${member ?? `(${inside ?? ''})`} ${how}${through === undefined ? '' : ` through ${through}`}${handedAs === undefined ? '' : ` as ${handedAs}`}`;
const callsOf = (facts: TreeFacts, key: string, member: string): string[] => (facts.calls[key]?.[member] ?? []).map(shown);

/** A writer that is given what it calls. */
const WRITING = {
  'app/files.ts': 'export function writeFile(text: string): void {}\nexport class Bus { saved(): void {} other(text?: string): void {} }\n',
  'app/writer.ts': "export interface Ports { readonly replace: (text: string) => void; done(): void }\nexport class Writer {\n  constructor(private readonly ports: Ports, private readonly close: () => void) {}\n  write(): void { this.ports.replace('a'); this.ports.done(); this.end(); }\n  private end(): void { this.close(); }\n}\n",
  'app/start.ts': "import { Bus, writeFile } from './files';\nimport { Writer } from './writer';\nexport function start(bus: Bus, wanted: boolean): Writer {\n  return new Writer({ replace: writeFile, done: () => { bus.saved(); if (wanted) { bus.other(); } } }, () => bus.saved());\n}\n",
};

describe('who calls which member', () => {
  it('names the member that calls, and finds the class behind an interface', () => {
    const facts = factsWith({
      'app/reader.ts': "import type { Store } from '@core/notes/store';\nexport class Reader {\n  constructor(private readonly store: Store) {}\n  title(): string { return this.store.read('a'); }\n  private secret(): string { return this.store.read('b'); }\n}\n",
      'app/direct.ts': "import { FileStore as Files } from '@core/notes/store';\nimport { upper } from '../packages/core/src/words/text';\nconst { read } = new Files();\nexport const all = ['a'].map(upper);\nexport const load = (): string => read('a');\n",
    });
    expect(callsOf(facts, `${STORE}::Store`, 'read')).toEqual(['app/reader.ts:4 Reader.title call', 'app/reader.ts:5 Reader.(secret) call']);
    expect(callsOf(facts, `${STORE}::FileStore`, 'read')).toEqual([
      'app/direct.ts:5 load.() call',
      `app/reader.ts:4 Reader.title call through ${STORE}::Store`,
      `app/reader.ts:5 Reader.(secret) call through ${STORE}::Store`,
    ]);
    expect(callsOf(facts, `${STORE}::FileStore`, 'constructor()')).toEqual(['app/direct.ts:3 null.() call', 'app/main.ts:3 list.() call']);
    expect(callsOf(facts, 'packages/core/src/words/text.ts::upper', '()')).toEqual(['app/direct.ts:4 all.() named']);
  });

  it('finds the class behind an interface it does not name, where an object of it is handed over', () => {
    const facts = factsWith({
      'app/log.ts': 'export interface Sink { add(line: string): void; }\nexport function log(sink: Sink): void { sink.add("a"); }\n',
      'app/lines.ts': 'export class Lines { add(line: string): void {} }\nexport class Other { add(line: string): void {} }\n',
      'app/start.ts': "import { log } from './log';\nimport { Lines } from './lines';\nconst lines = new Lines();\nlog(lines);\n",
    });
    expect(callsOf(facts, 'app/lines.ts::Lines', 'add')).toEqual(['app/log.ts:2 log.() call through app/log.ts::Sink']);
    expect(facts.calls['app/lines.ts::Other']).toBeUndefined();
  });

  it('finds who calls a function that was handed in, under the name it has there', () => {
    const facts = factsWith(WRITING);
    expect(callsOf(facts, 'app/files.ts::writeFile', '()')).toEqual(['app/start.ts:4 start.() named', 'app/writer.ts:4 Writer.write call through app/writer.ts::Ports as replace']);
    expect(callsOf(facts, 'app/files.ts::Bus', 'saved').slice(-2)).toEqual(['app/writer.ts:4 Writer.write call through app/writer.ts::Ports as done', 'app/writer.ts:5 Writer.(end) call through app/writer.ts::Writer as close']);
    // Another writer gets another function: from then on nobody knows which one a call reaches.
    expect(facts.calls['app/files.ts::writeFile']!['()']!.map(({ oneOf }) => oneOf)).toEqual([undefined, undefined]);
    const two = factsWith({ ...WRITING, 'app/other.ts': "import { Bus } from './files';\nimport { Writer } from './writer';\nexport const other = (bus: Bus): Writer => new Writer({ replace: (text) => bus.other(text), done: () => {} }, () => {});\n" });
    expect(two.calls['app/files.ts::writeFile']!['()']!.map(({ oneOf }) => oneOf)).toEqual([undefined, 2]);
    // It is only called when something else holds: calling `done` does not say so.
    expect(callsOf(facts, 'app/files.ts::Bus', 'other')).toEqual(['app/start.ts:4 start.() call']);
  });

  it.each([
    ['a class and an object behind one interface', "export interface Port { save(): void }\nexport class Disk implements Port { save(): void {} }\nexport const port: Port = { save: () => other() };\nexport const go = (one: Port): void => one.save();\n", 'Disk', 'save', 2],
    ['a filling that is the result of a call', "export interface Port { save(): void }\nexport class Disk { save(): void {} }\nexport const all = (disk: Disk): Port[] => [{ save: () => disk.save() }, { save: made() }];\nexport const go = (one: Port): void => one.save();\n", 'Disk', 'save', 2],
    ['an object that is handed over under its own name', "export interface Port { save(): void }\nexport class Disk implements Port { save(): void {} }\nexport const go = (one: Port): void => one.save();\nconst own = { save: other };\ngo(own);\n", 'Disk', 'save', 2],
    ['a member that comes with a spread', "export interface Port { save(): void; end?(): void }\nexport class Disk implements Port { save(): void {} }\nconst usual = { save: other };\nexport const port: Port = { ...usual, end() {} };\nexport const go = (one: Port): void => one.save();\n", 'Disk', 'save', 2],
    ['a member that is set later', "export interface Port { save(): void }\nexport class Disk implements Port { save(): void {} }\nexport function go(one: Port): void { one.save = made(); one.save(); }\n", 'Disk', 'save', 2],
    ['a subclass that has its own', "export class Disk { save(): void {} }\nexport class Fast extends Disk { save(): void { super.save(); } }\nexport const go = (one: Disk): void => one.save();\n", 'Disk', 'save', 2],
    ['a subclass of the class behind an interface', "export interface Port { save(): void }\nexport class Disk implements Port { save(): void {} }\nexport class Fast extends Disk { save(): void {} }\nexport const go = (one: Port): void => one.save();\n", 'Disk', 'save', 2],
    ['a type that is one of two classes', "export class Disk { save(): void {} }\nexport class Net { save(): void {} }\nexport const go = (one: Disk | Net): void => one.save();\n", 'Disk', 'save', 2],
    ['an argument that is spread', "export function save(): void {}\nexport const go = (then: () => void): void => then();\ngo(save);\nconst rest: [() => void] = [other];\ngo(...rest);\n", 'save', '()', 2],
    ['a function that is handed on and called by nobody knows whom', "export function save(): void {}\nexport const go = (then: () => void): void => then();\ngo(save);\nexport const later = [go];\n", 'save', '()', 2],
    ['a class that takes over the constructor', "export function save(): void {}\nexport class Base { constructor(private readonly then: () => void) {}\n go(): void { this.then(); } }\nexport class Own extends Base {}\nnew Base(save); new Own(other);\n", 'save', '()', 2],
    ['a function that hands its own parameter on to itself', "export function save(): void {}\nexport function go(then: () => void, n: number): void { then(); go(then, n - 1); }\ngo(save, 2);\n", 'save', '()', undefined],
  ])('counts everything a call can reach: %s', (_, code, name, member, oneOf) => {
    const facts = factsWith({ 'app/one.ts': `import { other, made } from './two';\n${code}`, 'app/two.ts': 'export function other(): void {}\nexport function made(): () => void { return other; }\n' });
    const uses = facts.calls[`app/one.ts::${name}`]![member]!.filter(({ name: by, member: at, how }) => how === 'call' && (by === 'go' || at === 'go'));
    expect(uses.map((use) => use.oneOf)).toEqual([oneOf]);
  });

  it.each([
    ['held under the type', 'const all = { save: other };\nconst port: Port = all;\ngo(port);', 2],
    ['returned under the type', 'function make(): Port { const all = { save: other }; return all; }\ngo(make());', 2],
    ['the answer of an arrow function', 'const all = { save: other };\nconst make = (): Port => all;\ngo(make());', 2],
    ['one of two', 'const [all, more] = [{ save: other }, { save: other }];\nexport const start = (x: boolean): void => go(x ? all : more);', 2],
    ['behind ??', 'const all = { save: other };\nexport const start = (x?: Port): void => go(x ?? all);', 2],
    ['set later', 'const all = { save: other };\nlet port: Port;\nport = all;\ngo(port);', 2],
    ['with satisfies', 'const all = { save: other };\ngo(all satisfies Port);', 2],
    ['in a list', 'const all = [{ save: other }];\nconst ports: readonly Port[] = all;\nports.forEach(go);', 2],
    ['in a map', 'const all = new Map([["a", new Net()]]);\nconst ports: ReadonlyMap<string, Port> = all;', 2],
    ['the answer of a function that is used as another one', 'const make = () => new Net();\nconst later: () => Port = make;\ngo(later());', 2],
    ['what a function is given that is used as another one', 'const run: (net: Net) => void = go;\nrun(new Net());', 2],
    ['inside another object', 'const all = { port: new Net() };\nconst deep: { readonly port: Port } = all;\ngo(deep.port);', 2],
    ['by way of another interface', 'interface More { save(): void }\nconst more: More = { save: other };\ngo(more);', 2],
    ['through a function for every kind of port', 'const any = <T extends Port>(one: T): void => go(one);\nany(new Net());', 2],
    ['of a class that does not say so', 'const net = new Net();\nconst port: Port = net;\ngo(port);', 2],
    ['through any', 'export const start = (x: any): void => go(x);', 2],
    ['through a cast', 'go({ save: 1 } as unknown as Port);', 2],
    ['through a check that takes its word', 'const isPort = (x: unknown): x is Port => x !== null;\nexport const start = (x: unknown): void => { if (isPort(x)) { go(x); } };', 2],
    ['from somebody unknown who calls', 'made.on((port: Port) => go(port));', 2],
    ['from any more than one place', 'export const start = (x: any): void => { go(x); go(x.y); };', 2],
    ['only the one', 'const again: Port = disk;\ngo(again);', undefined],
    ['the class Angular injects', 'const same: Port = inject(Disk);\ngo(same);', undefined],
    ['the class Angular injects, in a field', 'export class View { private readonly held = inject(Disk); show(): void { go(this.held); } }', undefined],
  ])('counts what is used as the type, wherever that is: %s', (_, code, oneOf) => {
    const facts = factsWith({
      'app/one.ts': 'export interface Port { save(): void }\nexport class Disk { save(): void {} }\nexport class Net { save(): void {} }\nexport function go(one: Port): void { one.save(); }\nexport function other(): void {}\n',
      'app/two.ts': `import { inject } from '@angular/core';\nimport { made } from 'left';\nimport { Disk, go, Net, other, type Port } from './one';\nconst disk = new Disk();\ngo(disk);\n${code}\n`,
    });
    expect(facts.calls['app/one.ts::Disk']!['save']!.map((use) => use.oneOf)).toEqual([oneOf]);
  });

  it('knows that `super` means the base class and no other', () => {
    const facts = factsWith({ 'app/one.ts': 'export class Disk { save(): void {} }\nexport class Fast extends Disk { save(): void { super.save(); } }\n' });
    expect(facts.calls['app/one.ts::Disk']!['save']!.map(({ name, oneOf }) => [name, oneOf])).toEqual([['Fast', undefined]]);
    expect(facts.calls['app/one.ts::Fast']?.['save']).toBeUndefined();
  });

  it('finds a private member that its own class handed over, apart from what others can call', () => {
    const facts = factsWith({
      'app/keeper.ts': 'export interface Keeper { leave(): void }\nexport class Rooms {\n  private keeper: Keeper | null = null;\n  keep(keeper: Keeper): void { this.keeper = keeper; }\n  close(): void { this.keeper?.leave(); }\n}\n',
      'app/session.ts': "import { inject } from '@angular/core';\nimport { Rooms } from './keeper';\nexport class Session {\n  private readonly rooms = inject(Rooms);\n  constructor() { this.rooms.keep({ leave: () => this.leave() }); }\n  private leave(): void {}\n}\n",
    });
    expect(facts.hiddenCalls['app/session.ts::Session']!['leave']!.map(shown)).toEqual(['app/keeper.ts:5 Rooms.close call through app/keeper.ts::Keeper as leave']);
    expect(facts.calls['app/session.ts::Session']).toBeUndefined();
  });

  it('knows who calls back what others have handed over, and where hidden members stand', () => {
    const facts = factsWith({
      'app/host.ts': "export interface Kit { readonly save: { onSaved(hook: () => void): void } }\nexport class Host {\n  private readonly hooks: (() => void)[] = [];\n  private readonly unused: (() => void)[] = [];\n  readonly kit: Kit = { save: { onSaved: (hook) => { this.hooks.push(hook); this.unused.push(hook); } } };\n  saved(): void { for (const hook of [...this.hooks]) { hook(); } }\n  count(): number { return this.unused.length; }\n}\n",
      'app/plugin.ts': "import type { Kit } from './host';\nexport function start(kit: Kit): void {\n  kit.save.onSaved(() => undefined);\n}\n",
    });
    expect(facts.listening).toEqual([{ by: 'save.onSaved', key: 'app/host.ts::Host', member: 'saved', places: [{ file: 'app/plugin.ts', line: 3, name: 'start', member: '()' }] }]);
    expect(facts.places['app/host.ts::Host']).toMatchObject({ line: 2, lines: 7, members: { hooks: { line: 3, hidden: true }, saved: { line: 6 } } });
    expect(Object.keys(facts.declarations['app/host.ts::Host']!.members)).toEqual(['kit', 'saved', 'count']);
  });

  it('finds the member of a class that Angular injects', () => {
    const facts = factsWith({ 'app/view.ts': "import { inject } from '@angular/core';\nimport { FileStore } from '@core/notes/store';\nexport class View {\n  private readonly store = inject(FileStore);\n  show(): string { return this.store.read('a'); }\n}\n" });
    expect(callsOf(facts, `${STORE}::FileStore`, 'read')).toEqual(['app/view.ts:5 View.show call']);
  });

  it('says which calls it could not place, and which classes a template may call', () => {
    const facts = factsWith({
      'app/unsure.ts': "import { make } from 'left';\nimport { FileStore } from '@core/notes/store';\nexport function go(name: 'read', any: any): void {\n  any.read('a');\n  any.unheardOf();\n  make().read('a');\n  new FileStore()[name]('a');\n}\n",
      'app/page.ts': "import { Component } from '@angular/core';\n@Component({ templateUrl: './page.html' })\nexport class Page { save(): void {} }\n",
    });
    expect(facts.gaps.calls).toEqual({ '*': [{ file: 'app/unsure.ts', line: 7, name: 'go', member: '()' }], read: [{ file: 'app/unsure.ts', line: 4, name: 'go', member: '()' }] });
    expect(facts.gaps.templates).toEqual(['app/page.ts::Page']);
  });
});
