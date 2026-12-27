import { describe, expect, it } from 'vitest';
import { lockFor } from './lock-file.mjs';

const packages = {
  '': { name: 'drey' },
  'node_modules/a': { version: '1.0.0', integrity: 'sha512-a', dev: true, dependencies: { b: '1' }, optionalDependencies: { native: '1', gone: '1' }, peerDependencies: { peer: '1', maybe: '1' }, peerDependenciesMeta: { maybe: { optional: true } } },
  'node_modules/a/node_modules/b': { version: '2.0.0', devOptional: true, dependencies: { shared: '1' } },
  'node_modules/b': { version: '1.0.0' },
  'node_modules/shared': { version: '1.0.0' },
  'node_modules/native': { version: '1.0.0', optional: true, dependencies: { shared: '1', deep: '1' } },
  'node_modules/deep': { version: '1.0.0', peer: true },
  'node_modules/peer': { version: '1.0.0' },
  'node_modules/maybe': { version: '1.0.0' },
  'node_modules/unrelated': { version: '1.0.0' },
};
const lock = (devDependencies) => lockFor({ name: 'mine', version: '0.0.0', devDependencies }, { lockfileVersion: 3, packages });

describe('the lock file of a new plugin', () => {
  it('holds what the named packages need, from where Node finds it, with their checksums', () => {
    const made = lock({ a: '1.0.0' });
    expect(Object.keys(made.packages)).toEqual(['', 'node_modules/a', 'node_modules/a/node_modules/b', 'node_modules/deep', 'node_modules/native', 'node_modules/peer', 'node_modules/shared']);
    expect(made.packages['node_modules/a']).toMatchObject({ version: '1.0.0', integrity: 'sha512-a', dev: true });
    expect(made.packages['']).toEqual({ name: 'mine', version: '0.0.0', devDependencies: { a: '1.0.0' } });
  });

  it('marks as optional only what nothing else needs', () => {
    const { packages: made } = lock({ a: '1.0.0' });
    expect(Object.keys(made).filter((place) => made[place].optional)).toEqual(['node_modules/deep', 'node_modules/native']);
  });

  it('is refused when a package is missing or of another version', () => {
    expect(() => lock({ absent: '1.0.0' })).toThrow('has no absent');
    expect(() => lock({ b: '3.0.0' })).toThrow('b is installed in 3.0.0');
  });
});
