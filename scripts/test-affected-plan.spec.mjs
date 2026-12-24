import { describe, expect, it } from 'vitest';
import { globToRegExp, resolveSpecifier, specifiersOf } from './test-affected-graph.mjs';
import { planAffected } from './test-affected-plan.mjs';

const SUITES = ['drey', 'mission-control', 'service-window', 'mission-ui', 'markdown-surface', 'cards'];

function ctx(overrides = {}) {
  return {
    importersOf: () => [],
    angularSuitesFor: () => [],
    angularSuiteNames: SUITES,
    treeReaders: ['shared/i18n/literal-guard.spec.ts'],
    mentions: () => [],
    deleted: new Set(),
    ...overrides,
  };
}

const ids = (plan) => plan.steps.map((s) => s.id);
const step = (plan, id) => plan.steps.find((s) => s.id === id);

describe('planAffected', () => {
  it('always typechecks and checks cycles, even for a docs-only change', () => {
    const plan = planAffected(['docs/manual/manual.md'], ctx());
    expect(ids(plan)).toEqual(['typecheck', 'cycles']);
  });

  it('a plugin file selects lint, a related vitest run and no Angular suite', () => {
    const plan = planAffected(['plugins/tags/main/rename.ts'], ctx({ importersOf: () => ['plugins/tags/main/index.ts'] }));
    expect(step(plan, 'lint').files).toEqual(['plugins/tags/main/index.ts', 'plugins/tags/main/rename.ts']);
    expect(step(plan, 'vitest').mode).toBe('related');
    expect(step(plan, 'vitest').files).toContain('plugins/tags/main/rename.ts');
    expect(ids(plan).some((i) => i.startsWith('angular:'))).toBe(false);
  });

  it('always adds the disk-reading specs to a related run', () => {
    const plan = planAffected(['plugins/tags/main/rename.ts'], ctx());
    expect(step(plan, 'vitest').files).toContain('shared/i18n/literal-guard.spec.ts');
  });

  it('a shared/ file selects only the suites that reach it, none when none does', () => {
    expect(ids(planAffected(['shared/vault-tools/read.ts'], ctx())).filter((i) => i.startsWith('angular:'))).toEqual([]);
    const plan = planAffected(['shared/i18n/catalog.ts'], ctx({ angularSuitesFor: () => ['drey', 'service-window'] }));
    expect(ids(plan).filter((i) => i.startsWith('angular:'))).toEqual(['angular:drey', 'angular:service-window']);
  });

  it('a src/ file selects only the suites that reach it', () => {
    const plan = planAffected(['src/app/a.ts'], ctx({ angularSuitesFor: () => ['drey'] }));
    expect(ids(plan).filter((i) => i.startsWith('angular:'))).toEqual(['angular:drey']);
  });

  it('a lib file selects the dependent suites the graph reports', () => {
    const plan = planAffected(['libs/mission-ui/src/x.ts'], ctx({ angularSuitesFor: () => ['mission-control', 'mission-ui'] }));
    expect(ids(plan).filter((i) => i.startsWith('angular:'))).toEqual(['angular:mission-control', 'angular:mission-ui']);
  });

  it.each(['package.json', 'package-lock.json', 'vitest.plugins.config.mts', 'tsconfig.app.json', 'libs/mission-ui/tsconfig.spec.json', 'eslint.config.mjs', 'scripts/test.mjs', 'angular.json'])(
    'machinery %s falls back to everything',
    (file) => {
      const plan = planAffected([file], ctx());
      expect(plan.machinery).toBe(true);
      expect(step(plan, 'lint').files).toBe('all');
      expect(step(plan, 'vitest').mode).toBe('full');
      expect(ids(plan).filter((i) => i.startsWith('angular:'))).toHaveLength(6);
    },
  );

  it.each(['plugins/tags/plugin.json', 'shared/generated/table.ts'])('graph-blind %s runs the full vitest suite', (file) => {
    const plan = planAffected([file], ctx());
    expect(step(plan, 'vitest').mode).toBe('full');
    expect(plan.machinery).toBe(false);
  });

  it('a changed non-ts file pulls in the specs that name it', () => {
    const plan = planAffected(['shared/i18n/catalog/en.json'], ctx({ mentions: (name) => (name === 'en.json' ? ['shared/i18n/catalog.spec.ts'] : []) }));
    expect(step(plan, 'vitest').files).toContain('shared/i18n/catalog.spec.ts');
  });

  it('skips deleted files in lint and vitest input', () => {
    const plan = planAffected(['plugins/a/old.ts', 'plugins/a/new.ts'], ctx({ deleted: new Set(['plugins/a/old.ts']) }));
    expect(step(plan, 'lint').files).toEqual(['plugins/a/new.ts']);
    expect(step(plan, 'vitest').files).not.toContain('plugins/a/old.ts');
  });

  it('lints everything when the changed files and importers exceed the cap', () => {
    const many = Array.from({ length: 301 }, (_, i) => `plugins/a/f${i}.ts`);
    expect(step(planAffected(many, ctx()), 'lint').files).toBe('all');
  });

  describe('a changed string catalog stands for the files naming a changed key', () => {
    const EN = 'shared/i18n/catalog/en.json';
    const NAMER = 'src/app/history/history.service.ts';
    const suites = { [EN]: ['drey', 'mission-control', 'service-window'], [NAMER]: ['drey'] };
    const catalogCtx = (namers) =>
      ctx({
        catalogNamers: (p) => (p === EN ? namers : undefined),
        angularSuitesFor: (p) => suites[p] ?? [],
        mentions: (name) => (name === 'en.json' ? ['shared/i18n/catalog.spec.ts'] : []),
      });

    it('vitest gets the namers instead of the catalog; the guards and the specs naming the file stay in', () => {
      const files = step(planAffected([EN], catalogCtx([NAMER])), 'vitest').files;
      expect(files).toEqual([NAMER, 'shared/i18n/catalog.spec.ts', 'shared/i18n/literal-guard.spec.ts']);
    });

    it('only the Angular suites reaching a namer run', () => {
      const plan = planAffected([EN], catalogCtx([NAMER]));
      expect(ids(plan).filter((i) => i.startsWith('angular:'))).toEqual(['angular:drey']);
      expect(step(plan, 'angular:drey').reason).toBe(`reaches ${NAMER} (names a changed key of ${EN})`);
    });

    it('must not narrow: when the rule cannot tell (null) the catalog selects as before', () => {
      const plan = planAffected([EN], catalogCtx(null));
      expect(step(plan, 'vitest').files).toContain(EN);
      expect(ids(plan).filter((i) => i.startsWith('angular:'))).toEqual(['angular:drey', 'angular:mission-control', 'angular:service-window']);
    });

    it('the opt-in specs are asked about the namers, not about the catalog', () => {
      const seen = [];
      planAffected([EN], { ...catalogCtx([NAMER]), optIn: (_changed, reachable) => seen.push(...reachable) });
      expect(seen).toEqual([NAMER]);
    });
  });

  describe('a type-only change (same emit) is no runtime change for vitest', () => {
    const PROTOCOL = 'packages/tickets-engine/src/fleet/protocol.ts';
    const typeOnlyCtx = (extra = {}) => ctx({ runtimeUnchanged: (p) => p === PROTOCOL, angularSuitesFor: (p) => (p === PROTOCOL ? ['drey', 'mission-ui'] : []), ...extra });

    it('is not handed to vitest related and does not reach the opt-in specs', () => {
      const seen = [];
      const plan = planAffected([PROTOCOL, 'plugins/tags/main/rename.ts'], typeOnlyCtx({ optIn: (_changed, reachable) => seen.push(...reachable) }));
      expect(step(plan, 'vitest').files).toEqual(['plugins/tags/main/rename.ts', 'shared/i18n/literal-guard.spec.ts']);
      expect(seen).toEqual(['plugins/tags/main/rename.ts']);
    });

    it('must not narrow: it is still linted, the guards still run, and the Angular suites still see it', () => {
      const plan = planAffected([PROTOCOL], typeOnlyCtx());
      expect(step(plan, 'lint').files).toEqual([PROTOCOL]);
      expect(step(plan, 'vitest').files).toEqual(['shared/i18n/literal-guard.spec.ts']);
      expect(ids(plan).filter((i) => i.startsWith('angular:'))).toEqual(['angular:drey', 'angular:mission-ui']);
    });
  });

  describe('a suite whose specs the typecheck holds leaves a type-only change out', () => {
    const PROTOCOL = 'packages/tickets-engine/src/fleet/protocol.ts';
    const RUNTIME = 'packages/tickets-engine/src/fleet/governor.ts';
    const reach = { [PROTOCOL]: ['drey', 'mission-ui'], [RUNTIME]: ['mission-ui'] };
    const checkedCtx = ctx({ runtimeUnchanged: (p) => p === PROTOCOL, angularSuitesFor: (p) => reach[p] ?? [], typecheckedSuites: new Set(['mission-ui']) });

    it('the typechecked lib leaves it out; drey, whose specs nothing else typechecks, keeps it', () => {
      expect(ids(planAffected([PROTOCOL], checkedCtx)).filter((i) => i.startsWith('angular:'))).toEqual(['angular:drey']);
    });

    it('must not narrow: a runtime change still selects the typechecked suite', () => {
      expect(ids(planAffected([PROTOCOL, RUNTIME], checkedCtx)).filter((i) => i.startsWith('angular:'))).toEqual(['angular:drey', 'angular:mission-ui']);
    });
  });

  describe('lint importers only for a promise-shaped change', () => {
    const hub = Array.from({ length: 400 }, (_, i) => `plugins/p${i}/main/index.ts`);
    const importersOf = (f) => (f === 'shared/plugin-api/renderer.ts' ? hub : f === 'plugins/tags/main/rename.ts' ? ['plugins/tags/main/index.ts'] : []);

    it('a type-only change to a hub lints the changed file alone, not its 400 importers', () => {
      const plan = planAffected(['shared/plugin-api/renderer.ts'], ctx({ importersOf, promiseShapedChange: () => false }));
      expect(step(plan, 'lint').files).toEqual(['shared/plugin-api/renderer.ts']);
    });

    it('must not narrow: a promise-shaped change still adds the importers, and the cap still falls back to all', () => {
      const shaped = (f) => f === 'plugins/tags/main/rename.ts';
      const plan = planAffected(['plugins/tags/main/rename.ts', 'shared/plugin-api/renderer.ts'], ctx({ importersOf, promiseShapedChange: shaped }));
      expect(step(plan, 'lint').files).toEqual(['plugins/tags/main/index.ts', 'plugins/tags/main/rename.ts', 'shared/plugin-api/renderer.ts']);
      expect(step(planAffected(['shared/plugin-api/renderer.ts'], ctx({ importersOf, promiseShapedChange: () => true })), 'lint').files).toBe('all');
    });

    it('without the check every changed file counts as promise-shaped (as before)', () => {
      expect(step(planAffected(['plugins/tags/main/rename.ts'], ctx({ importersOf })), 'lint').files).toContain('plugins/tags/main/index.ts');
    });
  });
});

