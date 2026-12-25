import { describe, expect, it } from 'vitest';
import type { ComparedTrees, TreeChange } from '../../../packages/code-facts/src';
import type { ArchitectureRule } from '../../architecture-levels';
import { parseChange, type CodeFacts, type ExportedName } from '..';
import { compareBuilt, type BuiltChange } from '.';

/** Facts written by hand: nothing here knows the language of the code. */
const NOTHING: TreeChange = {
  newParts: [], goneParts: [], newRegions: [], partEdges: [], regionEdges: [], shapes: [], added: [], gone: [], abilities: [],
  packages: [], packagesGone: [], formats: [], decisions: [], invariants: false, cycles: 0, ruleFiles: [], partsFile: false, levelsFile: null, files: [], unread: { imports: [], known: [], files: [], names: [] },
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
  /** The names before the change; else those that did not come with it, used by nobody, and those that went. */
  readonly before?: readonly ExportedName[];
  readonly named?: readonly string[];
  readonly rules?: readonly ArchitectureRule[];
  readonly places?: ComparedTrees['places'];
  readonly leftOut?: readonly string[];
}

function compare(lines: readonly string[] | null, { change = {}, names = [], before, named = [], rules = [], places = placesOf(SAVER, QUEUE, EDITOR), leftOut = [] }: Built): BuiltChange {
  const plan = lines === null ? null : parseChange(['### Architecture change', '- verdict: changes', '- why: x', '- asks: behaviour; missing: "Something is new about the parts here."', ...lines, '<!-- end of pages -->'].join('\n'));
  expect(plan?.findings ?? []).toEqual([]);
  const head: CodeFacts = { names, decisions: [], leftOut };
  const isNew = (one: ExportedName): boolean => change.added?.some((other) => other.name === one.name && other.file === one.file) === true;
  const base = before ?? [...names.filter((one) => !isNew(one)).map((one) => ({ ...one, users: [], memberUsers: {} })), ...(change.gone ?? []).map((one) => name(one.name, one.file))];
  return compareBuilt(plan, { change: { ...NOTHING, ...change }, places }, head, { base: { ...head, names: base }, rules, named: new Set(named) });
}
/** `standing kind name`, and what was seen. */
const said = ({ verdict, items }: BuiltChange): readonly string[] => [verdict, ...items.map(({ standing, kind, name: own, seen }) => `${standing} ${kind} ${own}${seen === '' ? '' : `: ${seen}`}`)];

const PLAN = ['- new: Queue in src/save; decides: when a save is tried again', '- edge: Editor -> Queue: later', '- change: Saver.save: waits'];
const NAMES = [name('Saver', SAVER, { members: ['save'] }), name('Editor', EDITOR), name('Queue', QUEUE, { members: ['later'], users: [EDITOR], memberUsers: { later: [EDITOR] } })];
const CHANGE = { files: [SAVER, QUEUE, EDITOR], added: [added('Queue', QUEUE)], shapes: [shape('Saver', SAVER, { changed: [{ name: 'save', before: 'a', after: 'b', compatible: false }] })], partEdges: [edge(EDITOR, QUEUE)] };

