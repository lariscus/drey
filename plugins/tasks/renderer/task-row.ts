// i18n: catalog
import { buildCheckBox } from '../../../shared/markdown/check-box';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { Mark } from '../shared/task-line.js';
import type { TaskRecord } from '../shared/tasks.js';
import { button, el } from './dom.js';
import { anchorBelow, dayOf, drawMark, markClass, openPicker } from './marks.js';
import type { TaskList } from './task-list.js';

/** One task: the checkbox, the title that opens its line, and a line of kind, reminder, due date, priority and heading. */
export function taskRow(api: DreyPluginApi, list: TaskList, task: TaskRecord): HTMLElement {
  const t = api.i18n.t;
  const { path, line, vaultId, done, due, priority, heading } = task;
  const remind = task.remind ?? null;
  const box = asPart(button('find-task-box', () => void list.change(task, { kind: 'done', done: !done })));
  box.setAttribute('role', 'checkbox');
  box.setAttribute('aria-checked', String(done));
  box.setAttribute('aria-label', t(done ? 'tasks.panel.task.mark_not_done' : 'tasks.panel.task.mark_done'));
  box.appendChild(buildCheckBox(document, done));

  const title = button('find-task-title', () => void api.documents.open(path, line, { vaultId }));
  title.textContent = task.text || t('tasks.panel.task.untitled');
  title.dataset['findRow'] = `${vaultId} ${path}:${line}`;

  const badge = (mark: Mark): HTMLElement => {
    const pick = (at: HTMLElement): void =>
      openPicker(api, anchorBelow(at.getBoundingClientRect()), mark, (change) => void list.change(task, change));
    return asPart(drawMark(api, button(`find-badge ${markClass(mark)}`, pick), mark));
  };
  const parts = [
    ...(task.kind === 'tag' ? [el('span', 'find-task-kind', t('tasks.panel.task.kind_tag'))] : []),
    ...(remind === null ? [] : [badge({ kind: 'remind', remind })]),
    ...(due === null || (remind !== null && due === dayOf(remind)) ? [] : [badge({ kind: 'due', due })]),
    ...(priority === null ? [] : [badge({ kind: 'priority', priority })]),
    ...(heading === null ? [] : [el('span', 'find-task-heading', heading)]),
  ];
  const meta = el('span', 'find-task-meta');
  meta.append(...parts.flatMap((part, at) => (at === 0 ? [part] : [el('span', 'find-task-dot', '·'), part])));

  // The badges are buttons too, so they stand beside the title and not in it.
  const body = el('div', 'find-task-body');
  body.append(title, ...(parts.length > 0 ? [meta] : []));
  const row = el('div', done ? 'find-task done' : 'find-task');
  row.dataset['findLine'] = '';
  row.append(box, body);
  return row;
}

/** Reached with the arrow keys from the title, so that the list stays one Tab stop. */
function asPart(control: HTMLButtonElement): HTMLButtonElement {
  control.dataset['findPart'] = '';
  return control;
}
