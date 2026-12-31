import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SdkTaskRecord } from '../../../shared/plugin-api';
import { FakeDrey, tasksOf } from '../fake-drey.spec-support';

/**
 * What counts as a task, what its marks say, and how a change rewrites its line, seen from the plugin's list and its
 * two changes.
 */
const TODAY = '2026-10-10';
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 10, 12) }));
afterEach(() => vi.useRealTimers());

const one = async (line: string): Promise<SdkTaskRecord> => (await tasksOf(line))[0]!;
const texts = async (note: string): Promise<string[]> => (await tasksOf(note)).map((task) => task.text);

/** The note after a change of the task that stood at `line` when the list was read; `now` is the note at the change. */
async function changed(before: string, change: object, { now = before, line = 1 } = {}): Promise<string | 'refused'> {
  const drey = await new FakeDrey({ home: { 'n.md': before } }).startMain();
  const task = (await drey.list()).find((candidate) => candidate.line === line)!;
  drey.files['home']!['n.md'] = now;
  return (await drey.ask('change', { task, change })) ? drey.files['home']!['n.md']! : 'refused';
}
const done = { kind: 'done', done: true };
const open = { kind: 'done', done: false };
const due = (date: string | null) => ({ kind: 'due', due: date });
const priority = (level: string | null) => ({ kind: 'priority', priority: level });

describe('what a task is', () => {
  it('carries where it stands, what it says and its marks', async () => {
    expect(await tasksOf('- [ ] buy milk\n')).toEqual([
      {
        path: 'n.md',
        vaultId: 'home',
        line: 1,
        text: 'buy milk',
        done: false,
        kind: 'checkbox',
        heading: null,
        tags: [],
        due: null,
        remind: null,
        priority: null,
        completed: null,
      },
    ]);
  });

  it.each([
    ['- [ ] a', 'checkbox', false, 'a'],
    ['* [x] a', 'checkbox', true, 'a'],
    ['  + [X] a', 'checkbox', true, 'a'],
    ['1. [ ] a', 'checkbox', false, 'a'],
    ['12) [x] a', 'checkbox', true, 'a'],
    ['Fix it #task', 'tag', false, 'Fix it'],
    ['3. Fix it #task', 'tag', false, 'Fix it'],
    ['Mow #task #task/done', 'tag', true, 'Mow'],
    ['Mow #task/later', 'tag', false, 'Mow'],
    ['- [ ] ship it #task', 'checkbox', false, 'ship it'],
    ['- [ ] a #task/done', 'checkbox', false, 'a'],
    ['- [ ] paint #home #task #out', 'checkbox', false, 'paint #home #out'],
    ['- [ ]', 'checkbox', false, ''],
    ['- [ ]glued', 'checkbox', false, 'glued'],
  ])('%s', async (line, kind, isDone, text) => {
    expect(await one(line)).toMatchObject({ kind, done: isDone, text });
  });

  it.each(['prose', '- item', '[ ] no list', '-[ ] glued', '- [y] a', 'a#task', '#tasks', '## 14:32 #task', '1234567890. [ ] a'])(
    'is not: %s',
    async (line) => {
      expect(await tasksOf(line)).toEqual([]);
    },
  );

  it('is nothing in fenced code, whatever the fence', async () => {
    expect(await texts('- [ ] real\n```\n- [ ] fake\nfake #task\n```\n- [x] done\n')).toEqual(['real', 'done']);
    expect(await texts('````md\n```\n# no heading\n- [ ] no #inside\n```\n````\n- [ ] real')).toEqual(['real']);
    expect(await texts('- [ ] a\n~~~\n- [ ] b\n## Next\n- [ ] c')).toEqual(['a', 'c']);
  });

  it('knows the heading above it and the tags of its section, its own among them', async () => {
    const tasks = await tasksOf('- [ ] loose #Own\n# Top #a/b ##\n- [ ] x\nword #c `#code` #task\n#c\n## Empty\n### Next\n- [ ] y');
    expect(tasks.map(({ text, heading, tags }) => [text, heading, tags])).toEqual([
      ['loose #Own', null, ['own']],
      ['x', 'Top #a/b', ['a/b', 'c', 'c']],
      ['word #c `#code`', 'Top #a/b', ['a/b', 'c', 'c']],
      ['y', 'Next', []],
    ]);
  });

  it('takes no tag from the frontmatter, but a task and a heading', async () => {
    const [inside, below] = await tasksOf('---\ntags: #garden\n# note\n- [ ] in\n---\n- [ ] water #x\n');
    expect(inside).toMatchObject({ text: 'in', line: 4, heading: 'note' });
    expect(below).toMatchObject({ text: 'water #x', line: 6, heading: 'note', tags: ['x'] });
  });

  it('reads Windows line ends as the others', async () => {
    const note = 'intro\n# Plan #home\n- [ ] buy milk 📅 2026-10-01\n- [x] call\n';
    expect(await tasksOf(note.replace(/\n/g, '\r\n'))).toEqual(await tasksOf(note));
  });

  it('tells equal tasks where all of them stand', async () => {
    expect(
      (await tasksOf('- [ ] a\n- [x] a 📅 2026-10-01\n- [ ] b\na #task')).map((task) => (task as { twinLines?: number[] }).twinLines),
    ).toEqual([[1, 2], [1, 2], undefined, undefined]);
  });
});

