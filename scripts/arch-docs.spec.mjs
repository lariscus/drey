import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { check } from './arch-docs-check.mjs';
import { anchorsOf, linksOf, NO_FILES, resolveEntry, sectionOf, slug } from './arch-docs-core.mjs';
import { codeNamesOf } from './arch-docs-names.mjs';
import { answerTemplate, concerned, isProduct, judgeAnswers, pageEntries, pagesOf } from './arch-docs-pages.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const section = (base, ...rows) => ['## In the code', '', base, '', '| Component | File |', '|---|---|', ...rows, ''].join('\n');

describe('reading a page', () => {
  it('builds anchors the way GitHub does and numbers repeats', () => {
    expect(slug('INV-CREW-01: private content follows the [core](x.md)’s decision')).toBe('inv-crew-01-private-content-follows-the-cores-decision');
    expect([...anchorsOf('# A b\n## A b\n```\n# not one\n```\n')]).toEqual(['a-b', 'a-b-1']);
  });

  it('reads relative links only, and none inside code', () => {
    const text = '[a](x.md#y) [b](https://e.org) `[c](no.md)`\n```\n[d](no.md)\n```\n[e](#here)';
    expect(linksOf(text)).toEqual([
      { line: 1, path: 'x.md', anchor: 'y' },
      { line: 5, path: '', anchor: 'here' },
    ]);
  });

  it('resolves a file cell against the sentence above its table', () => {
    const text = section('Paths are under `p/src/`, except those that start with `plugins/`: these are from the repository root.', '| `Run`, the desk | `a/run.ts`, `plugins/x/`, `/root.json`, `startRun` |');
    expect(sectionOf(text)).toEqual({ problems: [], rows: [{ line: 7, paths: ['p/src/a/run.ts', 'plugins/x/', 'root.json'], names: ['Run', 'startRun'] }] });
    expect(resolveEntry('core/a.ts', { base: 'f/', prefixes: ['core/'], other: 'src/' })).toBe('src/core/a.ts');
  });

  it('refuses a missing section, a table without its base and an empty section', () => {
    const texts = (page) => sectionOf(page).problems.map((p) => p.text);
    expect(texts('# x')).toEqual(['no section "## In the code"']);
    expect(texts('## In the code\n\n| Component | File |\n|---|---|\n| a | `a/b.ts` |')).toEqual(['no "Paths are ..." sentence before this table']);
    expect(texts('## In the code\n\nSomething.')).toHaveLength(1);
    expect(texts(`## In the code\n\n${NO_FILES}`)).toEqual([]);
  });
});

describe('the names a page takes from the code', () => {
  it('takes each name once, from prose only, and none from a planned line', () => {
    const text = '`PaneService.open(path)` `openFile` `PaneService`\n```\n`FencedType`\n```\n`CLAMP_TABLE` `band` `tabView: true` `a/b.ts` `Ctrl+A`\n`LaterType` `⚠ planned`';
    expect(codeNamesOf(text)).toEqual([
      { line: 1, name: 'PaneService', isType: true },
      { line: 1, name: 'openFile', isType: false },
      { line: 5, name: 'CLAMP_TABLE', isType: false },
    ]);
  });
});

describe('which pages a file concerns', () => {
  const named = [
    { page: 'folder.md', entries: ['plugins/a/'] },
    { page: 'deeper.md', entries: ['plugins/a/main/'] },
    { page: 'file.md', entries: ['plugins/a/main/x.ts'] },
    { page: 'glob.md', entries: ['plugins/a/main/y-*.ts'] },
  ];

  it('takes the most specific entry', () => {
    expect(pagesOf(named, 'plugins/a/index.ts')).toEqual(['folder.md']);
    expect(pagesOf(named, 'plugins/a/main/z.ts')).toEqual(['deeper.md']);
    expect(pagesOf(named, 'plugins/a/main/x.ts')).toEqual(['file.md']);
    expect(pagesOf(named, 'plugins/a/main/y-1.ts')).toEqual(['glob.md']);
    expect(pagesOf(named, 'plugins/b/x.ts')).toEqual([]);
  });

  it('counts product files only', () => {
    for (const file of ['a/x.spec.ts', 'a/x.fake.ts', 'e2e/a.ts', 'docs/a.md', 'specs/roadmap.md', 'README.md', '.claude/x.json', 'scripts/skip-baseline.json']) expect(isProduct(file), file).toBe(false);
    for (const file of ['a/x.ts', 'plugins/a/resources/SKILL.md', 'package.json']) expect(isProduct(file), file).toBe(true);
  });

  it('groups by page and marks a page the range changed', () => {
    const { pages, unnamed } = concerned(named, ['plugins/a/main/x.ts', 'plugins/a/i.ts', 'folder.md', 'src/q.ts']);
    expect(pages).toEqual([
      { page: 'file.md', files: ['plugins/a/main/x.ts'], changed: false },
      { page: 'folder.md', files: ['plugins/a/i.ts'], changed: true },
    ]);
    expect(unnamed).toEqual(['src/q.ts']);
  });

  it('accepts one reason per unchanged page and nothing else', () => {
    const pages = [
      { page: 'a.md', files: ['x.ts'], changed: false },
      { page: 'b.md', files: ['y.ts'], changed: false },
      { page: 'c.md', files: ['z.ts'], changed: true },
    ];
    const judged = judgeAnswers(pages, '# x.ts\na.md: only a rename\nb.md:   \nd.md: why\n');
    expect(judged.errors).toEqual(['not a concerned page: d.md']);
    expect(judged.missing.map((p) => p.page)).toEqual(['b.md']);
    expect(judged.stayed).toEqual([{ page: 'a.md', reason: 'only a rename' }]);
    expect(judged.adapted).toEqual(['c.md']);
    expect(answerTemplate(judged.missing)).toBe('# y.ts\nb.md: ');
  });
});

