import { describe, expect, it } from 'vitest';
import { CORE_SPECS, E2E_BLOCKS, SPEC_LIMIT } from './e2e-blocks.mjs';
import { effectOf } from './e2e-scope-rules.mjs';
import { fileFilter, importersClosure, selectE2eScope } from './e2e-scope.mjs';

/** A small world: a block table, its spec files and an import graph (`file -> direct importers`). */
const TABLE = {
  'terminal.spec.ts': ['plugin:terminal'],
  'ticket-try.spec.ts': ['plugin:tickets', 'plugin:terminal', 'crew'],
  'editor.spec.ts': ['base'],
  'assistant.spec.ts': ['plugin:assistant'],
  'work-panel.spec.ts': ['plugin:tickets', 'crew'],
  'mission-control.spec.ts': ['crew'],
  'drawio.spec.ts': ['plugin:drawio'],
  'flow/flow-b.spec.ts': ['crew', 'plugin:assistant', 'base', 'plugin:tickets'],
  'flow/flow-e.spec.ts': ['crew', 'plugin:tickets'],
};
const SPECS = Object.keys(TABLE).map((file) => `e2e/${file}`);
const CORE = ['editor.spec.ts', 'work-panel.spec.ts'];
const IMPORTERS = {
  'src/app/settings/settings-builder.ts': ['plugins/tickets/renderer/settings/page.ts', 'plugins/tickets/renderer/settings/page.spec.ts'],
  'libs/mission-ui/card.ts': ['apps/mission-control/src/app.ts'],
  'src/app/dock/dock.ts': ['src/app/app.ts'],
  'src/app/app.ts': ['src/main.ts'],
  'packages/tickets-engine/src/dto.ts': ['libs/mission-ui/card.ts'],
  'packages/workspace/src/index.ts': ['electron/workspace.ts'],
  'packages/tickets-engine/src/board.ts': ['e2e/drawio.spec.ts'],
  'e2e/fixtures/drey.ts': ['e2e/fixtures/terminal-panel.ts', 'e2e/editor.spec.ts'],
  'e2e/fixtures/terminal-panel.ts': ['e2e/terminal.spec.ts'],
  'e2e/fixtures/crew-run.ts': ['e2e/work-panel.spec.ts', 'e2e/flow/flow-e.spec.ts'],
  'e2e/fixtures/e2e-projects.ts': ['playwright.config.ts'],
};
const MENTIONS = { 'e2e/fixtures/fake-harness.cjs': ['e2e/fixtures/crew-run.ts'] };

function select(changed, more = {}) {
  return selectE2eScope({
    changed,
    specFiles: SPECS,
    table: TABLE,
    importersOf: (file) => IMPORTERS[file] ?? [],
    mentionsOf: (file) => MENTIONS[file] ?? [],
    configRoots: ['playwright.config.ts'],
    core: CORE,
    limit: SPECS.length,
    ...more,
  });
}

