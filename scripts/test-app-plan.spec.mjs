import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { globToRegExp } from './test-affected-graph.mjs';
import { SUITES, plan, problemOf, runTestApp, specPath, suiteOf } from './test-app-plan.mjs';

/** vitest runs from the repo root: the files named below are the checkout's. */
const ROOT = process.cwd();

const DOCK_FOLD = 'src/app/dock/dock-fold.spec.ts';
const TOAST = 'libs/mission-ui/src/toast.spec.ts';

/** The suites of Drey and of Crew in the order `test:app` runs them. The rules are tested with all of them; a checkout has those whose folder it holds. */
const ALL = [
  { name: 'drey', folder: 'src/' },
  { name: 'mission-control', folder: 'apps/mission-control/src/' },
  { name: 'service-window', folder: 'apps/service-window/src/' },
  { name: 'mission-ui', folder: 'libs/mission-ui/src/' },
  { name: 'markdown-surface', folder: 'libs/markdown-surface/src/' },
  { name: 'cards', folder: 'libs/cards/src/' },
];

function angular() {
  return JSON.parse(readFileSync(path.join(ROOT, 'angular.json'), 'utf8'));
}

function specsUnder(folder) {
  return readdirSync(path.join(ROOT, folder), { recursive: true })
    .map(String)
    .filter((file) => file.endsWith('.spec.ts') && !file.includes('node_modules'))
    .map((file) => file.split(path.sep).join('/'));
}

describe('the suite table of test:app (D-168)', () => {
  it('is the Angular suites of this checkout with the folder each runs its specs from, in the order test:app runs them', () => {
    expect(SUITES.length).toBeGreaterThan(1);
    expect(SUITES).toEqual(ALL.filter(({ folder }) => existsSync(path.join(ROOT, folder))));
  });

  it('is angular.json: every project with a test target has a row, and the row is its sourceRoot', () => {
    const tested = Object.values(angular().projects).filter((project) => project.architect?.test !== undefined);
    expect(tested.map((project) => `${project.sourceRoot}/`).sort()).toEqual(SUITES.map((suite) => suite.folder).sort());
  });

  it('answers every spec a suite runs unscoped with that suite: the builder takes a suite\'s specs from its sourceRoot, by the include globs', () => {
    for (const project of Object.values(angular().projects)) {
      if (project.architect?.test === undefined) continue;
      const sourceRoot = `${project.sourceRoot}/`;
      const suite = SUITES.find((entry) => entry.folder === sourceRoot)?.name;
      // What the unit-test builder does with an include pattern: a workspace-relative one loses the sourceRoot's
      // prefix, and the glob is read from the sourceRoot.
      const patterns = project.architect.test.options.include.map((pattern) =>
        globToRegExp(pattern.startsWith(sourceRoot) ? pattern.slice(sourceRoot.length) : pattern),
      );
      // The files as the builder sees them: relative to the sourceRoot.
      for (const spec of specsUnder(sourceRoot)) {
        if (!patterns.some((re) => re.test(spec))) continue;
        expect(suiteOf(sourceRoot + spec), spec).toBe(suite);
      }
    }
  });

  it('package.json runs test:app through the script, and test:all calls test:app without a spec', () => {
    const scripts = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts;
    expect(scripts['test:app']).toBe('node scripts/test-app.mjs');
    // The gate is a script since req-910 (it holds one place in the test queue); its steps are npm scripts by name.
    expect(scripts['test:all']).toBe('node scripts/test-all.mjs');
    expect(readFileSync(path.join(ROOT, 'scripts', 'test-all.mjs'), 'utf8')).toContain("const STEPS = ['lint', 'typecheck', 'cycles', 'test:app', 'test:plugins'];");
  });
});

