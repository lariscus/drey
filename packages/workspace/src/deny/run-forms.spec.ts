import { describe, expect, it } from 'vitest';
import { denyUnreadable, readDenyPattern } from './deny-pattern';
import { DenyList } from './deny-list';
import { ReadGate } from './read-gate';
import { RUN_DENY_NAMES, RUN_DENY_UNLESS_SOURCE, runDenyFormsOf } from './run-forms';

/** D-321: the one secret list as a crew run's harness rules take it, and the gate's reading for a run. */
describe('the run forms of the deny list', () => {
  it('spell out every {…} group of the built-in list, lower case, and keep the credential folders', () => {
    expect(RUN_DENY_NAMES).toEqual(expect.arrayContaining(['.env*', '*.env', 'id_ed25519.pub', '*tokens.yaml', 'secrets.properties', '.ssh', '.drey-engine']));
    expect(RUN_DENY_NAMES.some((name) => /[{}]/.test(name))).toBe(false);
    expect(RUN_DENY_NAMES).not.toContain('.git');
    expect(RUN_DENY_NAMES).not.toContain('node_modules');
    expect(RUN_DENY_UNLESS_SOURCE).toEqual(['credentials.*', '.credentials.*', 'secret.*', 'secrets.*', '.secret.*', '.secrets.*']);
  });

  it("read a workspace's pattern as rooted or at any depth, with its product of forms", () => {
    expect(runDenyFormsOf('Docs/{a,b}/*.{md,txt}')).toEqual({ rooted: true, forms: ['docs/a/*.md', 'docs/a/*.md.review*', 'docs/a/*.txt', 'docs/a/*.txt.review*', 'docs/b/*.md', 'docs/b/*.md.review*', 'docs/b/*.txt', 'docs/b/*.txt.review*'] });
    expect(runDenyFormsOf('*.SQL')).toEqual({ rooted: false, forms: ['*.sql', '*.sql.review*'] });
    expect(runDenyFormsOf('/private/')).toEqual({ rooted: true, forms: ['private'] });
  });

  it("close the comment files of a denied file with it; a pattern that takes them already gets no second form", () => {
    expect(runDenyFormsOf('/plans/geheim.md')).toEqual({ rooted: true, forms: ['plans/geheim.md', 'plans/geheim.md.review*'] });
    expect(runDenyFormsOf('geheim*')?.forms).toEqual(['geheim*']);
    expect(runDenyFormsOf('plans/**')?.forms).toEqual(['plans/**']);
  });

  it('refuse a pattern that spells more forms than a harness can take', () => {
    const wide = Array.from({ length: 4 }, () => `{${Array.from({ length: 5 }, (_, i) => `x${i}`).join(',')}}`).join('/');
    expect(readDenyPattern(wide).ok).toBe(true);
    expect(runDenyFormsOf(wide)).toBeNull();
  });
});

describe("the gate's reading for a crew run (runRefusal)", () => {
  const gate = ReadGate.of(['docs/private/**', '*.sql']);

  it.each(['.env', 'app/.ENV.local', '.env.example', 'prod.env', 'keys/id_rsa', 'deploy/server.pem', 'credentials.md', '.aws/config', '.env::$DATA', 'id_rsa.'])('%s is closed', (path) => {
    expect(gate.runRefusal(path)).not.toBeNull();
  });

  it.each(['src/credentials.ts', 'secret.py', 'node_modules/x/index.js', '.git/HEAD', 'logo.png', 'process.env.ts', 'docs/public/a.md'])('%s stays open', (path) => {
    expect(gate.runRefusal(path)).toBeNull();
  });

  it("closes the workspace's own patterns, rooted and at any depth", () => {
    expect(gate.runRefusal('docs/private/plan.md')?.kind).toBe('workspace');
    expect(gate.runRefusal('db/seed.SQL')?.kind).toBe('workspace');
  });

  it('refuses every path when the lists could not be read', () => {
    expect(ReadGate.UNREAD.runRefusal('src/a.ts')?.kind).toBe('unread');
  });
});

describe('denyUnreadable', () => {
  it("is true for every problem of a definition's deny list", () => {
    const list = new DenyList(['!keep', 'ok/**', '', 42]);
    expect(list.problems.length).toBeGreaterThan(0);
    expect(denyUnreadable(list.problems)).toBe(true);
    expect(denyUnreadable(['"deny" is not a list of patterns; only the built-in deny list applies.'])).toBe(true);
  });

  it('is false for problems of other keys', () => {
    expect(denyUnreadable(['"pia.default" is not one of …'])).toBe(false);
    expect(denyUnreadable([])).toBe(false);
  });
});
