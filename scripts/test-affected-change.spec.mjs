import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { diffTouchesPromise, emitEquivalent, promiseShapedChange, runtimeUnchanged } from './test-affected-change.mjs';

const diffOf = (...body) => ['diff --git a/x.ts b/x.ts', '--- a/x.ts', '+++ b/x.ts', '@@ -1 +1 @@', ...body].join('\n');

/** A fake git: `atBase` holds the files that existed at the base, `diffs` a file's diff (null: git failed). */
function fakeGit({ atBase = [], diffs = {} } = {}) {
  return (...args) => {
    if (args[0] === 'cat-file') return atBase.includes(args[2].slice(args[2].indexOf(':') + 1)) ? '' : null;
    if (args[0] === 'diff') return args.at(-1) in diffs ? diffs[args.at(-1)] : '';
    return null;
  };
}

describe('the promise-shaped change (lint importers)', () => {
  it.each([
    ['a return type becomes a Promise', '+export function load(): Promise<Note> {'],
    ['an async function', '+export async function save(n: Note) {'],
    ['an await', '+  await flush();'],
    ['a .then(', '+  return read().then((t) => t);'],
    ['a PromiseLike', '+type Done = PromiseLike<void>;'],
  ])('%s touches a promise', (_name, line) => {
    expect(diffTouchesPromise(diffOf(line, '+// other'))).toBe(true);
  });

  it('a removed async line touches a promise too', () => {
    expect(diffTouchesPromise(diffOf('-export async function save(): Promise<void> {', '+export function save(): void {'))).toBe(true);
  });

  it('a type field or a label does not; the headers never count', () => {
    expect(diffTouchesPromise(diffOf('+  builtNothing?: true;', "-  label: 'Promise'"))).toBe(true);
    expect(diffTouchesPromise(diffOf('+  builtNothing?: true;', '-  label: string;'))).toBe(false);
    expect(diffTouchesPromise('--- a/async.ts\n+++ b/async.ts\n@@ -1 +1 @@\n+const x = 1;')).toBe(false);
  });

  it('a file new since the base has no unchanged importer; a failed diff counts as touching', () => {
    expect(promiseShapedChange(fakeGit(), 'b', 'shared/new.ts')).toBe(false);
    expect(promiseShapedChange(fakeGit({ atBase: ['shared/x.ts'], diffs: { 'shared/x.ts': null } }), 'b', 'shared/x.ts')).toBe(true);
    expect(promiseShapedChange(fakeGit({ atBase: ['shared/x.ts'], diffs: { 'shared/x.ts': diffOf('+  n: number;') } }), 'b', 'shared/x.ts')).toBe(false);
  });
});

describe('the same emit (type-only changes)', () => {
  const base = "import { Turn } from './turn';\nexport interface Row { id: string }\nexport function rows(t: Turn): Row[] { return [{ id: t.id }]; }\n";
  const read = (text) => () => text;
  const git = (text) => (...args) => (args[0] === 'show' ? text : null);
  const unchanged = (after, file = 'shared/rows.ts', before = base) => runtimeUnchanged({ ts, gitFn: git(before), base: 'b', file, readText: read(after) });

  it('a comment or a type changes nothing at runtime', () => {
    expect(emitEquivalent(ts, base, `// rows\n${base}`)).toBe(true);
    expect(unchanged(base.replace('{ id: string }', '{ id: string; builtNothing?: true }'))).toBe(true);
    expect(unchanged(base.replace(/\n/g, '\r\n'))).toBe(true);
  });

  it('must not narrow: an import that becomes type-only changes the emit (vite keeps a non-type import under verbatimModuleSyntax)', () => {
    expect(unchanged(base.replace("import { Turn }", 'import type { Turn }'))).toBe(false);
  });

  it('must not narrow: a value change, a spec, a file new since the base, or a failure is a runtime change', () => {
    expect(unchanged(base.replace('id: t.id', 'id: t.id.trim()'))).toBe(false);
    expect(unchanged(base, 'shared/rows.spec.ts')).toBe(false);
    expect(unchanged(base, 'shared/rows.ts', null)).toBe(false);
    expect(runtimeUnchanged({ ts: () => { throw new Error('no typescript'); }, gitFn: git(base), base: 'b', file: 'shared/rows.ts', readText: read(base) })).toBe(false);
  });
});