describe('the marks of a task', () => {
  it.each([
    ['- [ ] a 📅 2026-10-09 ⏫', { text: 'a', due: '2026-10-09', priority: 'high' }],
    ['- [ ] 🔽 Tidy 📅 2026-01-02 up', { text: 'Tidy up', due: '2026-01-02', priority: 'low' }],
    ['#task Call 📅 2026-03-30 🔺', { text: 'Call', due: '2026-03-30', priority: 'highest' }],
    ['- [ ] Call ⏰ 2026-10-10 17:00 ⏫', { text: 'Call', due: '2026-10-10', remind: '2026-10-10 17:00', priority: 'high' }],
    ['- [ ] Call ⏰ 2026-10-10 9:05 the garage', { text: 'Call the garage', remind: '2026-10-10 09:05' }],
    ['- [ ] Tax ⏰\uFE0F 2026-10-10 17:00 📅 2026-10-31', { text: 'Tax', due: '2026-10-31', remind: '2026-10-10 17:00' }],
    ['- [ ] a ⏰ 2026-10-10', { text: 'a ⏰ 2026-10-10', due: null, remind: null }],
    ['- [ ] a ⏰ 2026-10-10 24:00', { due: null, remind: null }],
    ['- [ ] a ⏰ 2026-10-10 17:000', { due: null, remind: null }],
    ['- [ ] a 📅 2026-1-9', { text: 'a 📅 2026-1-9', due: null }],
    ['- [ ] a 📅 2026-01-01x', { due: null }],
    ['- [ ] a📅 2026-01-01', { due: null }],
    ['- [ ] a 📅 #task 2026-01-01', { text: 'a', due: '2026-01-01' }],
    ['- [ ] #task due: 2026-09-04 Frida: Karte', { text: 'Frida: Karte', due: '2026-09-04', done: false }],
    ['- [ ] due:2026-09-04 a', { text: 'a', due: '2026-09-04' }],
    ['- [ ] due: 2026-01-01 alt 📅 2026-05-05 neu', { text: 'alt neu', due: '2026-05-05' }],
    ['- [ ] overdue: notes and dueless ideas', { text: 'overdue: notes and dueless ideas', due: null }],
    ['- [x] a ✅ 2026-10-08 📅 2026-10-09', { text: 'a', done: true, completed: '2026-10-08', due: '2026-10-09' }],
    ['- [x] a ✅\uFE0F 2026-10-08', { text: 'a', completed: '2026-10-08' }],
    ['- [ ] a ✅ 2026-10-08', { done: false, completed: '2026-10-08' }],
    ['- [ ] #task done: 2026-09-20 a', { text: 'a', done: true, completed: '2026-09-20' }],
    ['a #task done: 2026-09-20', { text: 'a', done: true, completed: '2026-09-20' }],
    // Of two marks side by side the first counts, and the second stays in the text.
    ['- [ ] a 📅 2026-10-01 📅 2026-10-02', { text: 'a 📅 2026-10-02', due: '2026-10-01' }],
    ['- [ ] a ⏫ 🔽 b', { text: 'a 🔽 b', priority: 'high' }],
  ])('%s', async (line, expected) => {
    expect(await one(line)).toMatchObject(expected);
  });
});

