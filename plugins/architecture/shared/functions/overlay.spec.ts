import { describe, expect, it } from 'vitest';
import { checkChange, parseChange, type CheckedChange, type ExportedName } from '../../../../shared/architecture-change';
import type { Block, Connection, FunctionPicture } from './function-picture';
import { pictureWith, servedBy, weightOn } from './overlay';

/** A planned change on the picture of a function: what it marks, where a new component stands, and what it leaves alone. */

const block = (name: string, lane: number, row: number): Block => ({ name, lane, row, standing: 'code', decides: '', doesNotDecide: '', kind: 'class', at: { file: `${lane === 0 ? 'app' : 'main'}/${name}.ts`, line: 1 }, lines: 9, members: [], listeners: [], outside: { uses: [], usedBy: [] }, docLine: 0 });
const connection = (from: string, to: string, member: string, label = member): Connection => ({ id: `${from}|${to}|${member}`, from, to, label, member, reach: label === member ? 'direct' : 'ipc', via: '', calls: [], target: null, shape: '', over: [], back: null, sentence: '', docLine: 0 });
const lines = [connection('Editor', 'Saver', 'ask'), connection('Editor', 'Saver', 'send'), connection('Saver', 'Notes', 'save', 'note:save'), connection('Notes', 'Files', 'write')];
const PICTURE: FunctionPicture = {
  id: 'save', name: 'Save', group: 'Saving', sentence: '', page: null, leftOut: [], way: [], sideWays: [],
  lanes: [{ title: 'Window', folder: 'app', column: 0 }, { title: 'Main', folder: 'main', column: 1 }],
  blocks: [block('Editor', 0, 0), block('Saver', 0, 1), block('Notes', 1, 0), block('Files', 1, 1)],
  connections: lines,
  pairs: [['Editor', 'Saver'], ['Saver', 'Notes'], ['Notes', 'Files']].map(([from = '', to = '']) => ({ from, to, onWay: true, onMainWay: true, connections: lines.filter((one) => one.from === from && one.to === to).map(({ id }) => id) })),
};
const name = (own: string, file: string, members: readonly string[]): ExportedName => ({ name: own, file, members, users: [] });
const NAMES = [name('Editor', 'app/Editor.ts', ['save']), name('Saver', 'app/Saver.ts', ['ask', 'send']), name('Notes', 'main/Notes.ts', ['save']), name('Files', 'main/Files.ts', ['write']), name('Clock', 'main/Clock.ts', ['now'])];
const checked = (...rows: readonly string[]): CheckedChange =>
  checkChange(parseChange(['# A change', '', '### Architecture change', '', '- verdict: changes', '- why: Because.', '- asks: behaviour; missing: "Something is new about the parts here."', ...rows, '', '<!-- end of pages -->', ''].join('\n')), { names: NAMES, decisions: [], leftOut: [] }, () => null);

describe('a planned change on the picture of a function', () => {
  it('puts a new component into a free row beside its partner, with its lines, and marks what changes', () => {
    const { picture, notAffected, elsewhere } = pictureWith(PICTURE, checked('- new: Queue in app/services; decides: when; not: x', '- edge: Editor -> Queue: later', '- change: Saver.send: waits', '- change: Notes.save: answers', '- change: Clock.now: x'));
    const { blocks, pairs, connections } = picture;
    expect(blocks.map((one) => [one.name, one.row, one.mark])).toEqual([['Editor', 1, 'changes'], ['Saver', 2, 'changes'], ['Notes', 1, 'changes'], ['Files', 2, undefined], ['Queue', 0, 'new']]);
    expect(connections.filter(({ mark }) => mark !== undefined).map(({ label, mark }) => [label, mark])).toEqual([['send', 'changes'], ['note:save', 'changes'], ['later', 'new']]);
    // The line of two connections takes its name from the one that changes.
    expect(pairs[0]!.connections[0]).toBe('Editor|Saver|send');
    expect(pairs.at(-1)).toMatchObject({ from: 'Editor', to: 'Queue', onMainWay: true });
    expect([notAffected, elsewhere]).toEqual([['Files'], ['Clock']]);
  });

  it('draws nothing that does not fit the code, and says of the component that it does not', () => {
    const { picture } = pictureWith(PICTURE, checked('- new: Files in main; decides: x', '- edge: Notes -> Nobody: add', '- change: Saver.lost: x', '- gone: Notes'));
    expect(picture.blocks.map((one) => [one.name, one.mark, one.isWrong])).toEqual([['Editor', undefined, undefined], ['Saver', 'changes', true], ['Notes', 'goes', undefined], ['Files', undefined, true]]);
    expect(picture.connections.map(({ label, mark }) => [label, mark])).toEqual([['ask', undefined], ['send', undefined], ['note:save', 'goes'], ['write', 'goes']]);
  });

  it('never says of who calls what changes, or may call it, that it is not affected', () => {
    const change = checked('- change: Notes.save: answers');
    expect(pictureWith(PICTURE, change).notAffected).toEqual(['Editor', 'Files']);
    const unsure = [{ file: 'main/Files.ts', line: 3, name: null, member: 'save' }];
    expect(pictureWith(PICTURE, { ...change, unsure, affected: [{ file: 'app/Editor.ts', names: ['Editor'], uses: 'save', may: true }] }).notAffected).toEqual([]);
  });

  it('leaves a connection alone when the plan means another component of the same name', () => {
    const connections = PICTURE.connections.map((one) => ({ ...one, target: { file: `main/${one.to}.ts`, line: 1 } }));
    expect(servedBy(checked('- change: Notes.save in main/Notes.ts: x'), connections)).toBe(1);
    const other = { ...checked('- change: Notes.save: x').changed[0]!, file: 'app/other/Notes.ts' };
    expect(servedBy({ ...checked('- change: Clock.now: x'), changed: [other] }, connections)).toBe(0);
  });

  it('has nothing to do with a picture none of whose components it touches', () => {
    expect(weightOn(checked('- change: Clock.now: x'), PICTURE)).toBe(0);
    const change = checked('- change: Notes.save: x');
    expect([weightOn(change, PICTURE), servedBy(change, PICTURE.connections)]).toEqual([2, 1]);
  });
});
