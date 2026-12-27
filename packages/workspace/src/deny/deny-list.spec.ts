import { describe, expect, it } from 'vitest';
import { growsWithLength } from '../../../../test-support/growth';
import { BUILT_IN_DENIED_FOLDERS, BUILT_IN_DENIED_SECRETS, DENY_PATTERNS_MAX, DenyList, parseWorkspace, readDenyPattern, serializeWorkspace } from '../index';
import type { WorkspaceDefinition } from '../index';

const BUILT_IN_SAMPLES = ['.env', 'config/.env.local', 'certs/server.pem', 'id_rsa', '.ssh/config', '.git/config', 'node_modules/x/index.js', '.npmrc', 'deploy/credentials.json', 'secrets.yaml', 'Blocked-Sites.txt'];

const parsed = (front: string): ReturnType<typeof parseWorkspace> => parseWorkspace(`---\nid: w\nname: W\n${front}\n---\n`, { id: 'w', name: 'W' });

describe('deny patterns (req-676)', () => {
  it('reads the built-in list in the same syntax a workspace uses', () => {
    for (const pattern of [...BUILT_IN_DENIED_FOLDERS, ...BUILT_IN_DENIED_SECRETS]) {
      expect(readDenyPattern(pattern), pattern).toEqual({ ok: true, pattern });
    }
  });

  it('matches a name at any depth, a folder with everything in it, case-insensitively, with either separator', () => {
    const list = new DenyList(['*.sql', 'private/', 'Fixtures', 'config/prod/*.yml', '/top.txt', 'data/**/dump-?.csv']);
    for (const path of ['db/seed.SQL', 'a\\b\\x.sql', 'private/a.md', 'src/Private/deep/x.ts', 'test/fixtures/x.json', 'config/prod/app.yml', 'CONFIG\\PROD\\db.yml', 'top.txt', 'data/dump-1.csv', 'data/a/b/dump-2.csv']) {
      expect(list.kindOf(path), path).toBe('workspace');
    }
    for (const path of ['src/sql.ts', 'privateer/a.md', 'config/dev/app.yml', 'config/prod/sub/app.yml', 'src/top.txt', 'data/dump-10.csv', 'README.md']) {
      expect(list.kindOf(path), path).toBeNull();
    }
  });

  it('keeps the built-in list whatever the workspace adds — and with nothing added', () => {
    const lists = [new DenyList(), new DenyList([]), new DenyList(['*.sql']), new DenyList(['!.env', '!**', '']), new DenyList([42, null, { replace: true }])];
    for (const list of lists) {
      for (const path of BUILT_IN_SAMPLES) {
        expect(list.kindOf(path), path).not.toBeNull();
      }
      expect(list.kindOf('.git/HEAD')).toBe('folder');
      expect(list.kindOf('.env')).toBe('secret');
    }
  });

  it('refuses whole every pattern it cannot read, and reports it', () => {
    const refused = ['!.env', '!secrets/', '', '   ', 'C:/repo/x', '~/x', '//server/x', '../up', 'a/../b', 'a//b', './x', '[a-z].txt', '{a', 'a}', '{a,{b,c}}', '{a}', '{*.x,y}', '*a*b*c*d*e', 'x'.repeat(201), 'a\u0000b'];
    for (const pattern of refused) {
      const reading = readDenyPattern(pattern);
      expect(reading.ok, JSON.stringify(pattern)).toBe(false);
    }
    expect(readDenyPattern(7).ok).toBe(false);
    const list = new DenyList(['!.env', '*.sql', 'a/../b']);
    expect(list.added).toEqual(['*.sql']);
    expect(list.problems).toHaveLength(2);
    expect(list.problems[0]).toContain('only add');
    expect(list.kindOf('.env')).toBe('secret');
  });

  it('uses at most the first patterns of a long list and says so', () => {
    const list = new DenyList(Array.from({ length: DENY_PATTERNS_MAX + 5 }, (_, i) => `f${i}.txt`));
    expect(list.added).toHaveLength(DENY_PATTERNS_MAX);
    expect(list.problems.join(' ')).toContain(`only the first ${DENY_PATTERNS_MAX}`);
  });

  it('answers a hostile pattern over a long path in time that grows with the path', () => {
    const list = new DenyList(['*a*a*a*b', '**/x/**/y/**/z']);
    const pathOf = (size: number): string => `${'a'.repeat(size)}/${'x/'.repeat(size / 4)}end`;
    expect(list.kindOf(pathOf(4000))).toBeNull();
    expect(growsWithLength((path) => list.kindOf(path), pathOf, 4000)).toMatchObject({ linear: true });
  });
});

describe('the workspace definition\'s deny: (req-676)', () => {
  it('round-trips through the writer and the parser', () => {
    const definition: WorkspaceDefinition = { id: 'w', name: 'W', icon: '', color: '', folders: [], deny: ['*.sql', 'private/', 'config/prod/*.yml'], purpose: 'P.' };
    const text = serializeWorkspace(definition);
    expect(text).toContain("deny:\n  - \"*.sql\"\n  - private/\n  - config/prod/*.yml\n");
    expect(parseWorkspace(text, { id: 'w', name: 'W' })).toEqual({ definition, problems: [] });
  });

  it('reads one pattern written as text, and leaves the key out when nothing is added', () => {
    expect(parsed('deny: "*.sql"').definition.deny).toEqual(['*.sql']);
    expect(parsed('deny: []').definition.deny).toBeUndefined();
    expect(serializeWorkspace({ id: 'w', name: 'W', icon: '', color: '', folders: [], deny: [], purpose: '' })).not.toContain('deny');
  });

  it('refuses a map or a switch whole — there is no replace mode — and keeps the good entries of a list', () => {
    for (const front of ['deny:\n  replace: true\n  patterns: ["*.sql"]', 'deny: false', 'deny: 3']) {
      const result = parsed(front);
      expect(result.definition.deny, front).toBeUndefined();
      expect(result.problems.join(' '), front).toContain('only the built-in deny list applies');
    }
    const mixed = parsed('deny:\n  - "*.sql"\n  - "!.env"\n  - "../x"\n  - "*.SQL"');
    expect(mixed.definition.deny).toEqual(['*.sql']);
    expect(mixed.problems).toHaveLength(2);
  });

  it('judges a comment file, set aside or not, by the file it belongs to', () => {
    const list = new DenyList(['/plans/geheim.md']);
    const forms = ['.review.yaml', '.review.json', '.review-orphan.yaml', '.review-orphan-2.yaml', '.review.yaml.review.yaml', '.REVIEW.YAML', '.review.yaml.'];
    for (const form of forms) {
      expect([form, list.kindOf(`plans/geheim.md${form}`), list.runKindOf(`plans/geheim.md${form}`)]).toEqual([form, 'workspace', 'workspace']);
      expect(list.kindOf(`plans/offen.md${form}`)).toBeNull();
    }
    expect(list.kindOf('home/.npmrc.review.yaml')).toBe('secret');
    expect(new DenyList(['*.yaml']).kindOf('plans/offen.md.review.yaml')).toBe('workspace');
  });
});
