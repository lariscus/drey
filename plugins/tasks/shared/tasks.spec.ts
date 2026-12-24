/**
 * The shared scanner's metadata contract (req-37): Obsidian-Tasks emoji
 * on the task line parse into `due` / `priority` and never leak into
 * `text` -- so a metadata edit cannot break `resolveTaskLine`'s
 * text+kind matching. The line setters round-trip: set, re-scan, remove.
 */
import { describe, expect, it } from 'vitest';
import { resolveTaskLine, scanTasks, setDoneOnLine, setDueOnLine, setPriorityOnLine, isTaskLine, taskLineTokens, todayIso, dueState, sortTaskRecords, syncCompletionDateOnLineText, type TaskRecord } from './tasks.js';

const scanOne = (line: string): TaskRecord => scanTasks('a.md', line)[0];

describe('scanTasks: metadata parsing', () => {
  it('checkbox with due and priority: both parsed, both stripped from text', () => {
    const task = scanOne('- [ ] Ship the release 📅 2026-10-09 ⏫');
    expect(task.text).toBe('Ship the release');
    expect(task.due).toBe('2026-10-09');
    expect(task.priority).toBe('high');
  });

  it('tokens in any order and position parse', () => {
    const task = scanOne('- [ ] 🔽 Tidy the shed 📅 2026-01-02');
    expect(task.text).toBe('Tidy the shed');
    expect(task.due).toBe('2026-01-02');
    expect(task.priority).toBe('low');
  });

  it('all three priority glyphs map', () => {
    expect(scanOne('- [ ] a 🔺')!.priority).toBe('highest');
    expect(scanOne('- [ ] a ⏫')!.priority).toBe('high');
    expect(scanOne('- [ ] a 🔽')!.priority).toBe('low');
    expect(scanOne('- [ ] a')!.priority).toBeNull();
    expect(scanOne('- [ ] a')!.due).toBeNull();
  });

  it('#task tag lines parse metadata too', () => {
    const task = scanOne('#task Call the bank 📅 2026-03-30 🔺');
    expect(task.kind).toBe('tag');
    expect(task.text).toBe('Call the bank');
    expect(task.due).toBe('2026-03-30');
    expect(task.priority).toBe('highest');
  });

  it('a malformed date is no due token', () => {
    expect(scanOne('- [ ] a 📅 2026-1-9')!.due).toBeNull();
    expect(scanOne('- [ ] a 📅 2026-01-01x')!.due).toBeNull();
    // The glued-in pseudo token stays in the text (it is ordinary content).
    expect(scanOne('- [ ] a 📅 2026-1-9')!.text).toBe('a 📅 2026-1-9');
  });

  it('emoji metadata survives inside a fenced example? no -- fences are skipped', () => {
    const doc = '```\n- [ ] example 📅 2026-10-09\n```\n';
    expect(scanTasks('a.md', doc)).toEqual([]);
  });

});

describe('setDueOnLine', () => {
  it('appends when absent, replaces when present', () => {
    const first = setDueOnLine('- [ ] task', 1, '2026-10-09');
    expect(first).toBe('- [ ] task 📅 2026-10-09');
    const second = setDueOnLine(first, 1, '2026-11-01');
    expect(second).toBe('- [ ] task 📅 2026-11-01');
  });

  it('removal leaves no double gap and preserves the rest of the line', () => {
    const line = '  - [ ] mid 📅 2026-10-09 tail #proj';
    const next = setDueOnLine(line, 1, null);
    expect(next).toBe('  - [ ] mid tail #proj');
  });

  it('appending preserves leading indentation', () => {
    expect(setDueOnLine('\t- [ ] deep', 1, '2026-10-09')).toBe('\t- [ ] deep 📅 2026-10-09');
  });

  it('a malformed date and a non-task line change nothing', () => {
    expect(setDueOnLine('- [ ] a', 1, '2026-1-9')).toBe('- [ ] a');
    expect(setDueOnLine('plain text', 1, '2026-10-09')).toBe('plain text');
    expect(setDueOnLine('- [ ] a', 9, '2026-10-09')).toBe('- [ ] a');
  });

  it('setting an equal due date is a no-op', () => {
    expect(setDueOnLine('- [ ] a 📅 2026-10-09', 1, '2026-10-09')).toBe('- [ ] a 📅 2026-10-09');
  });

  it('works on a #task tag line', () => {
    expect(setDueOnLine('#task x', 1, '2026-02-03')).toBe('#task x 📅 2026-02-03');
  });
});

describe('setPriorityOnLine', () => {
  it('appends and replaces the glyph', () => {
    const first = setPriorityOnLine('- [ ] a', 1, 'high');
    expect(first).toBe('- [ ] a ⏫');
    expect(setPriorityOnLine(first, 1, 'highest')).toBe('- [ ] a 🔺');
  });

  it('removal returns to normal', () => {
    expect(setPriorityOnLine('- [ ] a 🔺', 1, null)).toBe('- [ ] a');
    expect(setPriorityOnLine('- [ ] a', 1, null)).toBe('- [ ] a');
  });

  it('due and priority setters compose', () => {
    let line = setDueOnLine('- [ ] a', 1, '2026-05-05');
    line = setPriorityOnLine(line, 1, 'low');
    const task = scanOne(line)!;
    expect(task.due).toBe('2026-05-05');
    expect(task.priority).toBe('low');
    expect(task.text).toBe('a');
  });
});

