import { describe, expect, it } from 'vitest';
import type { TaskRecord } from '../shared/tasks.js';
import { groupByDue } from './groups.js';

const task = (text: string, due: string | null): TaskRecord => ({ text, due, path: 'a.md', vaultId: 'v', line: 1, done: false }) as unknown as TaskRecord;

describe('groupByDue', () => {
  it('splits by the due date against today and leaves empty groups out', () => {
    const tasks = [task('late', '2026-11-03'), task('now', '2026-11-08'), task('soon', '2026-12-01'), task('never', null), task('later still', '2027-01-01')];
    expect(groupByDue(tasks, '2026-11-08').map((g) => [g.id, g.tasks.map((t) => t.text)])).toEqual([
      ['overdue', ['late']],
      ['today', ['now']],
      ['later', ['soon', 'later still']],
      ['none', ['never']],
    ]);
    expect(groupByDue([task('x', null)], '2026-11-08').map((g) => g.id)).toEqual(['none']);
  });
});