describe('one spec, one suite', () => {
  it('finds the suite of a spec of each', () => {
    for (const { name, folder } of SUITES) {
      const specs = specsUnder(folder);
      expect(specs.length, name).toBeGreaterThan(0);
      for (const spec of specs) expect(suiteOf(folder + spec), spec).toBe(name);
    }
    const examples = [
      ['src/app/app.spec.ts', 'drey'],
      ['apps/mission-control/src/app/app.spec.ts', 'mission-control'],
      ['apps/service-window/src/app/app.spec.ts', 'service-window'],
      [TOAST, 'mission-ui'],
      ['libs/markdown-surface/src/wikilink.spec.ts', 'markdown-surface'],
      ['libs/cards/src/question-card.spec.ts', 'cards'],
    ];
    for (const [spec, suite] of examples) expect(suiteOf(spec, ALL)).toBe(suite);
  });

  it('a spec outside every suite is no suite\'s, the vitest ones included', () => {
    const outside = [
      'shared/i18n/catalog.spec.ts',
      'electron/main-window.spec.ts',
      'plugins/tickets/board-css.spec.ts',
      'e2e/fixtures/engine-sweep.spec.ts',
      // angular.json lists `plugins/**/*.spec.ts` under drey's include, but the builder reads a suite from its
      // sourceRoot only: this spec never ran there, and `ng test drey --include` finds nothing.
      'plugins/assistant/renderer/state.spec.ts',
    ];
    for (const spec of outside) expect(suiteOf(spec, ALL), spec).toBeNull();
  });

  it('a path under a folder that only starts like a suite\'s is no suite\'s, and neither is one outside the sourceRoot', () => {
    for (const spec of [
      'src-other/app/x.spec.ts',
      'apps/mission-control/x.spec.ts',
      'apps/mission-control-other/src/x.spec.ts',
      'libs/mission-ui/x.spec.ts',
      'libs/mission-ui-extra/src/x.spec.ts',
      'libs/markdown-surface/src-old/x.spec.ts',
    ]) {
      expect(suiteOf(spec, ALL), spec).toBeNull();
    }
  });

  it('plans one run per suite asked for, in the order of the table, a spec named twice once; none asks for every suite whole', () => {
    expect(plan([DOCK_FOLD], ALL)).toEqual([{ suite: 'drey', specs: [DOCK_FOLD] }]);
    expect(plan([DOCK_FOLD, 'src/app/app.spec.ts', DOCK_FOLD], ALL)).toEqual([{ suite: 'drey', specs: [DOCK_FOLD, 'src/app/app.spec.ts'] }]);
    // Asked in the reverse of the table's order: markdown-surface's run still comes last.
    expect(plan([TOAST, 'libs/markdown-surface/src/wikilink.spec.ts', DOCK_FOLD], ALL)).toEqual([
      { suite: 'drey', specs: [DOCK_FOLD] },
      { suite: 'mission-ui', specs: [TOAST] },
      { suite: 'markdown-surface', specs: ['libs/markdown-surface/src/wikilink.spec.ts'] },
    ]);
    expect(plan([], ALL)).toEqual(ALL.map((suite) => ({ suite: suite.name, specs: [] })));
  });
});

