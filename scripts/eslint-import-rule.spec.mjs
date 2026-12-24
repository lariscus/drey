import { existsSync } from 'node:fs';
import path from 'node:path';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

/** The layer rules of `eslint.config.mjs` as they stand there, asked for every form an import can take. */
const root = path.resolve(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: root });
const RULES = ['@typescript-eslint/no-restricted-imports', 'no-restricted-imports', 'inline-imports/no-restricted'];

async function reports(file, code) {
  const { rules, plugins } = await eslint.calculateConfigForFile(path.join(root, file));
  const config = { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser }, plugins, rules: Object.fromEntries(RULES.filter((name) => rules[name]).map((name) => [name, rules[name]])) };
  return new Linter({ cwd: root }).verify(code, [config], path.join(root, file)).length;
}

const FORMS = (from) => [
  `import { x } from '${from}';`,
  `export * from '${from}';`,
  `void import('${from}');`,
  `type X = import('${from}').X;`,
  `const x = require('${from}');`,
  `vi.mock('${from}', () => ({}));`,
];

/** One file of every part with layer rules, and what it may not reach. */
const CASES = [
  ['packages/workspace/src/a.ts', 'electron'],
  ['packages/tickets-engine/src/fleet/ports/a.ts', 'node:fs'],
  ['packages/companion/src/a.ts', '../../tickets-engine/src/index'],
  ['shared/a.ts', '../electron/main'],
  ['electron/a.ts', '../src/app/x'],
  ['src/app/a.ts', '../../electron/main'],
  ['libs/cards/src/a.ts', '@angular/core'],
  ['plugins/git/main/a.ts', '../../../electron/main'],
  ['plugins/git/renderer/a.ts', 'node:fs'],
].filter(([file]) => existsSync(path.join(root, path.dirname(file))));

describe('the layer rules see every form of import', () => {
  it.each(CASES)('%s: never %s', async (file, from) => {
    for (const code of FORMS(from)) {
      expect(await reports(file, code), code).toBeGreaterThan(0);
    }
  });

  it('take a type where only the type is allowed, and a name nobody can read', async () => {
    const file = 'plugins/git/main/a.ts';
    expect(await reports(file, "type View = import('@codemirror/view').EditorView;")).toBe(0);
    expect(await reports(file, "void import('@codemirror/view');")).toBe(1);
    expect(await reports(file, 'void import(name); require(name); other(\'electron\');')).toBe(0);
  });
});