const names = (specs) => specs.map((spec) => spec.replace(/^e2e\//, '').replace(/\.spec\.ts$/, ''));

describe('selectE2eScope (req-997)', () => {
  it.each([
    ['a plugin runs every spec that lists it', ['plugins/terminal/main/pty.ts'], ['plugin:terminal'], ['terminal', 'ticket-try']],
    ['a small plugin', ['plugins/drawio/renderer/index.ts'], ['plugin:drawio'], ['drawio']],
    ['a base path runs the base specs, and only the flow specs that list base; the renderer entry it reaches is base', ['src/app/dock/dock.ts'], ['base'], ['editor', 'flow/flow-b']],
    ['the chat UI is base, the Assistant and the tickets plugin', ['src/app/conversation/host/conversation-host.css'], ['base', 'plugin:assistant', 'plugin:tickets'], ['assistant', 'editor', 'flow/flow-b', 'flow/flow-e', 'ticket-try', 'work-panel']],
    ['a base file a plugin imports adds that plugin; a unit spec importing it does not count', ['src/app/settings/settings-builder.ts'], ['base', 'plugin:tickets'], ['editor', 'flow/flow-b', 'flow/flow-e', 'ticket-try', 'work-panel']],
    ['a lib Mission Control imports adds crew', ['libs/mission-ui/card.ts'], ['base', 'crew', 'plugin:tickets'], ['editor', 'flow/flow-b', 'flow/flow-e', 'mission-control', 'ticket-try', 'work-panel']],
    ['an engine file only the Mission Control lib imports: a lib adds no base of its own', ['packages/tickets-engine/src/dto.ts'], ['crew', 'plugin:tickets'], ['flow/flow-b', 'flow/flow-e', 'mission-control', 'ticket-try', 'work-panel']],
    ['the engine is crew and the tickets plugin; a spec importing it runs too', ['packages/tickets-engine/src/board.ts'], ['crew', 'plugin:tickets'], ['drawio', 'flow/flow-b', 'flow/flow-e', 'mission-control', 'ticket-try', 'work-panel']],
    ['Mission Control is crew and the tickets plugin', ['apps/mission-control/src/app.ts'], ['crew', 'plugin:tickets'], ['flow/flow-b', 'flow/flow-e', 'mission-control', 'ticket-try', 'work-panel']],
    ['packages/companion adds the Assistant', ['packages/companion/src/pia.ts'], ['crew', 'plugin:assistant', 'plugin:tickets'], ['assistant', 'flow/flow-b', 'flow/flow-e', 'mission-control', 'ticket-try', 'work-panel']],
    ['a changed spec runs itself', ['e2e/terminal.spec.ts'], [], ['terminal']],
    ['a changed fixture runs the specs that import it, transitively', ['e2e/fixtures/drey.ts'], [], ['editor', 'terminal']],
    ['a non-TypeScript helper runs the specs of the files that name it', ['e2e/fixtures/fake-harness.cjs'], [], ['flow/flow-e', 'work-panel']],
    ['a Markdown file a plugin ships is that plugin', ['plugins/terminal/README.md'], ['plugin:terminal'], ['terminal', 'ticket-try']],
    ['extra filters add specs', ['plugins/drawio/x.ts'], ['plugin:drawio'], ['drawio', 'terminal'], { extra: ['terminal.spec'] }],
  ])('%s', (_name, changed, blocks, specs, more = {}) => {
    const result = select(changed, more);
    expect(result.whole).toBe(false);
    expect(result.notNeeded).toBe(false);
    expect(result.blocks).toEqual(blocks);
    expect(names(result.specs)).toEqual(specs);
  });

  it.each([
    ['the base stylesheet', 'src/styles.css', /base stylesheet/],
    ['shared code, the SDK included', 'shared/plugin-api/plugin-api.ts', /shared code/],
    ['the main process', 'electron/main.ts', /main process/],
    ['the Playwright config', 'playwright.config.ts', /configuration/],
    ['the lockfile', 'package-lock.json', /configuration/],
    ['the gate itself', 'scripts/e2e-blocks.mjs', /gate itself/],
    ['a build script', 'scripts/build-plugins.mjs', /no rule/],
    ['an unknown path', 'weird/thing.txt', /no rule/],
    ['a renderer file outside src/app', 'src/main.ts', /no rule/],
    ['a package imported by the main process', 'packages/workspace/src/index.ts', /electron\/workspace\.ts/],
    ['a fixture the Playwright config loads', 'e2e/fixtures/e2e-projects.ts', /Playwright config/],
    ['a non-TypeScript helper nobody names', 'e2e/fixtures/unknown.cjs', /no spec/],
  ])('adds the core specs, scoped, for %s', (_name, file, why) => {
    const result = select(['specs/changelog.md', file]);
    expect(result.whole).toBe(false);
    expect(result.notNeeded).toBe(false);
    expect(result.reason).toMatch(why);
    expect(result.reason).toMatch(/^scoped: \d+ of 9 spec files; .*CORE added/);
    expect(names(result.specs)).toEqual(expect.arrayContaining(['editor', 'work-panel']));
    expect(result.specs.length).toBeLessThan(SPECS.length);
  });

  it('keeps the blocks and changed specs of the other paths beside the core specs', () => {
    const result = select(['electron/main.ts', 'plugins/drawio/x.ts', 'e2e/terminal.spec.ts']);
    expect(names(result.specs)).toEqual(['drawio', 'editor', 'terminal', 'work-panel']);
    expect(result.blocks).toEqual(['plugin:drawio']);
  });

  it('keeps the blocks of the other importers when one importer reaches every block', () => {
    const result = select(['packages/workspace/src/index.ts']);
    expect(result.blocks).toEqual(['crew', 'plugin:assistant', 'plugin:tickets']);
    expect(result.reason).toMatch(/CORE added \(.*electron\/workspace\.ts/);
  });

  it('runs the whole suite only on --whole', () => {
    expect(select(['plugins/drawio/x.ts'], { whole: true })).toMatchObject({ whole: true, reason: '--whole: the release run', specs: [...SPECS].sort() });
    const everything = ['plugins/terminal/x.ts', 'src/app/conversation/x.ts', 'plugins/drawio/x.ts', 'apps/mission-control/x.ts', 'shared/x.ts'];
    expect(select(everything, { limit: 5 }).whole).toBe(false);
  });

  it('leaves out a block that does not fit the limit, smallest first, says so and runs the core specs instead', () => {
    const result = select(['src/app/conversation/x.ts', 'plugins/drawio/x.ts'], { limit: 4 });
    expect(names(result.specs)).toEqual(['drawio', 'editor', 'flow/flow-b', 'work-panel']);
    expect(result.leftOut).toEqual(['plugin:assistant', 'plugin:tickets']);
    expect(result.reason).toBe('scoped: 4 of 9 spec files; blocks base, plugin:assistant, plugin:drawio, plugin:tickets; CORE added (a group is left out); left out, over 4 files: plugin:assistant (2), plugin:tickets (4)');
  });

  it('runs the core specs when the only block does not fit', () => {
    const result = select(['plugins/tickets/x.ts'], { limit: 2 });
    expect(result).toMatchObject({ notNeeded: false, leftOut: ['plugin:tickets'] });
    expect(names(result.specs)).toEqual(['editor', 'work-panel']);
  });

  it('holds the specs a helper reaches to the limit, but never a changed or named spec', () => {
    const helper = select(['e2e/fixtures/drey.ts'], { limit: 1 });
    expect(helper.leftOut).toEqual(['specs that import e2e/fixtures/drey.ts']);
    expect(names(helper.specs)).toEqual(['editor', 'work-panel']);
    const direct = select(['e2e/terminal.spec.ts', 'e2e/drawio.spec.ts'], { limit: 1, extra: ['assistant'] });
    expect(names(direct.specs)).toEqual(['assistant', 'drawio', 'terminal']);
  });

  it('is not needed for documentation, specs, unit specs, agent configuration and the landing tooling', () => {
    const changed = ['specs/changelog.md', 'docs/agents/toolchain.md', 'docs/design/work-panel/boards/a.png', 'plugins/tickets/renderer/x.spec.ts', 'shared/y.spec.ts', '.claude/skills/x/SKILL.md', 'scripts/land-block-core.mjs', 'scripts/e2e-scope.spec.mjs', 'e2e/baseline.json', 'e2e/fixtures/x.spec.ts', 'e2e/shots/x.spec.ts', 'e2e/shots/stage.ts'];
    for (const file of changed) expect(effectOf(file)).toEqual({ kind: 'inert' });
    expect(select(changed)).toMatchObject({ whole: false, notNeeded: true, specs: [] });
  });

  it('names what each path did', () => {
    const { effects } = select(['plugins/terminal/x.ts', 'specs/roadmap.md', 'e2e/terminal.spec.ts']);
    expect(effects).toEqual([
      { file: 'plugins/terminal/x.ts', effect: 'blocks', blocks: ['plugin:terminal'], specs: [] },
      { file: 'e2e/terminal.spec.ts', effect: 'spec', blocks: [], specs: ['e2e/terminal.spec.ts'] },
    ]);
  });

  it('hands Playwright one anchored filter per file, either slash', () => {
    const filter = new RegExp(fileFilter('e2e/flow/flow-a.spec.ts'));
    expect(filter.test('E:\\repo\\e2e\\flow\\flow-a.spec.ts')).toBe(true);
    expect(filter.test('/repo/e2e/flow/flow-a.spec.ts')).toBe(true);
    expect(filter.test('/repo/e2e/flow/flow-a.spec.ts.bak')).toBe(false);
    expect(filter.test('/repo/e2e/flow/flow-aXspec.ts')).toBe(false);
    expect(new RegExp(fileFilter('e2e/tasks.spec.ts')).test('/repo/e2e/x-tasks.spec.ts')).toBe(false);
  });

  it('follows importers transitively, without unit specs and without looping', () => {
    const graph = { a: ['b', 'a.spec.ts'], b: ['c', 'a'], c: [] };
    expect(importersClosure('a', (file) => graph[file] ?? []).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('the real block table (req-997)', () => {
  const specs = Object.keys(E2E_BLOCKS).map((file) => `e2e/${file}`);
  const real = (changed) => selectE2eScope({ changed, specFiles: specs, table: E2E_BLOCKS });

  it('keeps a mixed change within the limit', () => {
    const result = real(['shared/x.ts', 'src/app/dock/dock.ts', 'plugins/tickets/renderer/x.ts', 'plugins/assistant/main/x.ts', 'plugins/terminal/main/x.ts']);
    expect(result.whole).toBe(false);
    expect(result.specs.length).toBeLessThanOrEqual(SPEC_LIMIT);
    expect(result.specs).toEqual(expect.arrayContaining(CORE_SPECS.map((file) => `e2e/${file}`)));
    expect(result.specs).toContain('e2e/terminal.spec.ts');
  });

  it('a plain base change runs no flow spec whose row does not name base', () => {
    for (const file of ['src/app/editor/editor.ts', 'src/app/dock/dock.ts']) {
      const flows = real([file]).specs.filter((spec) => spec.startsWith('e2e/flow/'));
      expect(flows.every((spec) => E2E_BLOCKS[spec.slice(4)].includes('base') || CORE_SPECS.includes(spec.slice(4)))).toBe(true);
      expect(flows.length).toBeLessThan(specs.filter((spec) => spec.startsWith('e2e/flow/')).length);
    }
  });

  it('a terminal change runs a handful of files, not the suite', () => {
    const result = real(['plugins/terminal/renderer/index.ts']);
    expect(result.whole).toBe(false);
    expect(result.specs.length).toBeLessThan(10);
  });
});
