import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { barrelRule, crossedModule } from './eslint-barrel-rule.mjs';

/** `app/a` and `app/b` are modules, `app/b/inner` one inside `b`, `app/plain` is a folder without an index. */
let root;
beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'drey-barrel-'));
  for (const file of ['app/a/index.ts', 'app/a/x.ts', 'app/b/index.ts', 'app/b/y.ts', 'app/b/inner/index.ts', 'app/b/inner/z.ts', 'app/plain/p.ts', 'app/main.ts', 'other/m/index.ts', 'other/m/n.ts']) {
    mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(root, file), '');
  }
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** The module an import in `file` wrongly reaches into, or null. */
function reached(file, code, open = [], entries = []) {
  const messages = new Linter({ cwd: root }).verify(
    code,
    [{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser }, plugins: { drey: { rules: { barrel: barrelRule } } }, rules: { 'drey/barrel': ['error', { root, parts: ['app'], open, entries }] } }],
    path.join(root, file),
  );
  return messages.map(({ message }) => /`(.*?)`/.exec(message)?.[1] ?? message)[0] ?? null;
}

describe('the module barrel rule', () => {
  it('refuses a file inside a module, by any form of import', () => {
    for (const code of ["import { x } from './a/x';", "import { x } from './a/x.js';", "import { x } from './a/x.ts';", "import x = require('./a/x');", "export { x } from './a/x';", "export * from './a/x';", "void import('./a/x');"]) {
      expect(reached('app/main.ts', code), code).toBe('app/a');
    }
  });

  it('takes the barrel, a folder without one, a file that is not there and a package', () => {
    for (const from of ['./a', './a/index', './plain/p', './nowhere/x', 'rxjs/operators']) {
      expect(reached('app/main.ts', `import { x } from '${from}';`), from).toBeNull();
    }
  });

  it('lets the files of a module reach each other, but not into the next module', () => {
    expect(reached('app/b/y.ts', "import { z } from './index';")).toBeNull();
    expect(reached('app/a/x.ts', "import { y } from '../b/y';")).toBe('app/b');
  });

  it('holds a module inside a module to both borders', () => {
    expect(reached('app/b/y.ts', "import { z } from './inner/z';")).toBe('app/b/inner');
    expect(reached('app/b/inner/z.ts', "import { y } from '../y';")).toBeNull();
    expect(reached('app/main.ts', "import { z } from './b/inner';")).toBe('app/b');
  });

  it('takes the index of a second entry, and nothing beside it', () => {
    expect(reached('app/main.ts', "import { z } from './b/inner';", [], ['app/b/inner'])).toBeNull();
    expect(reached('app/main.ts', "import { z } from './b/inner/z';", [], ['app/b/inner'])).toBe('app/b');
  });

  it('leaves alone what is open, with the modules inside, and other parts', () => {
    expect(reached('app/main.ts', "import { z } from './b/inner/z';", ['app/b'])).toBeNull();
    expect(reached('app/main.ts', "import { n } from '../other/m/n';")).toBeNull();
  });
});

describe('the repository', () => {
  it('holds every base file to the rule, those inside a module too', async () => {
    const repo = path.resolve(import.meta.dirname, '..');
    const eslint = new ESLint({ cwd: repo });
    for (const file of ['src/app/plugin-host/plugin-api-impl.ts', 'src/app/dock/dock.ts', 'electron/mcp/index.ts', 'shared/llm/llm.ts', 'src/app/app.ts']) {
      const rule = (await eslint.calculateConfigForFile(path.join(repo, file))).rules['drey/module-barrel'];
      expect(rule?.[0], file).toBe(2);
    }
  });

  it('holds shared/conversation to its barrel and its vault store', async () => {
    const repo = path.resolve(import.meta.dirname, '..');
    const file = path.join(repo, 'electron/main.ts');
    const [, options] = (await new ESLint({ cwd: repo }).calculateConfigForFile(file)).rules['drey/module-barrel'];
    const into = (specifier) => crossedModule(options, file, specifier);
    expect(into('../shared/conversation/attachments')).toBe('shared/conversation');
    expect(into('../shared/conversation/vault-store/vault-chat-note-store')).toBe('shared/conversation');
    expect(into('../shared/conversation')).toBeNull();
    expect(into('../shared/conversation/vault-store')).toBeNull();
  });
});