describe('what is refused, and the path as typed', () => {
  // A root that needs no files: `isFile` says what exists.
  const checkout = path.resolve('a-checkout');
  const files = new Set([DOCK_FOLD, 'src/app/dock/dock.service.ts', 'shared/i18n/catalog.spec.ts']);
  const problem = (arg) => problemOf(arg, checkout, (rel) => files.has(rel), ALL);

  it('the old form, --include, is refused before anything runs, and the sentence names the working form', () => {
    expect(problem('--include')).toMatch(/reached one suite only \(D-168\).*npm run test:app -- src\/app\/\.\.\.\/x\.spec\.ts$/);
    expect(problem('--include=src/app/dock/dock-fold.spec.ts')).toMatch(/D-168/);
  });

  it('any other option is refused with the usage', () => {
    for (const option of ['--watch', '--watch=false', '--browsers=ChromeHeadless', '-t']) {
      expect(problem(option), option).toMatch(/Run: npm run test:app \[-- <spec>\.\.\.\]$/);
    }
    expect(problem('--watch')).toMatch(/not options: --watch/);
  });

  it('a path that is no file of the checkout is refused with what was typed', () => {
    expect(problem('src/app/nowhere.spec.ts')).toBe(`"src/app/nowhere.spec.ts" is not a file of this checkout. Run: npm run test:app [-- <spec>...]`);
    expect(problem(path.resolve('..', 'src', 'app', 'dock-fold.spec.ts'))).toMatch(/^".*" is not a file of this checkout\. Run: /);
    expect(problem('src/app/dock')).toMatch(/is not a file of this checkout/);
  });

  it('a file that is no spec is refused', () => {
    expect(problem('src/app/dock/dock.service.ts')).toBe(`"src/app/dock/dock.service.ts" is not a spec file (*.spec.ts). Run: npm run test:app [-- <spec>...]`);
  });

  it('a spec under every suite\'s folders is refused, and the sentence points the vitest ones to test:plugin', () => {
    const sentence = problem('shared/i18n/catalog.spec.ts');
    expect(sentence).toMatch(/^"shared\/i18n\/catalog\.spec\.ts" is under no Angular suite \(src\/, apps\/mission-control\/src\/, /);
    expect(sentence).toMatch(/npm run test:plugin -- <id \| path fragment>$/);
  });

  it('takes a spec relative, with ./, and absolute from inside the checkout; one from outside is no file of it', () => {
    const inside = path.join(checkout, 'src', 'app', 'dock', 'dock-fold.spec.ts');
    expect(specPath('src/app/dock/dock-fold.spec.ts', checkout)).toBe(DOCK_FOLD);
    expect(specPath('./src/app/dock/dock-fold.spec.ts', checkout)).toBe(DOCK_FOLD);
    expect(specPath(inside, checkout)).toBe(DOCK_FOLD);
    expect(problem(inside)).toBeNull();
    expect(specPath(path.resolve('elsewhere', 'x.spec.ts'), checkout)).toBeNull();
    expect(specPath(checkout, checkout)).toBeNull();
    expect(specPath(path.join(checkout, '..', 'x.spec.ts'), checkout)).toBeNull();
  });

  it.runIf(process.platform === 'win32')('takes a spec typed with backslashes on Windows', () => {
    expect(specPath('src\\app\\dock\\dock-fold.spec.ts', checkout)).toBe(DOCK_FOLD);
    expect(problem(`${checkout}\\src\\app\\dock\\dock-fold.spec.ts`)).toBeNull();
  });
});

describe('npm run test:app, with a runner that records', () => {
  async function testApp(args, { failing = [], existing = [DOCK_FOLD, TOAST] } = {}) {
    const runs = [];
    let waits = 0;
    const lines = [];
    const warnings = [];
    const statusOf = new Map(failing);
    const status = await runTestApp(args, {
      repoRoot: path.resolve('a-checkout'),
      isFile: (rel) => existing.includes(rel),
      enter: async () => void (waits += 1),
      run: (ngArgs) => {
        runs.push(ngArgs);
        return statusOf.has(ngArgs[0]) ? statusOf.get(ngArgs[0]) : 0;
      },
      suites: ALL,
      say: (line) => lines.push(line),
      warn: (line) => warnings.push(line),
    });
    return { status, runs, lines, warnings, waits };
  }

  const whole = (suite) => [suite, '--watch=false'];

  it('without a spec runs the suites whole, in the order of the table, and exits 0', async () => {
    const { status, runs, lines } = await testApp([]);
    expect(runs).toEqual(ALL.map((suite) => whole(suite.name)));
    expect(lines).toEqual(ALL.map((suite) => `test:app  ${suite.name}  (whole suite)`));
    expect(status).toBe(0);
  });

  it('without a spec stops at the first suite that fails, with its status: the && chain of before', async () => {
    const { status, runs } = await testApp([], { failing: [['mission-control', 3]] });
    expect(runs).toEqual([whole('drey'), whole('mission-control')]);
    expect(status).toBe(3);
    expect((await testApp([], { failing: [['drey', null]] })).status).toBe(1);
  });

  it('one spec runs its suite alone, with --include, and nothing else', async () => {
    const { status, runs, lines, waits } = await testApp([DOCK_FOLD]);
    expect(runs).toEqual([['drey', '--watch=false', '--include', DOCK_FOLD]]);
    expect(waits).toBe(1);
    expect(lines).toEqual([`test:app  drey  ${DOCK_FOLD}`]);
    expect(status).toBe(0);
    // The one that used to be lost: a spec of the first suite of the chain.
    expect((await testApp(['src/app/app.spec.ts'], { existing: ['src/app/app.spec.ts'] })).runs).toEqual([
      ['drey', '--watch=false', '--include', 'src/app/app.spec.ts'],
    ]);
  });

  it('specs of several suites run each suite once, in the order of the table, a spec twice once; a failing one does not stop the next', async () => {
    const { status, runs } = await testApp([TOAST, DOCK_FOLD, TOAST], { failing: [['drey', 1]] });
    expect(runs).toEqual([
      ['drey', '--watch=false', '--include', DOCK_FOLD],
      ['mission-ui', '--watch=false', '--include', TOAST],
    ]);
    expect(status).toBe(1);
  });

  it('the old form, an unknown spec and a glob run nothing, say why before any wait in the queue, and exit 1', async () => {
    for (const args of [['--include', DOCK_FOLD], ['src/app/nowhere.spec.ts'], ['shared/i18n/catalog.spec.ts'], ['--watch'], ['src/app/dock/*.spec.ts']]) {
      const { status, runs, lines, warnings, waits } = await testApp(args, { existing: [DOCK_FOLD, 'shared/i18n/catalog.spec.ts'] });
      expect(runs, args.join(' ')).toEqual([]);
      expect(lines).toEqual([]);
      expect(waits, args.join(' ')).toBe(0);
      expect(warnings, args.join(' ')).toHaveLength(1);
      expect(status).toBe(1);
    }
  });
});
