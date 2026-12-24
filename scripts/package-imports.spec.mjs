import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

/** What the config forbids a file under `packages/` to import, asked for one file of every block that states the rule anew. */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RULE = '@typescript-eslint/no-restricted-imports';
const FLEET = 'packages/tickets-engine/src/fleet';
const FILES = [
  'packages/workspace/src/any.ts',
  'packages/workspace/src/any.spec.ts',
  'packages/drey-service/src/any.ts',
  'packages/tickets-engine/src/services/any.ts',
  'packages/companion/src/any.ts',
  'packages/companion/src/modules/one/any.ts',
  `${FLEET}/chain/any.ts`,
  `${FLEET}/runner/run-state.ts`,
  `${FLEET}/ports/any.ts`,
  `${FLEET}/api/any.ts`,
  `${FLEET}/lease/any.ts`,
  `${FLEET}/runner/compose-pool.ts`,
  `${FLEET}/session/any.ts`,
  `${FLEET}/governor/any.ts`,
  `${FLEET}/routing/any.ts`,
  `${FLEET}/harness/any.ts`,
  `${FLEET}/harness/contract.ts`,
];

const eslint = new ESLint({ cwd: root });

/** Which of the modules `file` may not import. */
async function refused(file, modules) {
  const options = (await eslint.calculateConfigForFile(path.join(root, file))).rules[RULE];
  const config = { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser }, plugins: { '@typescript-eslint': tseslint.plugin }, rules: { [RULE]: options } };
  return modules.filter((from) => new Linter({ cwd: root }).verify(`import type { x } from '${from}';`, [config], path.join(root, file)).length > 0);
}

describe('what a package never imports', () => {
  it.each(FILES)('%s: no Electron module', async (file) => {
    const modules = ['electron', 'electron/main', 'electron/renderer', 'original-fs'];
    expect(await refused(file, modules)).toEqual(modules);
  });

  it.each(FILES)('%s: nothing of libs/, by its path or its alias', async (file) => {
    const modules = ['../../../libs/mission-ui/src/toast', '@mission-ui/toast', '@angular-text/x', '@markdown-surface/x', '@cards/x', '@board-surface/x'];
    expect(await refused(file, modules)).toEqual(modules);
  });

  it('still takes its own files, shared/ and a library', async () => {
    expect(await refused('packages/workspace/src/any.ts', ['./own', '../../../shared/llm', 'yaml', 'node:fs'])).toEqual([]);
  });
});
