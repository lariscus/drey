// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { DreyPluginApi, FindHeaderOptions, FindQuery } from '../../../shared/plugin-api/renderer';
import type { TaskRecord } from '../shared/tasks.js';
import { TasksPanel, type TasksPanelHost } from './tasks-panel.js';

const task = (text: string, done = false): TaskRecord =>
  ({ text, due: null, path: 'a.md', vaultId: 'v', line: 1, done, kind: 'checkbox', heading: null, tags: [], priority: null }) as unknown as TaskRecord;

interface Setup {
  tasks?: TaskRecord[];
  building?: boolean;
  unread?: string[];
  scope?: FindQuery['scope'];
}

function mount({ tasks = [], building = false, unread = [], scope = 'vault' }: Setup) {
  let header: FindHeaderOptions | undefined;
  let changed: () => void = () => undefined;
  const asked: FindQuery[] = [];
  const api = {
    i18n: { t: (key: string, params?: { count?: number }) => (params?.count === undefined ? key : `${key}:${params.count}`), locale: 'en' },
    ui: {
      state: (options: { text: string }) => Object.assign(document.createElement('p'), { textContent: options.text }),
      icon: () => document.createElement('i'),
      refreshStatus: () => undefined,
      createFindHeader: (options: FindHeaderOptions) => {
        header = options;
        return { element: document.createElement('div'), actions: document.createElement('div'), show: () => undefined, focus: () => undefined, attachList: () => undefined, announce: () => undefined, dispose: () => undefined };
      },
    },
  } as unknown as DreyPluginApi;
  const host = {
    visibleTasks: (query: FindQuery) => {
      asked.push(query);
      return tasks.filter(({ text }) => text.includes(query.text));
    },
    indexBuilding: () => building,
    unread: () => unread,
    withNotes: () => false,
    activeVaultId: () => 'v',
    prefs: () => ({ scope, hideDone: true, kinds: ['checkbox', 'tag'], sort: 'file' }),
    onChange: (listener: () => void) => {
      changed = listener;
      return () => undefined;
    },
  } as unknown as TasksPanelHost;
  const panel = new TasksPanel(api, host);
  const body = document.body.appendChild(document.createElement('div'));
  panel.widget.mount(body);
  return { panel, body, asked, change: () => changed(), type: (text: string) => header!.onChange({ tags: [], text, scope }, 'text') };
}

describe('the Tasks panel', () => {
  beforeEach(() => document.body.replaceChildren());

  it('filters with its own field and counts what is open', () => {
    const { panel, body, type } = mount({ tasks: [task('Call Ada'), task('Write the offer')] });
    expect(panel.widget.status!({} as never)).toBe('tasks.panel.status.open:2');
    type('offer');
    expect([...body.querySelectorAll('.find-task-title')].map((title) => title.textContent)).toEqual(['Write the offer']);
    expect(panel.widget.status!({} as never)).toBe('tasks.panel.status.open:1');
  });

  it('leaves the rows alone when a change leaves the tasks as they were', () => {
    const { body, change } = mount({ tasks: [task('Call Ada')] });
    const row = body.querySelector('.find-task');
    change();
    expect(body.querySelector('.find-task')).toBe(row);
  });

  it('says that the index is being built instead of no tasks, but not for the open note', () => {
    expect(mount({ building: true }).body.textContent).toBe('tasks.panel.index_building');
    expect(mount({}).body.textContent).toBe('tasks.panel.empty');
    expect(mount({ building: true, scope: 'file' }).body.textContent).toBe('tasks.panel.empty');
  });

  it('tells what could not be read instead of claiming that there are no tasks', () => {
    expect(mount({ unread: ['Notes'] }).body.textContent).toBe('tasks.panel.unread');
  });
});
