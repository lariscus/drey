import { describe, expect, it } from 'vitest';
import { denyBelow } from './deny-below';
import { DenyList } from './deny-list';

const PATTERNS = ['*.dump', '/plan.md', 'app/config/**', 'app/*/secret.md', '**/keys/*.txt', 'a{pp,x}/docs/', 'other/x.md', 'app', 'app/', '**/app/**', 'App/Config', 'config'];
const FILES = ['plan.md', 'x.dump', 'config/prod.yml', 'config/secret.md', 'docs/a.md', 'keys/k.txt', 'deep/keys/k.txt', 'x.md', 'readme.md', 'config/deep/y.md'];

describe('a pattern written for a folder, read from one inside it', () => {
  it.each(['app', 'app/config', 'APP', 'z/app'])('says of every file in %s what it said before', (at) => {
    for (const pattern of PATTERNS) {
      const outer = new DenyList([pattern]);
      const inner = new DenyList(denyBelow(pattern, at));
      expect(inner.problems).toEqual([]);
      for (const file of FILES) {
        expect([pattern, file, inner.kindOf(file)]).toEqual([pattern, file, outer.kindOf(`${at}/${file}`)]);
      }
    }
  });

  it('is nothing for a pattern that leads elsewhere, and itself for the same folder', () => {
    expect(denyBelow('other/x.md', 'app')).toEqual([]);
    expect(denyBelow('other/x.md', '')).toEqual(['other/x.md']);
  });
});
