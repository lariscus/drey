import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = path.join(import.meta.dirname, 'typecheck.mjs');
const tsconfig = (more = {}, include = ['src/*.ts']) => JSON.stringify({ compilerOptions: { strict: true, types: [], module: 'preserve', isolatedModules: true, ...more }, include });

describe('npm run typecheck', () => {
  let root;
  const cache = () => path.join(root, '.check-cache', 'typecheck');
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  const check = (...args) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [SCRIPT, '--root', root, '--jobs', '2', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
      let text = '';
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (text += chunk));
      child.on('close', (status) => resolve({ status, text, errors: [...text.matchAll(/^(\S+)\(\d+,\d+\): error (TS\d+)/gm)].map(([, file, code]) => `${file} ${code}`) }));
    });

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'drey-typecheck-'));
    write('scripts/typecheck-projects.json', '["tsconfig.json", "app/tsconfig.json"]');
    write('tsconfig.json', tsconfig());
    write('app/tsconfig.json', tsconfig({}, ['*.ts']));
    write('src/count.ts', 'export const count = 1;\n');
    write('src/twice.ts', "import { count } from './count';\nexport const twice = { of: count };\n");
    write('src/use.ts', "import { twice } from './twice';\nexport const sum: number = twice.of;\n");
    write('app/main.ts', 'export const main = 1;\n');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('an error stays red on the next run, which reads it from the cache, and is gone when it is put right', async () => {
    write('src/use.ts', "export const sum: number = 'text';\n");
    const first = await check();
    expect(first).toMatchObject({ status: 1, errors: ['src/use.ts TS2322'] });
    expect(await check()).toMatchObject({ status: 1, errors: first.errors });
    write('src/use.ts', 'export const sum: number = 1;\n');
    expect(await check()).toMatchObject({ status: 0, errors: [] });
  });

  it('a change is found two files on, where nothing changed, also under isolatedModules', async () => {
    expect((await check()).status).toBe(0);
    write('src/count.ts', "export const count = 'one';\n");
    expect(await check()).toMatchObject({ status: 1, errors: ['src/use.ts TS2322'] });
    expect(await check()).toMatchObject({ status: 1, errors: ['src/use.ts TS2322'] });
  });

  it('a deleted file, a new file that takes its place and a changed global type are noticed', async () => {
    write('src/globals.d.ts', 'interface Shape { size: number }\n');
    write('src/shape.ts', 'export const size = (shape: Shape): number => shape.size;\n');
    expect((await check()).status).toBe(0);
    write('src/globals.d.ts', 'interface Shape { size: string }\n');
    expect(await check()).toMatchObject({ status: 1, errors: ['src/shape.ts TS2322'] });
    rmSync(path.join(root, 'src', 'globals.d.ts'));
    expect(await check()).toMatchObject({ status: 1, errors: ['src/shape.ts TS2304'] });
    rmSync(path.join(root, 'src', 'shape.ts'));
    rmSync(path.join(root, 'src', 'count.ts'));
    expect(await check()).toMatchObject({ status: 1, errors: ['src/twice.ts TS2307'] });
    write('src/count/index.ts', "export const count = 'one';\n");
    expect(await check()).toMatchObject({ status: 1, errors: ['src/use.ts TS2322'] });
  });

  it('a changed option counts, in the project or in what it extends', async () => {
    write('src/loose.ts', 'export function first(list) {\n  return list;\n}\n');
    write('base.json', '{ "compilerOptions": { "strict": false, "types": [], "module": "preserve" } }');
    write('tsconfig.json', '{ "extends": "./base.json", "include": ["src/*.ts"] }');
    expect((await check()).status).toBe(0);
    write('base.json', '{ "compilerOptions": { "strict": true, "types": [], "module": "preserve" } }');
    expect(await check()).toMatchObject({ status: 1, errors: ['src/loose.ts TS7006'] });
  });

  it('a kept file that was changed or cut off is not used', async () => {
    write('src/use.ts', "export const sum: number = 'text';\n");
    await check();
    const kept = readdirSync(cache()).map((name) => path.join(cache(), name));
    expect(kept).toHaveLength(2);
    for (const file of kept) {
      const text = readFileSync(file, 'utf8');
      const { semanticDiagnosticsPerFile: errors, ...rest } = JSON.parse(text.slice(text.indexOf('\n')));
      if (file.includes('app+')) continue;
      expect(errors).toHaveLength(1);
      writeFileSync(file, `${text.slice(0, text.indexOf('\n'))}\n${JSON.stringify(rest)}`);
    }
    expect((await check()).errors).toEqual(['src/use.ts TS2322']);
    for (const file of kept) writeFileSync(file, readFileSync(file, 'utf8').slice(0, 400));
    expect((await check()).errors).toEqual(['src/use.ts TS2322']);
  });

  it('two runs of one checkout at once both see the error, and leave a whole cache behind', async () => {
    write('src/use.ts', "export const sum: number = 'text';\n");
    const both = await Promise.all([check(), check()]);
    expect(both.map(({ status }) => status)).toEqual([1, 1]);
    expect(readdirSync(cache()).filter((name) => !name.endsWith('.kept'))).toEqual([]);
    expect((await check()).errors).toEqual(['src/use.ts TS2322']);
  });

  it('prints every project whole in the order of the list, and keeps nothing without the cache', async () => {
    write('src/use.ts', "export const sum: number = 'text';\n");
    write('app/main.ts', 'export const main: string = 1;\nexport const more: string = 2;\n');
    const { status, errors } = await check('--no-cache');
    expect({ status, errors }).toEqual({ status: 1, errors: ['src/use.ts TS2322', 'app/main.ts TS2322', 'app/main.ts TS2322'] });
    expect(() => readdirSync(cache())).toThrow();
  });
});
