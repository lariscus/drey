/** Which entry serves an import: the barrel where it can, the file where the barrel cannot, nothing for the application. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { importsOf } from './consumers.mjs';
import { closure, planEntries } from './entry-plan.mjs';
import { ModuleNames } from './module-names.mjs';

let repo;
beforeEach(() => (repo = mkdtempSync(path.join(tmpdir(), 'entry-plan-'))));
afterEach(() => rmSync(repo, { recursive: true, force: true }));

function files(texts) {
  for (const [file, text] of Object.entries(texts)) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), text);
  }
}

const unit = (...needs) => ({ jsNeeds: new Set(needs), typeNeeds: new Set() });
const site = (to, names, more = {}) => ({ from: 'plugins/tickets/main/a.ts', line: 1, to, names, runtime: true, test: false, ...more });

describe('importsOf', () => {
  const read = (text) => importsOf('a.ts', text).map(({ specifier, names, runtime }) => [specifier, names, runtime]);

  it('tells a type from a value, also name by name', () => {
    expect(read("import type { A } from './a';\nimport { type B } from './b';\nimport { type C, d as e } from './c';\nimport './f';")).toEqual([
      ['./a', ['A'], false],
      ['./b', ['B'], false],
      ['./c', ['C', 'd'], true],
      ['./f', [], true],
    ]);
  });

  it('finds what is no import line: re-exports, import types, augmentations, calls and stylesheets', () => {
    const text = "export type { A } from './a';\nexport * from './b';\nlet x: import('./c').C;\ndeclare module './d' {}\nawait import('./e');\nvi.mock('./f');\nconst c = { styleUrls: ['./g.css'] };";
    expect(read(text)).toEqual([
      ['./a', ['A'], false],
      ['./b', null, true],
      ['./c', ['C'], false],
      ['./d', null, false],
      ['./e', null, true],
      ['./f', null, true],
      ['./g.css', null, true],
    ]);
  });
});

describe('planEntries', () => {
  const plan = (sites, units) => planEntries(sites, new Map(Object.entries(units)), new ModuleNames(repo), new Map([['libs/cards/src/plan-card.css', '@drey/ui/cards/plan-card.css']]));

  beforeEach(() => files({ 'shared/llm/index.ts': "export * from './a';\nexport { b } from './b';", 'shared/llm/a.ts': 'export const a = 1;', 'shared/llm/b.ts': 'export const b = 1, hidden = 2;' }));

  it('takes the barrel when it exports the names, else the file, which somebody must have reviewed', () => {
    const { mapped, unreviewed } = plan([site('shared/llm/a.ts', ['a']), site('shared/llm/b.ts', ['hidden'])], { 'shared/llm/index.ts': unit(), 'shared/llm/a.ts': unit(), 'shared/llm/b.ts': unit() });
    expect(mapped.map((s) => s.specifier)).toEqual(['@drey/kernel/llm', '@drey/kernel/llm/b']);
    expect(unreviewed).toEqual(['shared/llm/b.ts']);
  });

  it('keeps the file at run time when only the barrel needs Node; a type has no such trouble', () => {
    const units = { 'shared/llm/index.ts': unit('node:fs'), 'shared/llm/a.ts': unit() };
    const { mapped, entries } = plan([site('shared/llm/a.ts', ['a']), site('shared/llm/a.ts', ['a'], { runtime: false })], units);
    expect(mapped.map((s) => s.specifier)).toEqual(['@drey/kernel/llm/a', '@drey/kernel/llm']);
    expect([...entries].map(([file, e]) => [file, e.runtime])).toEqual([['shared/llm/a.ts', true], ['shared/llm/index.ts', false]]);
  });

  it('sends a fake to `testing` and a stylesheet to its asset, and has nothing for a file of the application', () => {
    const { mapped } = plan([site('test-support/short-fetch-limits.ts', ['x'], { test: true }), site('libs/cards/src/plan-card.css', null), site('electron/main.ts', ['x'])], {});
    expect(mapped.map((s) => s.specifier)).toEqual(['@drey/kernel/testing', '@drey/ui/cards/plan-card.css', null]);
  });
});

it('closure follows one kind of need and stops at packages', () => {
  const units = new Map([['a', unit('b', 'yaml')], ['b', unit('a')], ['c', unit()]]);
  expect([...closure(units, ['a'], 'jsNeeds')]).toEqual(['a', 'b']);
});
