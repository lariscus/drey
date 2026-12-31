import type { MessageKey, MessageParams } from '../../../shared/i18n';
import type { TopicDateSource, TopicEntry } from '../../../shared/ipc-api';
import type { SdkTaskRecord } from '../../../shared/plugin-api';
import { formatDate } from '../../../shared/timestamp';

/** What the labels need of `I18nService`. */
interface Texts {
  readonly locale: string;
  t(key: MessageKey, params?: MessageParams): string;
  formatDayDate(date: Date, now?: Date): string;
}

const SOURCES: Readonly<Record<Exclude<TopicDateSource, 'daily'>, MessageKey>> = {
  heading: 'topic.entry.from_heading',
  updated: 'topic.entry.from_updated',
  file: 'topic.entry.from_file',
};

function dateOf(day: string): Date {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

/** `Today`, `Tue, Dec 22`, and with the year when it is another one. */
export function dayLabel(texts: Texts, day: string, now: Date): string {
  return day === formatDate(now) ? texts.t('topic.today') : texts.formatDayDate(dateOf(day), now);
}

/** What stands beside the day: the time of a daily note's entry, else the note, and the heading. */
export function placeLabel({ time, note, heading }: TopicEntry): string {
  return [time ?? note ?? '', heading].filter((part) => part !== '').join(', ');
}

/** Where a click leads, and where the day comes from when no daily note says it. */
export function entryHint(texts: Texts, { source, path }: TopicEntry): string {
  return source === 'daily' ? texts.t('topic.entry.open_daily') : texts.t(SOURCES[source], { file: path.slice(path.lastIndexOf('/') + 1) });
}

/** `December 2026`. */
export function monthLabel(texts: Texts, month: string): string {
  return new Intl.DateTimeFormat(texts.locale, { month: 'long', year: 'numeric' }).format(dateOf(`${month}-01`));
}

export interface DueLabel {
  readonly text: string;
  readonly state: 'late' | 'today' | 'later';
}

/** `Today`, `Dec 22`, and with the time where the task reminds him that day. */
export function dueLabel(texts: Texts, due: string, now: Date, remind?: string | null): DueLabel {
  const today = formatDate(now);
  const state = due < today ? 'late' : due === today ? 'today' : 'later';
  const year = due.startsWith(String(now.getFullYear())) ? {} : { year: 'numeric' as const };
  const date = new Intl.DateTimeFormat(texts.locale, { month: 'short', day: 'numeric', ...year }).format(dateOf(due));
  const time = remind?.startsWith(due) === true ? remind.slice(due.length) : '';
  return { text: `${state === 'today' ? texts.t('topic.today') : date}${time}`, state };
}

/** The task without the topic itself, which the page's title says. */
export function taskText({ text }: SdkTaskRecord, topic: string): string {
  return text.split(/\s+/).filter((word) => word.toLowerCase() !== `#${topic}`).join(' ') || text;
}
