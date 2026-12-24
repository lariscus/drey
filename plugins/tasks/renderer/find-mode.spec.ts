/**
 * The Tasks mode (`find-mode.ts`): the due-date groups of board 9c (Overdue ·
 * Today · Later · No date), the per-scope status and the list while the index builds.
 */
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { TaskRecord } from '../shared/tasks.js';
import { createTasksFindMode, groupByDue, statusFor, type TasksModeHost } from './find-mode.js';

function task(text: string, due: string | null): TaskRecord {
  return {
    text,
    due,
    path: 'a.md',
    vaultId: 'v',
    line: 1,
    done: false,
    kind: 'checkbox',
    heading: null,
    tags: [],
    priority: null,
  } as unknown as TaskRecord;
}

describe('groupByDue', () => {
  it('splits by the due date against today and leaves empty groups out', () => {
    const groups = groupByDue(
      [
        task('late', '2026-11-03'),
        task('now', '2026-11-08'),
        task('soon', '2026-12-01'),
        task('never', null),
        task('later still', '2027-01-01'),
      ],
      '2026-11-08',
    );
    expect(groups.map((g) => [g.id, g.tasks.map((t) => t.text)])).toEqual([
      ['overdue', ['late']],
      ['today', ['now']],
      ['later', ['soon', 'later still']],
      ['none', ['never']],
    ]);
    expect(groupByDue([task('x', null)], '2026-11-08').map((g) => g.id)).toEqual(['none']);
  });
});

describe('statusFor', () => {
  const api = {
    i18n: { t: (key: string, params?: { count: number }) => `${key}:${params?.count}` },
  } as unknown as DreyPluginApi;

  it('names the scope when it is not the vault and hides a zero count', () => {
    expect(statusFor(api, 6, 'vault')).toBe('tasks.find.status.open:6');
    expect(statusFor(api, 2, 'file')).toBe('tasks.find.status.open_note:2');
    expect(statusFor(api, 14, 'all')).toBe('tasks.find.status.open_all:14');
    expect(statusFor(api, 0, 'vault')).toBeNull();
  });
});

describe('the list before the first index round', () => {
  const shown = (building: boolean, scope: 'vault' | 'file', unread: string[] = []): string => {
    const api = {
      i18n: { t: (key: string) => key },
      ui: { state: (options: { text: string }) => Object.assign(document.createElement('p'), { textContent: options.text }) },
    } as unknown as DreyPluginApi;
    const host = { visibleTasks: () => [], indexBuilding: () => building, unread: () => unread } as unknown as TasksModeHost;
    const list = document.createElement('div');
    createTasksFindMode(api, host).mount(list, { scope, tags: [], text: '' } as never);
    return list.textContent ?? '';
  };

  it('says the index is being built instead of no tasks', () => {
    expect(shown(true, 'vault')).toBe('tasks.find.index_building');
    expect(shown(false, 'vault')).toBe('tasks.find.empty.tasks');
    expect(shown(true, 'file')).toBe('tasks.find.empty.tasks');
  });

  it('tells what could not be read instead of claiming there are no tasks', () => {
    expect(shown(false, 'vault', ['Notes'])).toBe('tasks.find.unread');
  });
});
