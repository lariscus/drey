// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { buildCheckBox } from '../../../shared/markdown/check-box';
import { dueState, todayIso, type TaskRecord } from '../shared/tasks.js';
import { button, el } from './dom.js';
import { shortDue } from './task-badge.js';
import { openDuePicker, openPriorityPicker } from './task-meta.js';

type Priority = 'highest' | 'high' | 'low' | null;

/** What a row does to its task. */
export interface TaskActions {
  toggleTask(task: TaskRecord): Promise<void>;
  changeTaskDue(task: TaskRecord, due: string | null): Promise<void>;
  changeTaskPriority(task: TaskRecord, priority: Priority): Promise<void>;
}

/** One task: the checkbox, the title that opens its line, and a line of kind, due date, priority and heading. */
export function taskRow(api: DreyPluginApi, actions: TaskActions, task: TaskRecord): HTMLElement {
  const t = api.i18n.t;
  const wrap = el('div', task.done ? 'find-task done' : 'find-task');
  wrap.dataset['findLine'] = '';
  const box = asPart(button('find-task-box', () => void actions.toggleTask(task)));
  box.setAttribute('role', 'checkbox');
  box.setAttribute('aria-checked', String(task.done));
  box.setAttribute('aria-label', t(task.done ? 'tasks.panel.task.mark_not_done' : 'tasks.panel.task.mark_done'));
  box.appendChild(buildCheckBox(document, task.done));

  const title = button('find-task-title', () => void api.documents.open(task.path, task.line, { vaultId: task.vaultId }));
  title.textContent = task.text || t('tasks.panel.task.untitled');
  title.dataset['findRow'] = `${task.vaultId} ${task.path}:${task.line}`;

  // Beside the title, not inside it: its badges are buttons too.
  const meta = el('span', 'find-task-meta');
  for (const part of metaParts(api, actions, task)) {
    if (meta.childElementCount > 0) {
      meta.appendChild(el('span', 'find-task-dot', '·'));
    }
    meta.appendChild(part);
  }
  const body = el('div', 'find-task-body');
  body.append(title, ...(meta.childElementCount > 0 ? [meta] : []));
  wrap.append(box, body);
  return wrap;
}

function metaParts(api: DreyPluginApi, actions: TaskActions, task: TaskRecord): HTMLElement[] {
  return [
    ...(task.kind === 'tag' ? [el('span', 'find-task-kind', api.i18n.t('tasks.panel.task.kind_tag'))] : []),
    ...(task.due === null ? [] : [dueBadge(api, actions, task, task.due)]),
    ...(task.priority === null ? [] : [priorityBadge(api, actions, task, task.priority)]),
    ...(task.heading === null ? [] : [el('span', 'find-task-heading', task.heading)]),
  ];
}

function dueBadge(api: DreyPluginApi, actions: TaskActions, task: TaskRecord, due: string): HTMLElement {
  const state = dueState(due, todayIso());
  const label = api.i18n.t('tasks.panel.task.change_due', { due });
  const badge = button(
    `find-badge ${state}`,
    (at) => {
      const { left, bottom, top } = at.getBoundingClientRect();
      openDuePicker({ left, top: bottom, above: top }, due, (value) => void actions.changeTaskDue(task, value));
    },
    label,
  );
  badge.append(api.ui.icon('calendar'), el('span', '', state === 'today' ? api.i18n.t('tasks.panel.due.today') : shortDue(due, api.i18n.locale)));
  return asPart(badge);
}

function priorityBadge(api: DreyPluginApi, actions: TaskActions, task: TaskRecord, priority: Exclude<Priority, null>): HTMLElement {
  const name = api.i18n.lookup(`tasks.panel.priority.${priority}`);
  const badge = button(
    `find-badge prio-${priority}`,
    (at) => {
      const { left, bottom, top } = at.getBoundingClientRect();
      openPriorityPicker({ left, top: bottom, above: top }, (value) => void actions.changeTaskPriority(task, value));
    },
    api.i18n.t('tasks.panel.task.change_priority', { priority: name }),
  );
  badge.append(api.ui.icon(priority === 'low' ? 'arrow-down' : 'arrow-up'), el('span', '', name));
  return asPart(badge);
}

/** Reached with the arrow keys from the title, so that the list stays one Tab stop. */
function asPart(control: HTMLButtonElement): HTMLButtonElement {
  control.dataset['findPart'] = '';
  return control;
}
