import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = path.join(import.meta.dirname, 'lint.mjs');
const CONFIG = `import tseslint from ${JSON.stringify(import.meta.resolve('typescript-eslint'))};
export default [{
  files: ['**/*.ts'],
  plugins: { '@typescript-eslint': tseslint.plugin },
  languageOptions: { parser: tseslint.parser, parserOptions: { project: ['shared/tsconfig.json', 'src/tsconfig.json'], tsconfigRootDir: import.meta.dirname } },
  rules: { '@typescript-eslint/no-floating-promises': 'error' },
}];
`;

describe('npm run lint', () => {
  let root;
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  const lint = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, '--root', root, '--jobs', '2', ...args], { encoding: 'utf8' });
    return { status, text: stdout + stderr };
  };

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'drey-lint-'));
    write('eslint.config.mjs', CONFIG);
    for (const part of ['shared', 'src']) write(`${part}/tsconfig.json`, '{ "compilerOptions": { "strict": true, "types": [], "module": "preserve" }, "include": ["*.ts"] }');
    write('shared/save.ts', 'export function save(): void {}\n');
    write('src/caller.ts', "import { save } from '../shared/save';\nexport function run(): void {\n  save();\n}\n");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('finds what a change in one file breaks in another that did not change', () => {
    expect(lint()).toMatchObject({ status: 0, text: expect.stringContaining('2 file(s)') });
    write('shared/save.ts', 'export async function save(): Promise<void> {}\n');
    const after = lint();
    expect(after.status).toBe(1);
    expect(after.text).toMatch(/caller\.ts[\s\S]*3:3\s+error\s+Promises must be awaited/);
    expect(lint('src/caller.ts').status).toBe(1);
    expect(lint('shared/save.ts').status).toBe(0);
  });

  it('is red for a file that does not parse and one in no project, and refuses a name that is no file', () => {
    write('src/deep/lost.ts', 'export const lost = 1;\n');
    expect(lint('src/deep/lost.ts')).toMatchObject({ status: 1, text: expect.stringContaining('parserOptions.project') });
    write('src/deep/lost.ts', 'export const = ;\n');
    expect(lint().status).toBe(1);
    expect(lint('src/gone.ts')).toMatchObject({ status: 2, text: expect.stringContaining('no file of this checkout') });
  });

  it('is red when a part ends without a result', () => {
    write('eslint.config.mjs', `${CONFIG}\nif (process.argv[1].endsWith('lint-worker.mjs')) process.exit(0);\n`);
    expect(lint()).toMatchObject({ status: 1, text: expect.stringContaining('no result') });
  });
});
