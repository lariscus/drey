import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

const FIXTURES = path.resolve(__dirname, '..');
const REPO = path.resolve(FIXTURES, '..', '..');

/** Every file `from` imports, itself included, as far as the imports are relative. */
function closure(from: string, seen = new Set<string>()): Set<string> {
  if (seen.has(from)) {
    return seen;
  }
  seen.add(from);
  for (const [, specifier] of fs.readFileSync(from, 'utf8').matchAll(/from '(\.[^']+)'/g)) {
    const target = path.resolve(path.dirname(from), specifier);
    const file = [target, `${target}.ts`, path.join(target, 'index.ts')].find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
    expect(file, `${from} imports ${specifier}`).toBeDefined();
    closure(file as string, seen);
  }
  return seen;
}

describe('the e2e kit', () => {
  it('needs no file of Crew, of the app or of its service', () => {
    const files = [...closure(path.join(FIXTURES, 'kit', 'index.ts'))].map((file) => path.relative(REPO, file).replaceAll('\\', '/'));
    expect(files.filter((file) => !/^(e2e\/fixtures|plugins\/terminal\/main)\/|^scripts\/optional-plugins\.json$/.test(file))).toEqual([]);
  });

  it('needs none of the fixtures Crew keeps beside it', () => {
    const files = [...closure(path.join(FIXTURES, 'kit', 'index.ts'))].map((file) => path.basename(file));
    expect(files.filter((file) => /^(drey|scripted-|crew-|board-|service-)/.test(file))).toEqual(['drey-test.ts']);
  });
});