describe('taskLineTokens + date helpers', () => {
  it('returns the token spans of a task line, value-bearing and whitespace-exact', () => {
    const line = '- [ ] ship it 📅 2026-10-09 ⏫';
    expect(taskLineTokens(line)).toEqual([
      { from: 14, to: 27, kind: 'due', value: '2026-10-09' },
      { from: 28, to: 29, kind: 'priority', value: 'high' },
    ]);
  });

  it('is empty on non-task lines even when they carry the tokens', () => {
    expect(taskLineTokens('plain 📅 2026-10-09 text')).toEqual([]);
    expect(taskLineTokens('')).toEqual([]);
  });

  it('answers the task-line question for both kinds', () => {
    expect(isTaskLine('- [ ] a')).toBe(true);
    expect(isTaskLine('fix it #task')).toBe(true);
    expect(isTaskLine('- [x] done one')).toBe(true);
    expect(isTaskLine('just prose')).toBe(false);
  });

  it('classifies due dates against today', () => {
    expect(dueState('2026-01-01', '2026-10-09')).toBe('overdue');
    expect(dueState('2026-10-09', '2026-10-09')).toBe('today');
    expect(dueState('2026-12-24', '2026-10-09')).toBe('future');
    expect(todayIso(new Date(2026, 9, 9))).toBe('2026-10-09');
  });
});

describe('metadata does not disturb the toggle resolution', () => {
  it('a due/priority edit alone keeps resolveTaskLine on the task', () => {
    const before = scanOne('- [ ] unique text');
    const edited = setDueOnLine(setPriorityOnLine('- [ ] unique text', 1, 'high'), 1, '2026-10-09');
    expect(resolveTaskLine(edited, before)).toBe(1);
  });

  it('toggling done preserves metadata', () => {
    const line = setDoneOnLine('- [ ] a 📅 2026-10-09 ⏫', 1, true);
    const task = scanOne(line)!;
    expect(task.done).toBe(true);
    expect(task.due).toBe('2026-10-09');
    expect(task.priority).toBe('high');
  });

  it('the box flip keeps the tokens in place', () => {
    expect(setDoneOnLine('- [ ] a 📅 2026-10-09', 1, true, '2026-10-10')).toBe(
      '- [x] a 📅 2026-10-09 ✅ 2026-10-10',
    );
  });
});

describe('a task in a numbered list (GFM)', () => {
  it('is a task like one behind a bullet, and can be ticked and dated', () => {
    const doc = '1. [ ] first\n2) [x] second\n3. write back #task\n';
    expect(scanTasks('a.md', doc).map((t) => [t.text, t.done])).toEqual([['first', false], ['second', true], ['write back', false]]);
    expect(setDoneOnLine('1. [ ] first', 1, true, '2026-10-10')).toBe('1. [x] first ✅ 2026-10-10');
    expect(syncCompletionDateOnLineText('12) [x] a', '2026-10-10')).toBe('12) [x] a ✅ 2026-10-10');
    expect(isTaskLine('1. [ ] first')).toBe(true);
  });
});

describe('equal tasks in one note', () => {
  const doc = '- [ ] call Bob\n- [ ] call Bob\n- [ ] last\n';

  it('refuses when one of them has moved onto the other\'s line', () => {
    const [first, second] = scanTasks('a.md', doc);
    // The first was deleted: the second stands on the first one's line now.
    const without = '- [ ] call Bob\n- [ ] last\n';
    expect(resolveTaskLine(without, first!)).toBeNull();
    expect(resolveTaskLine(without, second!)).toBeNull();
  });

  it('changes each twin while both stand where they stood', () => {
    const [first, second] = scanTasks('a.md', doc);
    const ticked = setDoneOnLine(doc, 1, true, '2026-10-10');
    expect(resolveTaskLine(ticked, first!)).toBe(1);
    expect(resolveTaskLine(ticked, second!)).toBe(2);
  });

  it('refuses when the twins changed places under their headings', () => {
    const [first] = scanTasks('a.md', '# Mon\n- [ ] call Bob\n# Tue\n- [ ] call Bob\n');
    expect(resolveTaskLine('# Tue\n- [ ] call Bob\n# Mon\n- [ ] call Bob\n', first!)).toBeNull();
  });

  it('refuses when a copy was added since the list was read', () => {
    const [only] = scanTasks('a.md', '- [ ] call Bob\n');
    expect(resolveTaskLine('- [ ] call Bob\n- [ ] call Bob\n', only!)).toBeNull();
  });
});

describe('the text forms `done:` and `due:`', () => {
  it('reopening removes the done word, box and #task line alike', () => {
    expect(setDoneOnLine('- [x] a done: 2026-10-01', 1, false)).toBe('- [ ] a');
    expect(setDoneOnLine('- [ ] done: 2026-10-01 a', 1, false)).toBe('- [ ] a');
    expect(setDoneOnLine('a #task done: 2026-10-01', 1, false)).toBe('a #task');
    expect(syncCompletionDateOnLineText('- [ ] a done: 2026-10-01', '2026-10-10')).toBe('- [ ] a');
    expect(syncCompletionDateOnLineText('- [x] a done: 2026-10-01', '2026-10-10')).toBe('- [x] a done: 2026-10-01');
  });

  it('a due date set or removed by the pickers takes the due word with it', () => {
    expect(setDueOnLine('- [ ] due: 2026-10-01 a', 1, null)).toBe('- [ ] a');
    expect(setDueOnLine('- [ ] due: 2026-10-01 a', 1, '2026-11-02')).toBe('- [ ] a 📅 2026-11-02');
  });
});

describe('file order across vaults', () => {
  it('keeps the tasks of two notes with one path apart', () => {
    const rows = [...scanTasks('a.md', '- [ ] 1\n- [ ] 2\n', 'v2'), ...scanTasks('a.md', '- [ ] 3\n- [ ] 4\n', 'v1')];
    expect(sortTaskRecords(rows, 'file').map((t) => t.text)).toEqual(['3', '4', '1', '2']);
  });
});
