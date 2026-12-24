import { describe, expect, it } from 'vitest';
import { configScope, scopeHolds, stripJsonComments, typecheckedSuites } from './test-affected-typecheck.mjs';

const CONFIGS = {
  'tsconfig.json': { compilerOptions: {}, files: [] },
  'tsconfig.app.json': { extends: './tsconfig.json', include: ['src/**/*.ts'], exclude: ['src/**/*.spec.ts'] },
  'libs/lib/tsconfig.json': { extends: '../../tsconfig.json', include: ['src/**/*.ts', '../../shared/**/*.d.ts'] },
  'apps/mc/tsconfig.spec.json': { extends: '../../tsconfig.json', include: ['src/**/*.spec.ts'] },
};
const readJson = (p) => {
  if (!(p in CONFIGS)) throw new Error(`no ${p}`);
  return CONFIGS[p];
};

describe('the suites npm run typecheck holds', () => {
  it('strips comments but not a glob inside a string', () => {
    expect(JSON.parse(stripJsonComments('/* c */ { "include": ["src/**/*.ts"] // x\n}'))).toEqual({ include: ['src/**/*.ts'] });
  });

  it('roots include and exclude at the config, following extends for what it leaves out', () => {
    const lib = configScope(readJson, 'libs/lib/tsconfig.json');
    expect(scopeHolds(lib, 'libs/lib/src/a.spec.ts')).toBe(true);
    expect(scopeHolds(lib, 'shared/x.d.ts')).toBe(true);
    expect(scopeHolds(lib, 'src/a.spec.ts')).toBe(false);
    expect(scopeHolds(configScope(readJson, 'tsconfig.app.json'), 'src/a.spec.ts')).toBe(false);
  });

  it('a suite is typechecked when a listed config holds every spec of it', () => {
    const suites = [
      { name: 'drey', specs: ['src/a.spec.ts'] },
      { name: 'lib', specs: ['libs/lib/src/a.spec.ts', 'libs/lib/src/b.spec.ts'] },
      { name: 'mc', specs: ['apps/mc/src/a.spec.ts'] },
    ];
    expect([...typecheckedSuites(suites, ['tsconfig.app.json', 'libs/lib/tsconfig.json'], readJson)]).toEqual(['lib']);
    expect([...typecheckedSuites(suites, ['tsconfig.app.json', 'libs/lib/tsconfig.json', 'apps/mc/tsconfig.spec.json'], readJson)]).toEqual(['lib', 'mc']);
  });

  it('must not narrow: a config that will not read leaves every suite on the type graph', () => {
    expect([...typecheckedSuites([{ name: 'lib', specs: ['libs/lib/src/a.spec.ts'] }], ['libs/lib/tsconfig.json', 'gone.json'], readJson)]).toEqual([]);
  });
});
