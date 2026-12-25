import { describe, expect, it } from 'vitest';
import type { ComparedTrees, TreeChange } from '../../packages/code-facts/src';
import type { ArchitectureRule } from '../architecture-levels';
import { compareBuilt, parseChange, type BuiltChange, type CodeFacts, type ExportedName } from './index';

/** Facts written by hand: nothing here knows the language of the code. */
const NOTHING: TreeChange = {
  newParts: [], goneParts: [], newRegions: [], partEdges: [], regionEdges: [], shapes: [], added: [], gone: [], abilities: [],
  packages: [], packagesGone: [], formats: [], decisions: [], invariants: false, cycles: 0, ruleFiles: [], partsFile: false, files: [], unread: { imports: [], files: [], names: [] },
};
const [SAVER, QUEUE, EDITOR] = ['src/save/saver.x', 'src/save/queue.x', 'src/app/editor.x'];
const name = (own: string, file: string, over: Partial<ExportedName> = {}): ExportedName => ({ name: own, file, members: [], users: [], ...over });
const placesOf = (...files: readonly string[]): ComparedTrees['places'] => Object.fromEntries(files.map((file) => [file, { part: file.split('/').slice(0, 2).join('/'), region: file.split('/').slice(0, 2).join('/') }]));
const added = (own: string, file: string) => ({ name: own, file, kind: 'class' as const });
const shape = (own: string, file: string, over: Partial<TreeChange['shapes'][number]>) => ({ name: own, file, kind: 'class' as const, added: [], removed: [], changed: [], parts: ['a', 'b', 'c'], regions: [], ...over });
const edge = (from: string, to: string) => ({ part: 'src/app', from: 'src/app', to: 'src/save', runtime: true, at: `${from} > ${to}`, uses: ['src/app/other.x > src/save/other.x', `${from} > ${to}`], others: 0 });

interface Built {
  readonly change?: Partial<TreeChange>;
  readonly names?: readonly ExportedName[];
  readonly named?: readonly string[];
  readonly rules?: readonly ArchitectureRule[];
  readonly places?: ComparedTrees['places'];
}

function compare(lines: readonly string[] | null, { change = {}, names = [], named = [], rules = [], places = placesOf(SAVER, QUEUE, EDITOR) }: Built): BuiltChange {
  const plan = lines === null ? null : parseChange(['### Architecture change', '- verdict: changes', '- why: x', '- asks: behaviour; missing: "Something is new about the parts here."', ...lines, '<!-- end of pages -->'].join('\n'));
  expect(plan?.findings ?? []).toEqual([]);
  const head: CodeFacts = { names, decisions: [], leftOut: [] };
  return compareBuilt(plan, { change: { ...NOTHING, ...change }, places }, head, { rules, named: new Set(named) });
}
/** `standing kind name`, and what was seen. */
const said = ({ verdict, items }: BuiltChange): readonly string[] => [verdict, ...items.map(({ standing, kind, name: own, seen }) => `${standing} ${kind} ${own}${seen === '' ? '' : `: ${seen}`}`)];

const PLAN = ['- new: Queue in src/save; decides: when a save is tried again', '- edge: Editor -> Queue: later', '- change: Saver.save: waits'];
const NAMES = [name('Saver', SAVER, { members: ['save'] }), name('Editor', EDITOR), name('Queue', QUEUE, { members: ['later'], users: [EDITOR], memberUsers: { later: [EDITOR] } })];
const CHANGE = { files: [SAVER, QUEUE, EDITOR], added: [added('Queue', QUEUE)], shapes: [shape('Saver', SAVER, { removed: ['save'] })], partEdges: [edge(EDITOR, QUEUE)] };

