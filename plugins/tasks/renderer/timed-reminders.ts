// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { formatDate, formatTime } from '../../../shared/timestamp.js';
import type { TaskRecord } from '../shared/tasks.js';
import { dayName, dayOf } from './marks.js';
import type { TaskList } from './task-list.js';

/** Where the plugin keeps what it has told. */
const STATE = 'timedReminders';
const MINUTE = 60_000;
/** The system lets a window in the background look once a minute, so one that comes this late is still on time. */
const LATE = 2 * MINUTE;

/** A reminder that was sent. It counts as the same one while its time and its note or its text stay. */
interface Told {
  readonly at: string;
  readonly vaultId: string;
  readonly path: string;
  readonly text: string;
}

interface State {
  /** The vaults seen so far. What lies in the past when a vault is first seen, as in an old collection of notes, is not sent. */
  readonly vaults: readonly string[];
  readonly told: readonly Told[];
}

type Reminder = TaskRecord & { readonly remind: string };

const isReminder = (task: TaskRecord): task is Reminder => typeof task.remind === 'string';
const same = (told: Told, task: Reminder): boolean =>
  told.at === task.remind && (told.text === task.text || (told.path === task.path && told.vaultId === task.vaultId));
const momentOf = (remind: string): number => new Date(remind.replace(' ', 'T')).getTime();

/**
 * One system notification for each open task with a time, at that time; one that fell while Drey was closed or the
 * computer slept comes at the next look, once. It looks after each pull of the index (`check`), once a minute, and at
 * the time of the next one.
 */
export function startTimedReminders(api: DreyPluginApi, list: TaskList): { check(): Promise<void>; stop(): void } {
  let busy = false;
  let stopped = false;
  let first = true;
  let next: number | undefined;

  const look = async (): Promise<void> => {
    const now = new Date();
    const open = list.onDisk.filter(isReminder);
    const due = open.filter(({ done, remind }) => !done && remind <= `${formatDate(now)} ${formatTime(now)}`);
    const { vaults, told } = (await api.settings.get<State>(STATE)) ?? { vaults: [], told: [] };
    const fresh = due.filter((task) => !told.some((one) => same(one, task)));
    // Only at the start, where no note is being renamed: what no line stands for any more is forgotten.
    const shown = new Set(list.vaultIds);
    const kept =
      first && list.isWhole
        ? told.filter((one) => !shown.has(one.vaultId) || open.some((task) => same(one, task)))
        : told;
    first = false;
    fresh.filter(({ vaultId }) => vaults.includes(vaultId)).forEach((task) => notify(api, list, task, now));
    const seen = [...new Set([...vaults, ...shown])];
    if (fresh.length > 0 || kept.length < told.length || seen.length > vaults.length) {
      const added = fresh.map(({ remind, vaultId, path, text }): Told => ({ at: remind, vaultId, path, text }));
      await api.settings.set(STATE, { vaults: seen, told: [...kept, ...added] } satisfies State);
    }
    const waits = open
      .filter(({ done }) => !done)
      .map(({ remind }) => momentOf(remind) - Date.now())
      .filter((wait) => wait > 0 && wait < MINUTE);
    clearTimeout(next);
    next = waits.length === 0 || stopped ? undefined : window.setTimeout(() => void check(), Math.min(...waits));
  };

  const check = async (): Promise<void> => {
    if (busy || stopped || !list.complete) {
      return;
    }
    busy = true;
    try {
      await look();
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void check(), MINUTE);
  return {
    check,
    stop: () => {
      stopped = true;
      clearInterval(timer);
      clearTimeout(next);
    },
  };
}

function notify(api: DreyPluginApi, list: TaskList, task: Reminder, now: Date): void {
  const { t } = api.i18n;
  const { remind, vaultId, path, text } = task;
  const [day, time] = remind.split(' ') as [string, string];
  const isLate = now.getTime() - momentOf(remind) >= LATE;
  const at = dayOf(remind) === formatDate(now) ? time : `${dayName(api, day)} ${time}`;
  void api.ui.notify({
    title: text || t('tasks.panel.task.untitled'),
    body: isLate ? t('tasks.reminder.missed', { at }) : time,
    // Each stands by itself in the list of the system.
    tag: `task ${vaultId} ${path} ${remind} ${text}`,
    onClick: () => {
      // The line may have moved since.
      const here = list.onDisk.find(
        (one) => one.vaultId === vaultId && one.path === path && one.text === text && one.remind === remind,
      );
      void api.documents.open(path, (here ?? task).line, { vaultId });
    },
  });
}
