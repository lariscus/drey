// i18n: catalog
import type { DreyPluginApi, PluginSettingsPageContrib } from '../../../shared/plugin-api/renderer';
import { formatDate } from '../../../shared/timestamp.js';
import { dayOf, dueState } from './marks.js';
import type { TaskList } from './task-list.js';

/** Whether the owner wants the reminder; absent = yes. */
const ENABLED = 'remindersEnabled';
/** The day the last one was sent. */
const LAST_DAY = 'remindersLastDay';

/**
 * One system notification a day that counts the open tasks due today or overdue, in the files of every vault. It looks
 * after each pull of the index (`check`) and once a minute, so a new day is noticed while nothing happens.
 */
export function startReminders(
  api: DreyPluginApi,
  list: TaskList,
  openPanel: () => void,
): { check(): Promise<void>; stop(): void } {
  let busy = false;
  let stopped = false;
  const check = async (): Promise<void> => {
    if (busy || stopped || !list.complete) {
      return;
    }
    busy = true;
    try {
      const today = formatDate(new Date());
      if (
        (await api.settings.get<boolean>(ENABLED)) === false ||
        (await api.settings.get<string>(LAST_DAY)) === today
      ) {
        return;
      }
      // One that reminds him today at its time has a notification of its own.
      const states = list.onDisk.flatMap(({ done, due, remind }) =>
        done || due === null || (due === today && remind && dayOf(remind) === today) ? [] : [dueState(due)],
      );
      const count = (state: string): number => states.filter((other) => other === state).length;
      const [dueToday, overdue] = [count('today'), count('overdue')];
      // A day on which nothing is due yet is not used up. Once sent it is, whatever the system does with it.
      if (dueToday + overdue > 0) {
        notify(api, dueToday, overdue, openPanel);
        await api.settings.set(LAST_DAY, today);
      }
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void check(), 60_000);
  return {
    check,
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}

function notify(api: DreyPluginApi, today: number, overdue: number, onClick: () => void): void {
  const t = api.i18n.t;
  const due = overdue === 0 ? t('tasks.reminder.due', { count: today }) : t('tasks.reminder.both', { today, overdue });
  void api.ui.notify({
    title: t(today === 0 ? 'tasks.reminder.overdue_title' : 'tasks.reminder.due_title'),
    body: today === 0 ? t('tasks.reminder.overdue', { count: overdue }) : due,
    // A later one takes the place of the one before.
    tag: 'tasks-due',
    onClick,
  });
}

/** Settings, Tasks: the switch of the reminder. */
export function reminderSettings(api: DreyPluginApi): PluginSettingsPageContrib {
  const t = api.i18n.t;
  const entry = {
    key: 'tasks.reminders',
    label: t('tasks.settings.reminders'),
    description: t('tasks.settings.reminders_desc'),
  };
  return {
    id: 'tasks',
    label: t('tasks.settings.label'),
    hint: t('tasks.settings.hint'),
    entries: [entry],
    mount: (body) => {
      const card = api.ui.settings.card();
      const box = card.row(entry).toggle({ value: true, onChange: (value) => void api.settings.set(ENABLED, value) });
      body.appendChild(card.element);
      void api.settings.get<boolean>(ENABLED).then((value) => (box.checked = value !== false));
      return () => card.element.remove();
    },
  };
}