describe('what was built, beside the plan', () => {
  it('is as confirmed, with every stop spoken of by a line', () => {
    const built = compare(PLAN, { change: CHANGE, names: NAMES, named: ['Queue'] });
    expect(said(built)).toEqual(['agrees', 'as_confirmed new Queue', 'as_confirmed edge Editor -> Queue', 'as_confirmed change Saver.save']);
    expect(built.items[0]).toMatchObject({ level: 'stop', place: 'src/save', planned: 'when a save is tried again', line: 5 });
  });

  it('holds what nobody planned, each on its level', () => {
    const more = { ...CHANGE, added: [...CHANGE.added, added('Clock', SAVER), added('Helper', SAVER)], abilities: [{ file: 'src/app/other.x', ability: 'listen' as const, first: true }], shapes: [shape('Saver', SAVER, { removed: ['save', 'close'] })] };
    const own = { change: more, names: NAMES, named: ['Queue', 'Clock'], places: placesOf(SAVER, QUEUE, EDITOR, 'src/app/other.x') };
    expect(said(compare(PLAN, own)).filter((one) => !one.startsWith('as_confirmed'))).toEqual(['differs',
      'not_planned broken-shared-interface Saver: save, close', 'not_planned named-component Clock', 'not_planned new-network src/app: listen: src/app/other.x', 'not_planned new-component Helper']);
    const elsewhere = { ...CHANGE, partEdges: [{ ...edge(EDITOR, QUEUE), uses: ['src/app/other.x > src/save/other.x'] }] };
    expect(said(compare(PLAN, { change: elsewhere, names: NAMES })).filter((one) => one.startsWith('not_planned part-edge'))).toHaveLength(1);
    const list = { where: '**', level: 'list', since: '2026-12-25', because: '' } as const;
    const lowered = compare(PLAN, { ...own, change: { ...more, abilities: [] }, rules: [{ ...list, fact: 'broken-shared-interface' }, { ...list, fact: 'named-component' }] });
    expect([lowered.verdict, lowered.items.filter(({ standing }) => standing === 'not_planned').length]).toEqual(['agrees', 3]);
  });

  it('misses what was not built, and says where it stands instead', () => {
    const names = [name('Saver', SAVER, { members: ['save'], hidden: ['flush'] }), name('Queue', 'src/app/queue.x'), name('Old', SAVER)];
    const lines = ['- new: Queue in src/save; decides: x', '- new: Clock in src/save; decides: y', '- new: Saver.flush: writes now', '- edge: Saver -> Clock', '- change: Saver.save: waits', '- gone: Old', '- decision: ADR-0060 replaced: the lock goes', '- decision: new: who waits'];
    const built = compare(lines, { names, named: ['Queue'], change: { files: ['src/app/queue.x'], added: [added('Queue', 'src/app/queue.x')] } });
    expect(said(built)).toEqual(['differs', 'missing new Queue: It stands in src/app/queue.x.', 'missing new Clock', 'missing new Saver.flush: It is there, but nobody outside can use it.', 'missing edge Saver -> Clock: There is no Clock.',
      `missing change Saver.save: ${SAVER} was not changed.`, `missing gone Old: It stands in ${SAVER}.`, 'missing decision ADR-0060: The status of ADR-0060 is as before.', 'missing decision ']);
  });

  it('cannot prove what leaves no trace in the facts', () => {
    const names = [name('Saver', SAVER, { members: ['save'] }), name('Editor', EDITOR), name('Queue', QUEUE, { members: ['later'] })];
    const lines = ['- change: Saver.save: waits', '- edge: Editor -> Queue: later', '- change: note:save: waits'];
    expect(said(compare(lines, { names, change: { files: [SAVER] } }))).toEqual(['not_proven', `not_proven change Saver.save: ${SAVER} changed, but not what Saver.save offers to others.`,
      `not_proven edge Editor -> Queue: No use of Queue was found in ${EDITOR}.`, 'not_proven change note:save: The id of a channel or a command is not among the exported names.']);
    const unread = { files: ['src/save/new.x'], imports: [`${SAVER} > ./lost`, 'src/old.x > ./lost'], names: ['src/old.x::Old'] };
    const built = compare(['- new: Queue in src/save; decides: x'], { change: { files: [SAVER], unread } });
    expect(compare(null, { change: { files: [SAVER], unread } }).verdict).toBe('not_proven');
    expect([...said(built), ...built.unread]).toEqual(['not_proven', 'not_proven new Queue: These files were not read: src/save/new.x.', 'src/save/new.x', `${SAVER} > ./lost`]);
  });

  it('follows a component that moved, and a file that has another name now', () => {
    const [NEW, LATER] = ['src/core/saver.x', 'src/save/keeper.x'];
    const move = ['- gone: Saver in src/save', '- new: Saver in src/core; decides: x'];
    const moved = { names: [name('Saver', NEW)], change: { files: [SAVER, NEW] } };
    expect(said(compare(move, moved))).toEqual(['agrees', 'as_confirmed gone Saver', 'as_confirmed new Saver']);
    expect(said(compare(move, { ...moved, names: [name('Saver', NEW), name('Saver', SAVER)] }))).toContain(`missing gone Saver: It stands in ${SAVER}.`);
    const renamed = { names: [name('Saver', LATER, { members: ['save'] })], change: { files: [SAVER, LATER], shapes: [shape('Saver', LATER, { removed: ['save'], added: ['save'] })] } };
    expect(said(compare([`- change: Saver.save in ${SAVER}: waits`], renamed))).toEqual(['agrees', 'as_confirmed change Saver.save']);
    expect(said(compare([`- gone: Saver in ${SAVER}`], renamed))).toContain(`missing gone Saver: It stands in ${LATER}.`);
  });

  it('never takes one of two components with the same name for the other', () => {
    const OTHER = 'src/app/saver.x';
    const names = [name('Saver', SAVER, { members: ['save'] }), name('Saver', OTHER, { members: ['save'] })];
    const change = { files: [OTHER], shapes: [shape('Saver', OTHER, { changed: [{ name: 'save', before: 'a', after: 'b', compatible: false }] })] };
    expect(said(compare([`- change: Saver.save in ${SAVER}: x`], { names, change }))).toEqual(['differs', `missing change Saver.save: ${SAVER} was not changed.`, 'not_planned broken-shared-interface Saver: save']);
    expect(said(compare([`- change: Saver.save in ${OTHER}: x`], { names, change }))).toEqual(['agrees', 'as_confirmed change Saver.save']);
    // Without a file the line means the one that changed; with none changed nobody knows, and then it covers nothing.
    expect(said(compare(['- change: Saver.save: x'], { names, change }))).toEqual(['agrees', 'as_confirmed change Saver.save']);
    const watches = { files: [OTHER], abilities: [{ file: OTHER, ability: 'watch' as const, first: true }] };
    expect(said(compare(['- change: Saver: x'], { names, change: watches }))).toEqual(['differs', `not_proven change Saver: Several files export Saver: ${SAVER}, ${OTHER}.`, 'not_planned watches-folders saver.x']);
    expect(said(compare(['- gone: Saver'], { names: names.slice(1), change: { gone: [{ ...added('Saver', SAVER), parts: [] }] } }))).toEqual(['agrees', 'as_confirmed gone Saver']);
    const both = { names: [name('Queue', QUEUE), name('Queue', OTHER)], named: ['Queue'], change: { files: [QUEUE, OTHER], added: [added('Queue', QUEUE), added('Queue', OTHER)] } };
    expect(said(compare(['- new: Queue in src/save; decides: x'], both))).toEqual(['differs', 'as_confirmed new Queue', 'not_planned named-component Queue']);
  });

  it('counts decisions, and takes a file or a package only for planned when a line is about it', () => {
    const decisions = [1, 2].map((n) => ({ file: `docs/adr/000${n}-x.md`, what: 'new' as const, before: '', after: 'Proposed' }));
    const change = { files: [SAVER], decisions, abilities: [{ file: SAVER, ability: 'watch' as const, first: true }], packages: [{ name: 'left', version: '1', dev: false, in: 'package.json' }], shapes: [shape('Saver', SAVER, { added: ['watch'] })] };
    const names = [name('Saver', SAVER, { members: ['watch'] })];
    expect(said(compare(['- change: Saver: watches with `left`', '- decision: new: who watches'], { names, change })).filter((one) => !one.startsWith('as_confirmed'))).toEqual(['differs', 'not_planned new-decision 0002-x']);
    expect(compare(['- decision: new: a', '- decision: new: b'], { names, change }).items.slice(0, 2).map(({ seen }) => seen)).toEqual(['docs/adr/0001-x.md', 'docs/adr/0002-x.md']);
    expect(said(compare(['- decision: new: who left', '- decision: new: b'], { names, change })).slice(1).filter((one) => one.startsWith('not_planned'))).toEqual(['not_planned watches-folders saver.x', 'not_planned new-package left: 1, package.json', 'not_planned grown-interface Saver: watch']);
  });

  it('has every stop without a plan, and with one that says it fits or cannot be used', () => {
    const own = { change: CHANGE, names: NAMES, named: ['Queue'] };
    const all = said(compare(null, own));
    expect(all).toEqual(['differs', 'not_planned part-edge src/app > src/save: src/app/editor.x > src/save/queue.x', 'not_planned broken-shared-interface Saver: save', 'not_planned named-component Queue']);
    const weighed = { rules: [], named: new Set(['Queue']) };
    const run = (text: string, change: Partial<TreeChange> = CHANGE): BuiltChange => compareBuilt(parseChange(text), { change: { ...NOTHING, ...change }, places: placesOf(SAVER, QUEUE, EDITOR) }, { names: NAMES, decisions: [], leftOut: [] }, weighed);
    expect(said(run('### Architecture change\n- verdict: fits\n- why: x'))).toEqual(all);
    expect(said(run(`### Architecture change\n- verdict: changes\n- why: x\n${PLAN.join('\n')}`))).toEqual(all);
    expect([compare(null, {}).verdict, run('### Architecture change\n- verdict: changes', {}).verdict]).toEqual(['agrees', 'not_proven']);
  });
});