describe('the specs that do not run every time', () => {
  it('the vitest step carries what the hook decided; without one there is nothing to say', () => {
    const decided = planAffected(['shared/a.ts'], ctx({ optIn: (changed, reachable) => ({ changed, reachable }) }));
    expect(step(decided, 'vitest').optIn).toEqual({ changed: ['shared/a.ts'], reachable: ['shared/a.ts'] });
    expect(step(planAffected(['shared/a.ts'], ctx()), 'vitest').optIn).toBeNull();
  });
});

describe('import graph helpers', () => {
  it('reads from, dynamic import, side-effect import and require specifiers', () => {
    const text = `import a from './a'; export * from "./b"; import './c'; const d = await import('./d'); require('./e'); import 'zone.js';`;
    expect(specifiersOf(text)).toEqual(['./a', './b', './c', './d', './e', 'zone.js']);
  });

  it('resolves relative, index and alias specifiers, and drops bare packages', () => {
    const files = new Set(['src/a.ts', 'src/b/index.ts', 'libs/mission-ui/src/i18n/i18n.pipe.ts']);
    const aliases = [{ prefix: '@mission-ui/', target: 'libs/mission-ui/src/' }];
    expect(resolveSpecifier('./a', 'src/x.ts', files, aliases)).toBe('src/a.ts');
    expect(resolveSpecifier('./b', 'src/x.ts', files, aliases)).toBe('src/b/index.ts');
    expect(resolveSpecifier('@mission-ui/i18n/i18n.pipe', 'src/x.ts', files, aliases)).toBe('libs/mission-ui/src/i18n/i18n.pipe.ts');
    expect(resolveSpecifier('@angular/core', 'src/x.ts', files, aliases)).toBeNull();
  });

  it('turns the include globs of angular.json into matchers', () => {
    expect(globToRegExp('src/**/*.spec.ts').test('src/app/a/b.spec.ts')).toBe(true);
    expect(globToRegExp('src/**/*.spec.ts').test('src/a.spec.ts')).toBe(true);
    expect(globToRegExp('src/**/*.spec.ts').test('plugins/a.spec.ts')).toBe(false);
  });
});