describe('what was built, beside the plan', () => {
  it('is as confirmed, with every stop spoken of by a line', () => {
    const built = compare(PLAN, { change: CHANGE, names: NAMES, named: ['Queue'] });
    expect(said(built)).toEqual(['agrees', 'as_confirmed new Queue', 'as_confirmed edge Editor -> Queue', 'as_confirmed change Saver.save']);
    expect(built.items[0]).toMatchObject({ level: 'stop', place: 'src/save', planned: 'when a save is tried again', line: 5 });
  });

  it('is not as confirmed when the code only looks right, for it did so before', () => {
    const names = [name('Saver', SAVER, { members: ['flush'] }), ...NAMES.slice(1)];
    const lines = ['- new: Queue in src/save; decides: x', '- new: Saver.flush: writes', '- edge: Editor -> Queue: later', '- gone: Savr', '- gone: Saver.flsh', '- change: Editor in src/app: x'];
    const was = 'It was there before the change.';
    expect(said(compare(lines, { names, before: names }))).toEqual(['differs', `not_proven new Queue: ${was}`, `not_proven new Saver.flush: ${was}`, `not_proven edge Editor -> Queue: ${was}`,
      'not_proven gone Savr: It was not there before the change either.', 'not_proven gone Saver.flsh: It was not there before the change either.', `missing change Editor: ${EDITOR} was not changed.`]);
    expect(compare(['- decision: ADR-0060 fits: x', '<!-- page: docs/a.md -->', '````markdown', '# A', '', 'It waits.', '````'], {}).verdict).toBe('not_proven');
    const removed = { names: [name('Saver', SAVER)], change: { files: [SAVER], shapes: [shape('Saver', SAVER, { removed: ['save'] })] } };
    expect(said(compare(['- change: Saver.save: answers'], removed))).toEqual(['differs', 'missing change Saver.save: save is gone.']);
  });

  it('takes no other component of the same name for the planned one', () => {
    const OTHER = 'src/app/queue.x';
    const other = name('Queue', OTHER, { users: [EDITOR] });
    const lines = ['- new: Queue in src/save; decides: x', '- edge: Editor -> Queue'];
    const unbuilt = { names: [name('Editor', EDITOR), other], before: [name('Editor', EDITOR), name('Queue', OTHER)], change: { files: [EDITOR] } };
    expect(said(compare(lines, unbuilt))).toEqual(['differs', 'missing new Queue', 'missing edge Editor -> Queue: There is no Queue in src/save.']);
    const change = { files: [QUEUE, OTHER, EDITOR], added: [added('Queue', QUEUE)], gone: [{ ...added('Queue', OTHER), parts: [] }] };
    const instead = { names: [name('Editor', EDITOR), name('Queue', QUEUE, { users: [EDITOR] })], before: [name('Editor', EDITOR), other], change };
    expect(said(compare([...lines, `- gone: Queue in ${OTHER}`], instead))).toEqual(['agrees', 'as_confirmed new Queue', 'as_confirmed edge Editor -> Queue', 'as_confirmed gone Queue']);
    expect(said(compare([`- change: Queue.later in ${OTHER}: waits`], instead))).toContain(`missing change Queue.later: There is no Queue in ${OTHER}.`);
  });

  it('calls nothing missing where a file was left out', () => {
    expect(said(compare(['- new: Clock in src/save; decides: x'], { leftOut: ['src/save/big.x', 'src/app/a.x > b'] }))).toEqual(['not_proven', 'not_proven new Clock: These files were not read: src/save/big.x.']);
  });

  it('speaks of a guard with all its new file holds', () => {
    const GUARD = 'src/access/guard.x';
    const places = { ...placesOf(SAVER, QUEUE), [GUARD]: { part: 'src/access', region: 'src/access', guard: true as const } };
    const guard = { names: [name('Guard', GUARD), name('openGuard', GUARD)], places, change: { files: [GUARD], added: [added('Guard', GUARD), { ...added('openGuard', GUARD), kind: 'function' as const }] } };
    expect(said(compare(['- new: Guard in src/access; decides: x'], guard))).toEqual(['agrees', 'as_confirmed new Guard']);
    expect(said(compare(['- new: Guard in src/access; decides: x'], { ...guard, before: [name('mayRead', GUARD)] }))).toContain('not_planned guard-shape openGuard');
  });

  it('takes a planned component out of a large block, and no other one', () => {
    const block = (...all: readonly string[]) => ({ names: all.map((own) => name(own, QUEUE)), change: { files: [QUEUE], added: all.map((own) => added(own, QUEUE)) } });
    const line = ['- new: Queue in src/save; decides: x'];
    const clusters = (built: BuiltChange): readonly string[] => said(built).filter((one) => one.includes('component-cluster'));
    expect(clusters(compare(null, block('Queue', 'Clock', 'Row', 'Desk')))).toEqual(['not_planned component-cluster Queue, Clock, Row, Desk']);
    expect(compare(line, block('Queue', 'Clock', 'Row', 'Desk')).verdict).toBe('agrees');
    const more = compare(line, block('Queue', 'Clock', 'Row', 'Desk', 'Shelf'));
    expect([more.verdict, clusters(more)]).toEqual(['differs', ['not_planned component-cluster Clock, Row, Desk, Shelf']]);
  });

  it('takes a line about a whole component for what grows, never for a member that others lose', () => {
    const names = [name('Saver', SAVER, { members: ['save', 'open'] })];
    const changed = (own: string, compatible: boolean) => ({ name: own, before: 'a', after: 'b', compatible });
    const built = (lines: readonly string[], over: Partial<TreeChange['shapes'][number]>) => said(compare(lines, { names, change: { files: [SAVER], shapes: [shape('Saver', SAVER, over)] } })).filter((one) => !one.startsWith('as_confirmed'));
    const whole = '- change: Saver: saves faster';
    expect(built([whole], { added: ['open'], changed: [changed('save', true)] })).toEqual(['agrees']);
    expect(built([whole], { removed: ['close'], changed: [changed('save', false)] })).toEqual(['differs', 'not_planned broken-shared-interface Saver: close, save']);
    expect(built([whole, '- change: Saver.save: waits'], { removed: ['close'], changed: [changed('save', false)] })).toEqual(['differs', 'not_planned broken-shared-interface Saver: close']);
    expect(built([whole, '- gone: Saver.close'], { removed: ['close'] })).toEqual(['agrees']);
    // A constructor has no name a line could give.
    expect(built([whole], { changed: [changed('constructor()', false)] })).toEqual(['agrees']);
  });

  it('holds what nobody planned, each on its level', () => {
    const more = { ...CHANGE, added: [...CHANGE.added, added('Clock', SAVER), added('Helper', SAVER)], abilities: [{ file: 'src/app/other.x', ability: 'listen' as const, first: true }], shapes: [shape('Saver', SAVER, { removed: ['close'], changed: [{ name: 'save', before: 'a', after: 'b', compatible: false }] })] };
    const own = { change: more, names: NAMES, named: ['Queue', 'Clock'], places: placesOf(SAVER, QUEUE, EDITOR, 'src/app/other.x') };
    expect(said(compare(PLAN, own)).filter((one) => !one.startsWith('as_confirmed'))).toEqual(['differs',
      'not_planned broken-shared-interface Saver: close', 'not_planned named-component Clock', 'not_planned new-network src/app: listen: src/app/other.x', 'not_planned new-component Helper']);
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
    expect(said(built)).toEqual(['differs', 'missing new Queue: It stands in src/app/queue.x.', 'missing new Clock', 'missing new Saver.flush: It is there, but nobody outside can use it.', 'missing edge Saver -> Clock: There is no Clock in src/save.',
      `missing change Saver.save: ${SAVER} was not changed.`, `missing gone Old: It stands in ${SAVER}.`, 'missing decision ADR-0060: The status of ADR-0060 is as before.', 'missing decision ']);
  });

  it('cannot prove what leaves no trace in the facts', () => {
    const names = [name('Saver', SAVER, { members: ['save'] }), name('Editor', EDITOR), name('Queue', QUEUE, { members: ['later'] })];
    const lines = ['- change: Saver.save: waits', '- edge: Editor -> Queue: later', '- change: note:save: waits'];
    expect(said(compare(lines, { names, change: { files: [SAVER] } }))).toEqual(['not_proven', `not_proven change Saver.save: ${SAVER} changed, but not what others can use of Saver.save. Whether it does now what the plan says is for a review to read.`,
      `not_proven edge Editor -> Queue: No use of Queue was found in ${EDITOR}.`, 'not_proven change note:save: The id of a channel or a command is not among the exported names.']);
    const unread = { files: ['src/save/new.x'], imports: [{ file: SAVER, name: './lost', to: '' }], known: [], names: ['src/old.x::Old'] };
    const built = compare(['- new: Queue in src/save; decides: x'], { change: { files: [SAVER], unread } });
    expect(compare(null, { change: { files: [SAVER], unread } }).verdict).toBe('not_proven');
    expect([...said(built), ...built.unread]).toEqual(['not_proven', 'not_proven new Queue: These files were not read: src/save/new.x.', 'src/save/new.x', `${SAVER} > ./lost`]);
  });

  it('follows a component that moved, and a file that has another name now', () => {
    const [NEW, LATER] = ['src/core/saver.x', 'src/save/keeper.x'];
    const move = ['- gone: Saver in src/save', '- new: Saver in src/core; decides: x'];
    const moved = { names: [name('Saver', NEW)], before: [name('Saver', SAVER)], change: { files: [SAVER, NEW] } };
    expect(said(compare(move, moved))).toEqual(['agrees', 'as_confirmed gone Saver', 'as_confirmed new Saver']);
    expect(said(compare(move, { ...moved, names: [name('Saver', NEW), name('Saver', SAVER)], change: { files: [NEW], added: [added('Saver', NEW)] } }))).toContain(`missing gone Saver: It stands in ${SAVER}.`);
    const renamed = { names: [name('Saver', LATER, { members: ['save'] })], change: { files: [SAVER, LATER], shapes: [shape('Saver', LATER, { changed: [{ name: 'save', before: 'a', after: 'b', compatible: false }] })] }, before: [name('Saver', SAVER, { members: ['save'] })] };
    expect(said(compare([`- change: Saver.save in ${SAVER}: waits`], renamed))).toEqual(['agrees', 'as_confirmed change Saver.save']);
    expect(said(compare([`- gone: Saver in ${SAVER}`], renamed))).toContain(`missing gone Saver: It stands in ${LATER}.`);
  });

  it('never takes one of two components with the same name for the other', () => {
    const OTHER = 'src/app/saver.x';
    const names = [name('Saver', SAVER, { members: ['save'] }), name('Saver', OTHER, { members: ['save'] })];
    const change = { files: [OTHER], shapes: [shape('Saver', OTHER, { changed: [{ name: 'save', before: 'a', after: 'b', compatible: false }] })] };
    expect(said(compare([`- change: Saver.save in ${SAVER}: x`], { names, change }))).toEqual(['differs', `missing change Saver.save: ${SAVER} was not changed.`, 'not_planned broken-shared-interface Saver: save']);
    expect(said(compare([`- change: Saver.save in ${OTHER}: x`], { names, change }))).toEqual(['agrees', 'as_confirmed change Saver.save']);
    // Without a file nobody knows which one is meant, and then the line covers nothing.
    expect(said(compare(['- change: Saver.save: x'], { names, change }))).toEqual(['differs', `not_proven change Saver.save: Several files export Saver: ${SAVER}, ${OTHER}.`, 'not_planned broken-shared-interface Saver: save']);
    // The one that is meant went, and the other one changed.
    const went = { names: names.slice(1), change: { ...change, gone: [{ ...added('Saver', SAVER), parts: [] }] } };
    expect(said(compare([`- change: Saver.save in ${SAVER}: x`], went))).toContain(`missing change Saver.save: There is no Saver in ${SAVER}.`);
    const old = { names: [name('Editor', EDITOR), name('Queue', QUEUE), name('Queue', OTHER, { users: [EDITOR] })], change: { files: [QUEUE], added: [added('Queue', QUEUE)] } };
    expect(said(compare(['- new: Queue in src/save; decides: x', '- edge: Editor -> Queue'], old))[2]).toBe(`not_proven edge Editor -> Queue: No use of Queue in ${QUEUE} was found in ${EDITOR}.`);
    const watches = { files: [OTHER], abilities: [{ file: OTHER, ability: 'watch' as const, first: true }] };
    expect(said(compare(['- change: Saver: x'], { names, change: watches }))).toEqual(['differs', `not_proven change Saver: Several files export Saver: ${SAVER}, ${OTHER}.`, 'not_planned watches-folders saver.x']);
    expect(said(compare(['- gone: Saver'], went))[1]).toMatch(/^not_proven gone Saver/);
    expect(said(compare([`- gone: Saver in ${SAVER}`], went))[1]).toBe('as_confirmed gone Saver');
    const both = { names: [name('Queue', QUEUE), name('Queue', OTHER)], named: ['Queue'], change: { files: [QUEUE, OTHER], added: [added('Queue', QUEUE), added('Queue', OTHER)] } };
    expect(said(compare(['- new: Queue in src/save; decides: x'], both))).toEqual(['differs', 'as_confirmed new Queue', 'not_planned named-component Queue']);
  });

  it('takes the file a connection names, and calls two of one name by their parts', () => {
    const OTHER = 'src/app/saver.x';
    const names = [name('Saver', SAVER, { part: 'disk' }), name('Saver', OTHER, { part: 'window' }), name('Queue', QUEUE, { members: ['later'], users: [OTHER], memberUsers: { later: [OTHER] } })];
    const change = { files: [QUEUE, OTHER], added: [added('Queue', QUEUE)] };
    const labels = (line: string): readonly string[] => compare(['- new: Queue in src/save; decides: x', line], { names, change }).items.slice(1).map(({ standing, label }) => `${standing} ${label}`);
    expect(labels(`- edge: Saver in ${OTHER} -> Queue: later`)).toEqual(['as_confirmed window -> Queue']);
    expect(labels(`- edge: Saver in ${SAVER} -> Queue: later`)).toEqual(['not_proven disk -> Queue']);
    expect(labels('- edge: Saver -> Queue: later')).toEqual(['not_proven undefined']);
  });

  it('counts decisions, and takes a file or a package only for planned when a line is about it', () => {
    const decisions = [1, 2].map((n) => ({ file: `docs/adr/000${n}-x.md`, what: 'new' as const, before: '', after: 'Proposed' }));
    const change = { files: [SAVER], decisions, abilities: [{ file: SAVER, ability: 'watch' as const, first: true }], packages: [{ name: 'left', version: '1', dev: false, in: 'package.json' }], shapes: [shape('Saver', SAVER, { added: ['watch'] })] };
    const names = [name('Saver', SAVER, { members: ['watch'] })];
    expect(said(compare(['- change: Saver: watches with `left`', '- decision: new: who watches'], { names, change })).filter((one) => !one.startsWith('as_confirmed'))).toEqual(['differs', 'not_planned new-decision 0002-x']);
    expect(compare(['- decision: new: a', '- decision: new: b'], { names, change }).items.slice(0, 2).map(({ seen }) => seen)).toEqual(['docs/adr/0001-x.md', 'docs/adr/0002-x.md']);
    const status = (after: string) => ({ files: [SAVER], decisions: [{ file: 'docs/adr/0060-a.md', what: 'status' as const, before: 'Accepted', after }, decisions[0]!] });
    expect(said(compare(['- decision: ADR-0060 replaced: x', '- decision: new: who waits'], { change: status('Superseded by 0001') }))).toEqual(['not_proven', 'as_confirmed decision ADR-0060', 'not_proven decision : docs/adr/0001-x.md may be what replaces ADR-0060.']);
    expect(said(compare(['- decision: ADR-0060 replaced: x'], { change: status('Accepted') }))).toEqual(['differs', 'missing decision ADR-0060: The status of ADR-0060 is Accepted.', 'not_planned new-decision 0060-a: Accepted > Accepted']);
    expect(said(compare(['- decision: new: who left', '- decision: new: b'], { names, change })).slice(1).filter((one) => one.startsWith('not_planned'))).toEqual(['not_planned watches-folders saver.x', 'not_planned new-package left: 1, package.json', 'not_planned grown-interface Saver: watch']);
  });

  it('has every stop without a plan, and with one that says it fits or cannot be used', () => {
    const own = { change: CHANGE, names: NAMES, named: ['Queue'] };
    const all = said(compare(null, own));
    expect(all).toEqual(['differs', 'not_planned part-edge src/app > src/save: src/app/editor.x > src/save/queue.x', 'not_planned broken-shared-interface Saver: save', 'not_planned named-component Queue']);
    const weighed = { base: { names: NAMES, decisions: [], leftOut: [] }, rules: [], named: new Set(['Queue']) };
    const run = (text: string, change: Partial<TreeChange> = CHANGE): BuiltChange => compareBuilt(parseChange(text), { change: { ...NOTHING, ...change }, places: placesOf(SAVER, QUEUE, EDITOR) }, { names: NAMES, decisions: [], leftOut: [] }, weighed);
    expect(said(run('### Architecture change\n- verdict: fits\n- why: x'))).toEqual(all);
    expect(said(run(`### Architecture change\n- verdict: changes\n- why: x\n${PLAN.join('\n')}`))).toEqual(all);
    expect([compare(null, {}).verdict, run('### Architecture change\n- verdict: changes', {}).verdict]).toEqual(['agrees', 'not_proven']);
  });
});
