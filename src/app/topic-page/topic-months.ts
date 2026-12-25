import { signal, type Signal } from '@angular/core';
import type { TopicEntry, TopicMonth, TopicPage } from '../../../shared/ipc-api';

/** A month on the page: unfolded it shows the entries that are here, and how many are still missing. */
export interface ShownMonth extends TopicMonth {
  readonly open: boolean;
  readonly entries: readonly TopicEntry[];
}

/** The months of one page: the newest is open, the others bring their entries when they are unfolded. */
export class TopicMonths {
  private readonly months = signal<readonly ShownMonth[]>([]);
  readonly shown: Signal<readonly ShownMonth[]> = this.months.asReadonly();

  constructor(private readonly read: (month: string, offset: number) => Promise<readonly TopicEntry[]>) {}

  /** A page was read: the months he had open stay open, with their entries read anew. */
  async take(page: TopicPage): Promise<void> {
    const open = new Set(this.months().filter((month) => month.open).map(({ month }) => month));
    const months = page.months.map((month, i) => ({ ...month, open: i === 0, entries: i === 0 ? page.entries : [] }));
    const reopened = await Promise.all(
      months.map(async (month, i) => (i > 0 && open.has(month.month) ? { ...month, open: true, entries: await this.read(month.month, 0) } : month)),
    );
    this.months.set(reopened);
  }

  async toggle(month: string): Promise<void> {
    const at = this.months().find((shown) => shown.month === month);
    if (at === undefined) {
      return;
    }
    if (!at.open && at.entries.length === 0) {
      await this.more(month);
    }
    this.change(month, () => ({ open: !at.open }));
  }

  /** The next entries of the month; one that is here already is not shown twice. */
  async more(month: string): Promise<void> {
    const offset = this.months().find((shown) => shown.month === month)?.entries.length ?? 0;
    const next = await this.read(month, offset);
    this.change(month, ({ entries }) => {
      const here = new Set(entries.map(({ id }) => id));
      const added = next.filter(({ id }) => !here.has(id));
      // Fewer came than were counted: the notes changed meanwhile, and nothing more is to be had.
      return { entries: [...entries, ...added], ...(added.length === 0 ? { count: entries.length } : {}) };
    });
  }

  private change(month: string, to: (shown: ShownMonth) => Partial<ShownMonth>): void {
    this.months.update((all) => all.map((shown) => (shown.month === month ? { ...shown, ...to(shown) } : shown)));
  }
}
