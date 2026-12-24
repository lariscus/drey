import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { angularSuitesOf, buildImportGraph, findTreeReaders, graphOf, listSourceFiles, reachCovers, specifiersOf, stripTypeOnly } from './test-affected-graph.mjs';
import { planAffected } from './test-affected-plan.mjs';

let tmp = null;
/** A throwaway repo with these files (path -> text). */
function repoWith(files) {
  tmp = mkdtempSync(path.join(tmpdir(), 'affected-graph-'));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(tmp, file)), { recursive: true });
    writeFileSync(path.join(tmp, file), text);
  }
  return tmp;
}
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = null;
});

const graph = (edges) => graphOf(Object.keys(edges), new Map(Object.entries(edges).map(([f, t]) => [f, new Set(t)])));

describe('the value-only graph', () => {
  it('drops type-only imports and re-exports, keeps value, mixed and type-position import() edges', () => {
    const text = [
      "import type { A } from './a';",
      "import type {\n  B1,\n  B2,\n} from './b';",
      "import { c } from './c';",
      "export type { D } from './d';",
      "export { e } from './e';",
      "import { type F, g } from './fg';",
      "export type H = import('./h').H;",
    ].join('\n');
    expect(specifiersOf(stripTypeOnly(text))).toEqual(['./c', './e', './fg', './h']);
  });

  it('keeps a type-only edge in the full graph only', () => {
    const root = repoWith({ 'tsconfig.json': '{ "compilerOptions": {} }', 'shared/a.ts': "import type { B } from './b';\nimport { c } from './c';", 'shared/b.ts': '', 'shared/c.ts': '' });
    const g = buildImportGraph(root);
    expect([...g.value.reachFrom(['shared/a.ts'])].sort()).toEqual(['shared/a.ts', 'shared/c.ts']);
    expect([...g.reachFrom(['shared/a.ts'])].sort()).toEqual(['shared/a.ts', 'shared/b.ts', 'shared/c.ts']);
  });

  it('graphOf answers importers and the transitive reach', () => {
    const g = graph({ 'a.ts': ['b.ts'], 'b.ts': ['c.ts'], 'c.ts': [] });
    expect(g.importersOf('c.ts')).toEqual(['b.ts']);
    expect([...g.reachFrom(['a.ts'])].sort()).toEqual(['a.ts', 'b.ts', 'c.ts']);
  });
});

describe('the Angular suites as the unit-test builder discovers them', () => {
  const workspace = {
    projects: {
      drey: { root: '', sourceRoot: 'src', architect: { build: { options: { styles: ['src/styles.css'] } }, test: { options: { include: ['src/**/*.spec.ts', 'plugins/**/*.spec.ts'] } } } },
      lib: { root: 'libs/lib', sourceRoot: 'libs/lib/src', architect: { test: { options: { include: ['**/*.spec.ts'], buildTarget: 'drey:build:development' } } } },
      nosrc: { root: 'apps/x', architect: { test: {} } },
      static: { root: 'apps/y', sourceRoot: 'apps/y/src', architect: { test: { options: { include: ['apps/y/src/app'] } } } },
    },
  };
  const files = [
    'src/app/a.spec.ts',
    'plugins/tags/main/rename.spec.ts',
    'libs/lib/src/b.spec.ts',
    'libs/lib/c.spec.ts',
    'apps/x/src/d.spec.ts',
    'apps/x/e.spec.ts',
    'apps/y/src/app/f.spec.ts',
    'apps/y/src/g.spec.ts',
  ];
  const byName = Object.fromEntries(angularSuitesOf(workspace, files).map((s) => [s.name, s]));

  it("globs under the sourceRoot: drey's plugins/ glob finds nothing there", () => {
    expect(byName.drey.specs).toEqual(['src/app/a.spec.ts']);
    expect(byName.drey.extraRoots).toEqual(['src/styles.css']);
  });

  it('a leading ** is rooted at the sourceRoot, not the project root; no sourceRoot means <root>/src', () => {
    expect(byName.lib.specs).toEqual(['libs/lib/src/b.spec.ts']);
    expect(byName.lib.extraRoots).toEqual(['src/styles.css']);
    expect(byName.nosrc.specs).toEqual(['apps/x/src/d.spec.ts']);
  });

  it('a pattern without a glob is a folder under the sourceRoot', () => {
    expect(byName.static.specs).toEqual(['apps/y/src/app/f.spec.ts']);
  });

  it('the folder rule covers component assets beside a reached file, not docs', () => {
    const reach = new Set(['plugins/tickets/renderer/board.ts']);
    const dirs = new Set(['plugins/tickets/renderer', 'plugins/tickets']);
    expect(reachCovers(reach, dirs, 'plugins/tickets/renderer/board.html')).toBe(true);
    expect(reachCovers(reach, dirs, 'plugins/tickets/renderer/board.css')).toBe(true);
    expect(reachCovers(reach, dirs, 'plugins/tickets/README.md')).toBe(false);
    expect(reachCovers(reach, dirs, 'plugins/tickets/renderer/board.ts')).toBe(true);
    expect(reachCovers(reach, dirs, 'plugins/tickets/renderer/other.ts')).toBe(false);
  });
});

