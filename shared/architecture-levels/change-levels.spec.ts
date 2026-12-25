import { describe, expect, it } from 'vitest';
import type { ComparedTrees, EdgeChange, TreeChange } from '../../packages/code-facts/src';
import type { ChangeLevel } from './architecture-fact';
import { architectureFacts, isQuiet } from './change-levels';

const NOTHING: TreeChange = {
  newParts: [], goneParts: [], newRegions: [], partEdges: [], regionEdges: [], shapes: [], added: [], gone: [], abilities: [],
  packages: [], packagesGone: [], formats: [], decisions: [], invariants: false, cycles: 0, ruleFiles: [], partsFile: false, files: ['app/a.ts'], unread: { imports: [], files: [], names: [] },
};
const APP = { part: 'app', region: 'app/x' };
const comparedWith = (change: Partial<TreeChange>, places: ComparedTrees['places'] = { 'app/a.ts': APP }): ComparedTrees => ({ change: { ...NOTHING, ...change }, places });
const factsOf = (change: Partial<TreeChange>, places?: ComparedTrees['places']) => architectureFacts(comparedWith(change, places));
const levels = (change: Partial<TreeChange>, places?: ComparedTrees['places']): [string, ChangeLevel][] => factsOf(change, places).map(({ fact, level }) => [fact, level]);

describe('the level of a fact', () => {
  const edge = (over: Partial<EdgeChange>): EdgeChange => ({ part: 'app', from: 'app/x', to: 'app/y', runtime: true, at: '', others: 0, ...over });

  it('is silent on an edge to a helper that many others already use, inside a part and between known ones', () => {
    expect(levels({ regionEdges: [edge({ others: 7 }), edge({ others: 8 }), edge({ runtime: false })] })).toEqual([['region-edge', 'list'], ['helper-edge', 'silent']]);
  });

  it('asks for a new edge between parts, however many use the target', () => {
    expect(levels({ partEdges: [edge({ others: 20 }), edge({ runtime: false })] })).toEqual([['part-edge', 'stop'], ['part-edge-types', 'list']]);
  });

  it.each([
    ['three other parts', ['a', 'b', 'c'], [], undefined, [['broken-shared-interface', 'stop']]],
    ['two other parts', ['a', 'b'], [], undefined, [['broken-interface', 'list']]],
    ['one other part of an interface for others', ['a'], [], true, [['broken-shared-interface', 'stop']]],
    ['two regions of its own part', [], ['x', 'y'], undefined, []],
    ['three regions of its own part', [], ['x', 'y', 'z'], undefined, [['broken-interface', 'list']]],
  ] as const)('weighs a broken interface by who uses it: %s', (_name, parts, regions, sdk, expected) => {
    const shape = { file: 'app/a.ts', name: 'A', kind: 'interface' as const, added: [], removed: ['x'], changed: [], parts, regions };
    expect(levels({ shapes: [shape] }, { 'app/a.ts': { ...APP, ...(sdk === undefined ? {} : { sdk }) } })).toEqual(expected);
  });

  it('never asks for an interface that only took more on, however many use it', () => {
    const shape = { file: 'app/a.ts', name: 'A', kind: 'interface' as const, added: ['later'], removed: [], changed: [{ name: 'save', before: '(a: _): void', after: '(a: _, b?: _): void', compatible: true }], parts: ['a', 'b', 'c'], regions: [] };
    expect(levels({ shapes: [shape] }, { 'app/a.ts': { ...APP, sdk: true } })).toEqual([['grown-interface', 'list']]);
  });

  it('asks for a single new component the pages name, and lists a class they do not name, however many come', () => {
    const added = ['Queue', 'Helper', 'Second', 'Third', 'Fourth', 'QueueError'].map((name) => ({ file: 'app/a.ts', name, kind: 'class' as const }));
    const facts = architectureFacts(comparedWith({ added: [...added, { file: 'app/a.ts', name: 'openQueue', kind: 'function' }] }), new Set(['Queue', 'QueueError', 'openQueue']));
    expect(facts.map(({ fact, name, level }) => `${level} ${fact} ${name}`)).toEqual(['stop named-component Queue', 'list new-component Helper', 'list new-component Second', 'list new-component Third', 'list new-component Fourth']);
  });

  it('asks for the first reach into the network of a folder, and lists the next', () => {
    const more = (first: boolean) => [{ file: 'app/a.ts', ability: 'listen' as const, first }];
    expect([levels({ abilities: more(true) }), levels({ abilities: more(false) })]).toEqual([[['new-network', 'stop']], [['ability-again', 'list']]]);
  });

  it('asks for a decision that comes with code, and lists one on paper', () => {
    const decisions = [{ file: 'docs/adr/2.md', what: 'new' as const, before: '', after: 'Proposed' }];
    expect([levels({ decisions }), levels({ decisions, files: [] })]).toEqual([[['new-decision', 'stop']], [['decision-only', 'list']]]);
  });

  it('is told from what is too small to be a fact', () => {
    const helper = { file: 'app/a.ts', name: 'trim', kind: 'function' as const };
    expect([isQuiet(comparedWith({ added: [helper] })), isQuiet(comparedWith({}))]).toEqual([true, false]);
  });
});
