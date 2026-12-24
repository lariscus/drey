import { computed, signal } from '@angular/core';
import type { DreyApi, TopicPage, TopicProblem, TopicState } from '../../../shared/ipc-api';
import type { SdkTaskRecord } from '../../../shared/plugin-api';
import type { TopicDrafts } from './topic-drafts';
import { TopicMonths } from './topic-months';
import { followed, isOutdated, shownTasks, withDone, type ShownTask } from './topic-tasks';

export type TopicCalls = Pick<DreyApi, 'topicPage' | 'topicState' | 'topicMonth' | 'topicWrite' | 'topicSetDone'>;

/** Notes change in bursts; the page asks once after them. */
const SETTLE_MS = 400;
/** So long after he wrote, what the indexes learn of it belongs on the page without a click. */
const JUST_WRITTEN_MS = 3000;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * One open topic page: what it shows, and what he did on it. It lives as long as its tab, whichever area the tab stands
 * in. The notes may change under it: then the page stays as it is and says so (`outdated`), and `load` shows them.
 */
export class TopicSession {
  readonly page = signal<TopicPage | null>(null);
  readonly failed = signal<string | null>(null);
  readonly outdated = signal(false);
  readonly tasks = signal<readonly ShownTask[]>([]);
  readonly openTasks = computed(() => this.tasks().filter(({ done }) => !done).length);
  /** The entries he opened whole. */
  readonly whole = signal<ReadonlySet<string>>(new Set());
  readonly allWhole = signal(false);
  readonly allTasks = signal(false);
  readonly saving = signal(false);
  readonly problem = signal<TopicProblem>(null);
  /** How often he wrote here: with each time the field is empty again and the page starts at its top. */
  readonly written = signal(0);
  readonly months: TopicMonths;
  scrollTop = 0;
  /** The next time the page is shown it takes the keyboard. */
  wantsFocus = true;

  private readings = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writtenAt = 0;

  constructor(
    readonly topic: string,
    private readonly api: TopicCalls,
    readonly drafts: Pick<TopicDrafts, 'get' | 'set'>,
  ) {
    this.months = new TopicMonths((month, offset) => api.topicMonth({ topic, month, offset }));
  }

  /** Reads the page anew. Of overlapping readings the last one counts. `keepDone`: the tasks he struck through stay. */
  async load({ keepDone = false } = {}): Promise<void> {
    const mine = ++this.readings;
    try {
      const page = await this.api.topicPage(this.topic);
      if (mine !== this.readings) {
        return;
      }
      if (page.byMonth) {
        await this.months.take(page);
      }
      this.failed.set(null);
      this.tasks.update((before) => (keepDone ? withDone(shownTasks(page.tasks), before) : shownTasks(page.tasks)));
      this.page.set(page);
      this.outdated.set(false);
    } catch (error) {
      if (mine === this.readings) {
        this.failed.set(messageOf(error));
      }
    }
  }

  /** The tab comes to the front again: what changed meanwhile is read, for nobody was looking. */
  async comeBack(): Promise<void> {
    if (this.page() === null) {
      await this.load();
      return;
    }
    await this.compare();
    if (this.outdated()) {
      await this.load();
    }
  }

  /** Something in the notes changed; the page compares itself soon. */
  notesChanged(): void {
    clearTimeout(this.timer ?? undefined);
    this.timer = setTimeout(() => void this.compare(), SETTLE_MS);
  }

  async compare(): Promise<void> {
    const page = this.page();
    if (page === null) {
      return;
    }
    let now: TopicState;
    try {
      now = await this.api.topicState(this.topic);
    } catch {
      return; // Nothing new is known: the page stays as it is.
    }
    if (this.page() !== page) {
      return;
    }
    const outdated = isOutdated(this.tasks(), page, now);
    this.tasks.update((shown) => followed(shown, page, now));
    const isEmpty = page.months.length === 0; // Nothing he could be reading.
    if (outdated && (isEmpty || Date.now() - this.writtenAt < JUST_WRITTEN_MS)) {
      await this.load({ keepDone: true });
      return;
    }
    this.outdated.set(outdated);
  }

  /** Ticks or reopens a task in its note; the reason when that was not possible. */
  async setDone(row: ShownTask, done: boolean): Promise<TopicProblem> {
    this.changeTask(row.task, { busy: true });
    const problem = await this.api.topicSetDone(row.task, done).catch(messageOf);
    this.changeTask(row.task, problem === null ? { busy: false, done, own: true } : { busy: false });
    return problem;
  }

  /** Adds the words of the field to today's note. They are given up only when the note has them; else `problem` says why. */
  async write(text: string): Promise<void> {
    if (this.saving() || text.trim() === '') {
      return;
    }
    this.saving.set(true);
    this.problem.set(null);
    const problem = await this.api.topicWrite(this.topic, text).catch(messageOf);
    this.saving.set(false);
    this.problem.set(problem);
    if (problem === null) {
      this.drafts.set(this.topic, '');
      this.writtenAt = Date.now();
      this.written.update((count) => count + 1); // Before the reading: the field must not offer the same words again.
      await this.load({ keepDone: true });
    }
  }

  toggleWhole(id: string, whole: boolean): void {
    this.whole.update((ids) => new Set(whole ? [...ids, id] : [...ids].filter((other) => other !== id)));
  }

  close(): void {
    clearTimeout(this.timer ?? undefined);
    this.readings++;
  }

  private changeTask(task: SdkTaskRecord, to: Partial<ShownTask>): void {
    this.tasks.update((shown) => shown.map((row) => (row.task === task ? { ...row, ...to } : row)));
  }
}