describe('findTreeReaders', () => {
  it('finds a guard spec that locates itself and reads files, but never one that does not run every time', () => {
    const guard = "import { readFileSync } from 'node:fs'; const here = import.meta.dirname; readFileSync(here);";
    const root = repoWith({
      'shared/guard.spec.ts': guard,
      'packages/e/slow.opt.spec.ts': guard,
      'shared/plain.spec.ts': "it('x', () => {});",
      'src/app/reader.spec.ts': guard,
    });
    const files = ['shared/guard.spec.ts', 'packages/e/slow.opt.spec.ts', 'shared/plain.spec.ts', 'src/app/reader.spec.ts'];
    expect(findTreeReaders(root, files, (file) => file.endsWith('.opt.spec.ts'))).toEqual(['shared/guard.spec.ts']);
  });

  it('finds a guard that reads by a path relative to the working directory, not a temp repo or a module name', () => {
    const root = repoWith({
      'src/styles.css': '',
      'shared/sheet.spec.ts': "readFileSync('src/styles.css', 'utf8');",
      'shared/folder.spec.ts': "const ROOTS = ['src/']; readdirSync(ROOTS[0]);",
      'shared/temp.spec.ts': "writeInTemp('src/a.ts'); readFileSync(tmpFile);",
      'electron/mocked.spec.ts': "vi.mock('electron'); readFileSync(tmpFile);",
    });
    const files = ['shared/sheet.spec.ts', 'shared/folder.spec.ts', 'shared/temp.spec.ts', 'electron/mocked.spec.ts'];
    expect(findTreeReaders(root, files)).toEqual(['shared/sheet.spec.ts', 'shared/folder.spec.ts']);
  });

  it('selects the style guards of this repo for a change to the desk sheet (D-261, D-196)', () => {
    const repoRoot = path.resolve(import.meta.dirname, '..');
    const treeReaders = findTreeReaders(repoRoot, listSourceFiles(repoRoot));
    const ctx = { treeReaders, deleted: new Set(), importersOf: () => [], angularSuitesFor: () => [], angularSuiteNames: [], mentions: () => [] };
    const vitest = planAffected(['src/styles.css'], ctx).steps.find((step) => step.id === 'vitest');
    const guards = ['spacing-scale', 'type-scale', 'design-scale', 'mono-chrome', 'state-inventory', 'icon-make'].map((name) => `test-support/look/${name}.spec.ts`);
    expect(vitest.files).toEqual(expect.arrayContaining([...guards, 'shared/theme-contrast.spec.ts', 'shared/code-palette.spec.ts']));
  });
});
