import type { SdkTaskRecord } from '../plugin-api';

/** Where an entry's day comes from: the day's note, a date in a heading, `updated:` in the frontmatter, or the file. */
export type TopicDateSource = 'daily' | 'heading' | 'updated' | 'file';

/** One section that carries the topic, as the topic page shows it. */
export interface TopicEntry {
  readonly id: string;
  readonly vaultId: string;
  readonly path: string;
  /** Its heading line, from 1. */
  readonly line: number;
  /** `YYYY-MM-DD`. */
  readonly day: string;
  readonly source: TopicDateSource;
  /** `HH:mm` of a daily note's entry; null where no heading above it names one. */
  readonly time: string | null;
  /** The note's name without its extension; null for a daily note, which its day names. */
  readonly note: string | null;
  /** The heading without its time, its date and the topic itself; empty when nothing is left or it repeats the note. */
  readonly heading: string;
  /** Its Markdown without the frontmatter, the open tasks shown above, and a last line that only names the topic. */
  readonly text: string;
}

/** The entries of one month, `YYYY-MM`. */
export interface TopicMonth {
  readonly month: string;
  readonly count: number;
}

/** For each note of the topic a mark of what it says there: another mark, another text. A ticked task changes none. */
export type TopicMarks = Readonly<Record<string, string>>;

/** The state of a topic's notes: what an open page compares itself with. */
export interface TopicState {
  readonly marks: TopicMarks;
  /** The open tasks, the most important first; null while no plugin knows tasks. */
  readonly tasks: readonly SdkTaskRecord[] | null;
}

/** A topic page as it is opened. */
export interface TopicPage extends TopicState {
  readonly notes: number;
  /** The newest month first. */
  readonly months: readonly TopicMonth[];
  /** All entries, newest first; of many only the first ones of the newest month. */
  readonly entries: readonly TopicEntry[];
  /** `entries` are only the beginning: the page is folded by month. */
  readonly byMonth: boolean;
  /** The folders and notes that could not be read. */
  readonly unread: readonly string[];
}

export interface TopicMonthRequest {
  readonly topic: string;
  readonly month: string;
  /** How many of the month are there already. */
  readonly offset: number;
}

/** Why something was not done, for the owner to read; null when it was. */
export type TopicProblem = string | null;

export interface TopicIpc {
  topicPage(topic: string): Promise<TopicPage>;
  topicState(topic: string): Promise<TopicState>;
  topicMonth(request: TopicMonthRequest): Promise<readonly TopicEntry[]>;
  /** Adds `text` to today's note under the topic. */
  topicWrite(topic: string, text: string): Promise<TopicProblem>;
  topicSetDone(task: SdkTaskRecord, done: boolean): Promise<TopicProblem>;
}
