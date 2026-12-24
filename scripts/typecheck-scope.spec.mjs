import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectsReaching } from './typecheck-scope.mjs';

describe('the projects a file can break', () => {
  let root;
  const projects = ['electron/tsconfig.json', 'tsconfig.app.json', 'plugins/tsconfig.json'];
  const reaching = (...files) => projectsReaching({ ts, root, projects, files });

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'drey-scope-'));
    const tree = {
      'tsconfig.json': '{ "compilerOptions": { "paths": {} }, "files": [] }',
      'electron/tsconfig.json': '{ "include": ["*.ts"] }',
      'tsconfig.app.json': '{ "include": ["src/**/*.ts"] }',
      'plugins/tsconfig.json': '{ "include": ["**/*.ts"] }',
      'electron/main.ts': "import './deep/part';\n",
      'electron/deep/part.ts': "import '../../shared/both';\n",
      'src/app.ts': "import '../shared/both';\n",
      'shared/both.ts': 'export {};\n',
      'plugins/a/one.ts': 'export {};\n',
      'plugins/a/keys.d.ts': 'interface Key {}\n',
    };
    for (const [file, text] of Object.entries(tree)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), text);
    }
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('are those that name it and those that reach it over any number of imports', () => {
    expect(reaching('plugins/a/one.ts')).toEqual(['plugins/tsconfig.json']);
    expect(reaching('electron/deep/part.ts')).toEqual(['electron/tsconfig.json']);
    expect(reaching('shared/both.ts')).toEqual(['electron/tsconfig.json', 'tsconfig.app.json']);
  });

  it('are all of them for a deleted file, a configuration, a declaration file or a name nobody knows', () => {
    for (const file of ['shared/gone.ts', 'tsconfig.json', 'package.json', 'plugins/a/keys.d.ts']) expect(reaching(file)).toEqual(projects);
  });

  it('are none for files without types', () => {
    expect(reaching('docs/a.md', 'src/styles.css', 'scripts/x.mjs')).toEqual([]);
  });
});
