import { describe, expect, it } from 'vitest';
import { catalogNamers, catalogNamersInRepo, changedCatalogKeys, computedHeadTails, keyPrefixes, mayBeHeadBuilt, namingMatcher } from './test-affected-catalog.mjs';

const cat = (o) => JSON.stringify(o, null, 2);

describe('the catalog key diff', () => {
  it('lists added, removed and changed keys, not the unchanged ones', () => {
    const before = cat({ 'a.keep': 'A', 'a.changed': 'old', 'a.gone': 'G' });
    const after = cat({ 'a.keep': 'A', 'a.changed': 'new', 'a.added': 'N' });
    expect(changedCatalogKeys(before, after)).toEqual(['a.added', 'a.changed', 'a.gone']);
  });

  it('flattens a nested catalog on dots', () => {
    expect(changedCatalogKeys(cat({ a: { b: 'x' } }), cat({ a: { b: 'y' } }))).toEqual(['a.b']);
  });

  it('a new catalog or one that will not parse: null (as before)', () => {
    expect(changedCatalogKeys(null, cat({ a: 'x' }))).toBeNull();
    expect(changedCatalogKeys(cat({ a: 'x' }), '{ "a": ')).toBeNull();
    expect(changedCatalogKeys('[1]', cat({ a: 'x' }))).toBeNull();
  });

  it('gives the dotted prefixes, longest first', () => {
    expect(keyPrefixes('service_window.action.retry')).toEqual(['service_window.action', 'service_window']);
    expect(keyPrefixes('single')).toEqual([]);
  });
});

describe('naming a key', () => {
  const m = namingMatcher(['history.origin.worker']);
  it.each([
    ["i18n.t('history.origin.worker', { name })", true],
    ['{{ "history.origin.worker" | t }}', true],
    ['i18n.t(`history.origin.${origin}`)', true],
    ["t('history.origin.' + origin)", true],
    ["i18n.t('history.origin.device')", false],
    ["i18n.t('history.origin.workers')", false],
    ["i18n.t(`history.${area}.worker`)", true],
  ])('%s -> %s', (text, named) => {
    expect(m.test(text)).toBe(named);
  });

  it('finds the literal tails a computed head may finish', () => {
    expect(computedHeadTails("i18n.t(`${area}.origin.worker`); x + '.title'; `${id}.md`; `${a}.b.${c}`")).toEqual(['origin.worker', 'title', 'md', 'b']);
    expect(computedHeadTails("querySelector('.detail'); closest('.model-row-label'); `${a}.b-c`")).toEqual([]);
  });

  it('a key may be head-built when a tail sits inside it after its first segment', () => {
    expect(mayBeHeadBuilt('history.origin.worker', ['origin.worker'])).toBe(true);
    expect(mayBeHeadBuilt('history.origin.worker', ['worker'])).toBe(true);
    expect(mayBeHeadBuilt('history.origin.worker', ['history'])).toBe(false);
    expect(mayBeHeadBuilt('history.origin.worker', ['md', 'origin.work'])).toBe(false);
  });
});

describe('catalogNamers', () => {
  const base = cat({ 'history.origin.worker': 'Worker', 'history.origin.device': 'Device' });
  const head = cat({ 'history.origin.worker': 'Crew worker {name}', 'history.origin.device': 'Device' });
  const texts = new Map([
    ['src/app/history/history.service.ts', "i18n.t('history.origin.worker', { name })"],
    ['src/app/history/history-view.html', '{{ "history.origin.worker" | t }}'],
    ['src/app/history/history-view.ts', '@Component({ templateUrl: "./history-view.html" })'],
    ['src/app/other/other.ts', "i18n.t('history.origin.device')"],
  ]);
  const scan = { texts, tails: [], directLoaders: ['shared/i18n/catalog.spec.ts'] };

  it('a changed value stands for the files naming it, a template for the .ts beside it, plus the direct loaders', () => {
    expect(catalogNamers({ baseText: base, headText: head, ...scan })).toEqual([
      'shared/i18n/catalog.spec.ts',
      'src/app/history/history-view.ts',
      'src/app/history/history.service.ts',
    ]);
  });

  it('must not narrow: a changed key that may be built from a computed head selects as before', () => {
    expect(catalogNamers({ baseText: base, headText: head, ...scan, tails: ['origin.worker'] })).toBeNull();
  });

  it('must not narrow: a new catalog, an unparsable one, or too many namers', () => {
    expect(catalogNamers({ baseText: null, headText: head, ...scan })).toBeNull();
    expect(catalogNamers({ baseText: base, headText: '{', ...scan })).toBeNull();
    const many = new Map(Array.from({ length: 151 }, (_, i) => [`src/f${i}.ts`, "t('history.origin.worker')"]));
    expect(catalogNamers({ baseText: base, headText: head, ...scan, texts: many })).toBeNull();
  });

  it('in a repo: a non-catalog file is not its business; the direct loaders are specs one or two imports away', () => {
    const graph = {
      files: [...texts.keys()],
      importersOf: (f) => ({ 'shared/i18n/catalog/en.json': ['shared/i18n/catalog.ts'], 'shared/i18n/catalog.ts': ['shared/i18n/catalog.spec.ts', 'shared/i18n/index.ts'] })[f] ?? [],
    };
    const namersOf = catalogNamersInRepo({ graph, gitFn: () => base, base: 'b', readText: (f) => (f.endsWith('.json') ? head : texts.get(f)) });
    expect(namersOf('shared/i18n/other.json')).toBeUndefined();
    expect(namersOf('shared/i18n/catalog/en.json')).toEqual(['shared/i18n/catalog.spec.ts', 'src/app/history/history-view.ts', 'src/app/history/history.service.ts']);
  });
});
