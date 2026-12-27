import { describe, expect, it } from 'vitest';
import { isPackageLine, packageCount } from './downloads';

describe('how far npm is with the packages', () => {
  it('counts what was fetched, not what npm looks up first', () => {
    const lines = ['npm http cache yaml@https://registry.npmjs.org/yaml/-/yaml-2.9.1.tgz 0ms (cache hit)', 'npm http fetch GET 200 https://registry.npmjs.org/yaml/-/yaml-2.9.1.tgz 467ms (cache miss)', 'npm http fetch GET 200 https://registry.npmjs.org/yaml 90ms (cache miss)', 'added 401 packages in 16s'];
    expect(lines.map(isPackageLine)).toEqual([false, true, false, false]);
  });

  it('expects only the packages for this computer', () => {
    const packages = { '': {}, a: { resolved: 'x' }, b: { resolved: 'x', os: [process.platform], cpu: [process.arch] }, c: { resolved: 'x', os: ['sunos'] }, d: { resolved: 'x', os: ['!' + process.platform] }, e: { resolved: 'x', os: ['!sunos'] }, f: { link: true } };
    expect(packageCount(JSON.stringify({ packages }))).toBe(3);
  });
});
