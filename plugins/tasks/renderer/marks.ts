// i18n: catalog
/** How a due date and a priority look, and the pickers that change them: one for the list and the editor. */
import type { DatePickerOptions, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { formatDate } from '../../../shared/timestamp.js';
import { markText, PRIORITIES, type Mark, type MarkChange, type TaskPriority } from '../shared/task-line.js';
import { button, el } from './dom.js';

type DueState = 'overdue' | 'today' | 'future';

export function dueState(due: string): DueState {
  const today = formatDate(new Date());
  return due === today ? 'today' : due < today ? 'overdue' : 'future';
}

/** The class of a mark's colour. */
export const markClass = (mark: Mark): string =>
  mark.kind === 'priority' ? `prio-${mark.priority}` : dueState(mark.kind === 'due' ? mark.due : dayOf(mark.remind));

/** The day of a reminder; what follows it is the time. */
export const dayOf = (remind: string): string => remind.slice(0, 10);
const timeOf = (remind: string): string => remind.slice(11);

const priorityName = (api: DreyPluginApi, priority: TaskPriority): string =>
  api.i18n.lookup(`tasks.panel.priority.${priority}`);

/** `Nov 25`; with its year when that is another one than now. */
function shortDue(due: string, locale: string): string {
  const [year, month, day] = due.split('-').map(Number) as [number, number, number];
  const other = year !== new Date().getFullYear();
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    ...(other ? { year: 'numeric' } : {}),
  }).format(new Date(year, month - 1, day));
}

/** `Today`, else the day. */
export const dayName = (api: DreyPluginApi, day: string): string =>
  dueState(day) === 'today' ? api.i18n.t('tasks.panel.due.today') : shortDue(day, api.i18n.locale);

/** The short text of a mark; for a date it depends on today. */
export function markName(api: DreyPluginApi, mark: Mark): string {
  if (mark.kind === 'priority') {
    return priorityName(api, mark.priority);
  }
  return mark.kind === 'due' ? dayName(api, mark.due) : `${dayName(api, dayOf(mark.remind))} ${timeOf(mark.remind)}`;
}

/** Draws a mark into a badge: its icon, its text, and what a click does. */
export function drawMark<E extends HTMLElement>(api: DreyPluginApi, badge: E, mark: Mark): E {
  const { t } = api.i18n;
  const name = markName(api, mark);
  badge.title =
    mark.kind === 'due'
      ? t('tasks.panel.task.change_due', { due: mark.due })
      : mark.kind === 'remind'
        ? t('tasks.panel.task.change_remind', { at: mark.remind })
        : t('tasks.panel.task.change_priority', { priority: name });
  badge.setAttribute('aria-label', badge.title);
  badge.append(
    api.ui.icon(
      mark.kind === 'due'
        ? 'calendar'
        : mark.kind === 'remind'
          ? 'bell'
          : mark.priority === 'low'
            ? 'arrow-down'
            : 'arrow-up',
    ),
    el('span', '', name),
  );
  return badge;
}

/** Below the element or the place in a text it belongs to; `above` is that one's upper edge. */
export function anchorBelow(
  at: { readonly left: number; readonly top: number; readonly bottom: number } | null,
): DatePickerOptions['anchor'] {
  return at === null ? { left: 100, top: 100 } : { left: at.left, top: at.bottom, above: at.top };
}

let closeMenu = (): void => undefined;

/** Opens the picker for a mark. `commit` gets the choice, where one is made. */
export function openPicker(
  api: DreyPluginApi,
  anchor: DatePickerOptions['anchor'],
  mark: MarkChange,
  commit: (change: MarkChange) => void,
): void {
  closeMenu();
  if (mark.kind === 'due') {
    api.ui.pickDate({ anchor, value: mark.due, onCommit: (due) => commit({ kind: 'due', due }) });
  } else if (mark.kind === 'remind') {
    // Another day at the same time; the time itself is text in the note.
    const { remind } = mark;
    api.ui.pickDate({
      anchor,
      value: remind === null ? null : dayOf(remind),
      onCommit: (day) =>
        commit({ kind: 'remind', remind: day === null || remind === null ? null : `${day} ${timeOf(remind)}` }),
    });
  } else {
    openPriorityMenu(api, anchor, (priority) => commit({ kind: 'priority', priority }));
  }
}

/** A level's sign and name. */
export const priorityLabel = (api: DreyPluginApi, priority: TaskPriority): string =>
  `${markText({ kind: 'priority', priority })} ${priorityName(api, priority)}`;

function openPriorityMenu(
  api: DreyPluginApi,
  anchor: DatePickerOptions['anchor'],
  commit: (priority: TaskPriority | null) => void,
): void {
  const menu = el('div', 'tasks-picker tasks-prio-picker');
  const option = (className: string, label: string, priority: TaskPriority | null): HTMLElement => {
    const choice = button(className, () => {
      closeMenu();
      commit(priority);
    });
    choice.textContent = label;
    return choice;
  };
  menu.append(
    ...PRIORITIES.map((level) => option('', priorityLabel(api, level), level)),
    option('normal', api.i18n.t('tasks.priority.normal'), null),
  );
  const pressed = (event: MouseEvent): void => {
    if (!menu.contains(event.target as Node)) {
      closeMenu();
    }
  };
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu();
    }
  });
  document.addEventListener('mousedown', pressed, true);
  closeMenu = () => {
    closeMenu = () => undefined;
    document.removeEventListener('mousedown', pressed, true);
    menu.remove();
  };
  const within = (at: number, end: number): string => `${Math.max(8, Math.min(at, end))}px`;
  Object.assign(menu.style, {
    position: 'fixed',
    left: within(anchor.left, window.innerWidth - 300),
    top: within(anchor.top + 6, window.innerHeight - 90),
  });
  document.body.appendChild(menu);
  // Above a browser page, which lies over everything else of the window.
  api.ui.holdOverlay(menu);
  menu.querySelector('button')!.focus();
}