describe('a change of a task', () => {
  it.each([
    ['- [ ] a', done, `- [x] a ✅ ${TODAY}`],
    ['1. [ ] a 📅 2026-10-09 ⏫', done, `1. [x] a 📅 2026-10-09 ⏫ ✅ ${TODAY}`],
    ['- [x] a', done, '- [x] a'],
    ['- [ ] a done: 2026-10-01', done, `- [x] a done: 2026-10-01 ✅ ${TODAY}`],
    ['- [ ] a ✅ 2026-01-01 b', done, `- [x] a b ✅ ${TODAY}`],
    ['- [x] a  ', open, '- [ ] a  '],
    ['- [x] a 📅 2026-10-09 ✅ 2026-10-10 ⏫', open, '- [ ] a 📅 2026-10-09 ⏫'],
    ['- [x] a done: 2026-10-01', open, '- [ ] a'],
    ['- [ ] done: 2026-10-01 a', open, '- [ ] a'],
    ['water #task', done, `water #task ✅ ${TODAY} #task/done`],
    ['water #task done: 2026-10-01', done, 'water #task done: 2026-10-01'],
    ['water #task ✅ 2026-10-10 #task/done', open, 'water #task'],
    ['water #task done: 2026-10-01', open, 'water #task'],
    // Without `#task` beside it the line would be no task any more.
    ['water #task/done', open, 'water #task'],
    ['- #task/done water ✅ 2026-10-10', open, '- #task water'],
    ['- [ ] a', due('2026-11-02'), '- [ ] a 📅 2026-11-02'],
    ['\t- [ ] a 📅 2026-10-09 #b  ', due('2026-11-02'), '\t- [ ] a #b 📅 2026-11-02'],
    ['  - [ ] mid 📅 2026-10-09 tail', due(null), '  - [ ] mid tail'],
    ['- [ ] due: 2026-10-01 a', due('2026-11-02'), '- [ ] a 📅 2026-11-02'],
    ['- [ ] due: 2026-10-01 a 📅 2026-10-02', due(null), '- [ ] a'],
    ['- [ ] a  ', due(null), '- [ ] a  '],
    ['- [ ] a', due('2026-1-9'), '- [ ] a'],
    ['#task a', due('2026-02-03'), '#task a 📅 2026-02-03'],
    ['- [ ] a', priority('high'), '- [ ] a ⏫'],
    ['- [ ] a ⏫ b', priority('highest'), '- [ ] a b 🔺'],
    ['- [ ] a 🔺', priority(null), '- [ ] a'],
    ['- [ ] a 📅 2026-05-05', priority('low'), '- [ ] a 📅 2026-05-05 🔽'],
  ])('%s: %o', async (line, change, after) => {
    expect(await changed(`${line}\nnext`, change)).toBe(`${after}\nnext`);
  });

  it('follows the task to where it stands now', async () => {
    expect(await changed('- [ ] a\nb #task', open, { line: 2, now: '---\nx: 1\n---\n\n- [ ] a ⏫\nb #task #task/done' })).toBe(
      '---\nx: 1\n---\n\n- [ ] a ⏫\nb #task',
    );
  });

  it.each([
    ['is gone', '- [ ] a', '- [ ] other', 1],
    ['is another kind of task now', '- [ ] a', 'a #task', 1],
    ['got a double since', '- [ ] a', '- [ ] a\n- [ ] a', 1],
    ['has moved with its double', '- [ ] a\n\n- [ ] a', '\n- [ ] a\n\n- [ ] a', 1],
    ['has lost its double, which stood above', '- [ ] a\n- [ ] a\n- [ ] z', '- [ ] a\n- [ ] z', 1],
    ['has changed places with its double', '# Mon\n- [ ] a\n# Tue\n- [ ] a', '# Tue\n- [ ] a\n# Mon\n- [ ] a', 2],
    ['has changed dates with its double', '- [ ] a 📅 2026-10-01\n- [ ] a', '- [ ] a\n- [ ] a 📅 2026-10-01', 1],
    ['has changed priority with its double', '- [ ] a ⏫\n- [ ] a', '- [ ] a\n- [ ] a ⏫', 1],
  ])('changes nothing when the task %s', async (_why, before, now, line) => {
    expect(await changed(before, done, { now, line })).toBe('refused');
  });

  it('tells doubles apart while both stand where they stood', async () => {
    const twins = '- [ ] a\n- [ ] a';
    expect(await changed(twins, done, { line: 2, now: `- [x] a ✅ ${TODAY}\n- [ ] a` })).toBe(`- [x] a ✅ ${TODAY}\n- [x] a ✅ ${TODAY}`);
  });
});