describe('check', () => {
  let root;
  const put = (rel, text) => {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  };
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'arch-docs-'));
    put('src/a.ts', 'export class Alpha {}\n');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('is quiet on a sound tree', () => {
    put('docs/architecture/README.md', `# Root\n[a](a.md#in-the-code)\n## In the code\n\n${NO_FILES}\n`);
    put('docs/architecture/a.md', section('Paths are from the repository root.', '| `Alpha` | `src/a.ts` |'));
    expect(check(root)).toEqual([]);
    expect(pageEntries(root)[0]).toEqual({ page: 'docs/architecture/README.md', entries: [] });
  });

  it('lists every finding with page and line', () => {
    put('docs/architecture/README.md', `# Root ${String.fromCharCode(0x2014)}\n[x](gone.md) [y](#nope)\n## In the code\n\n${NO_FILES}\n`);
    put('docs/architecture/lost.md', section('Paths are under `src/`.', '| `Beta` | `a.ts` |', '| gone | `b.ts`, `A.ts` |'));
    put('README.md', '[doc](docs/architecture/none.md) [other](nowhere.md)\n');
    expect(check(root).map((f) => `${f.page.replace('docs/architecture/', '')}:${f.line} ${f.text}`)).toEqual([
      'README.md:2 broken link gone.md: no docs/architecture/gone.md',
      'README.md:2 broken link #nope: docs/architecture/README.md has no such heading',
      'README.md:1 em dash',
      "lost.md:7 `Beta` is in none of the row's files",
      'lost.md:8 no such file: src/b.ts',
      'lost.md:8 no such file: src/A.ts',
      'lost.md:1 not reachable from docs/architecture/README.md',
      'README.md:1 broken link docs/architecture/none.md: no docs/architecture/none.md',
    ]);
  });

  it('ties a page without the section to the files that export the names in its text', () => {
    put('src/b.ts', 'export const LIMIT_PX = 4;\nexport function openFile() {}\nexport const mount = 1;\nclass InnerThing {}\n');
    put('src/b.spec.ts', 'export class AlphaDesk {}\n');
    put('src/a.ts', 'export abstract class AlphaDesk {}\n');
    put('docs/architecture/README.md', '# Root\n`AlphaDesk.open()` keeps `LIMIT_PX`; `mount` and `InnerThing` tie nothing.\n');
    expect(pageEntries(root)).toEqual([{ page: 'docs/architecture/README.md', entries: ['src/a.ts', 'src/b.ts'] }]);
    expect(check(root)).toEqual([]);
  });

  it('lets a page name a type of another repository that is on the list, and holds the list to the pages', () => {
    put('src/a.ts', 'export class AlphaDesk {}\nexport class MovedHere {}\n');
    put('docs/architecture/README.md', '# Root\n`AlphaDesk` asks `FarDesk` and `MovedHere`.\n');
    put('scripts/arch-docs-elsewhere.json', '["FarDesk", "MovedHere", "NoLonger"]');
    expect(check(root).map((f) => f.text)).toEqual([
      '`MovedHere` is in the code here: take it off the list',
      '`NoLonger` is on no page: take it off the list',
    ]);
  });

  it('finds a type name that is gone, not one that is planned, and a page tied to nothing', () => {
    put('docs/architecture/README.md', '# Root\n`OldDesk` went.\n\n`NewDesk` comes. `⚠ planned`\n');
    expect(check(root).map((f) => `${f.line} ${f.text}`)).toEqual([
      '2 `OldDesk` is nowhere in the code',
      '1 names nothing the code exports, and has no section "## In the code"',
    ]);
  });

  it('finds a decision that is named without a link to its file', () => {
    put('docs/09_architecture_decisions/0007-seven.md', '# 7\n');
    put('docs/architecture/README.md', [
      '# Root',
      '[ADR-0007](../09_architecture_decisions/0007-seven.md) and [why, ADR 0007](../09_architecture_decisions/0007-seven.md#7)',
      'ADR-0007 and ADR 0007, `ADR-0007`',
      '```',
      'ADR-0007',
      '```',
      '[ADR-0008](../09_architecture_decisions/0007-seven.md)',
      '## In the code',
      '',
      NO_FILES,
    ].join('\n'));
    expect(check(root).map((f) => `${f.line} ${f.text}`)).toEqual([
      '3 ADR-0007 is not a link to its file',
      '3 ADR 0007 is not a link to its file',
      '7 ADR-0008 is not a link to its file',
    ]);
  });

  it('finds nothing wrong with the real tree', () => {
    expect(check(repo).map((f) => `${f.page}:${f.line}: ${f.text}`)).toEqual([]);
  });
});
