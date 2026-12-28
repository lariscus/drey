/**
 * The things of an ability above the message field (ADR-0204): the one the open chat belongs to and the one the tab in
 * front shows. A mark stands only once its title was read, and only what has a mark goes along with a message.
 */
import { keyOfThing, thingOfKey, type ThingRef } from '../../../shared/conversation';

export interface ThingPorts {
  /** The thing a tab shows, by the tab's key. */
  ofTab(tab: string): Promise<ThingRef | null>;
  /** Null: the thing or its ability is gone. */
  titleOf(thing: ThingRef): Promise<string | null>;
}

export interface ThingMark {
  readonly key: string;
  readonly thing: ThingRef;
  readonly title: string;
}

export class ThingMarks {
  private tab: string | null = null;
  private shown: string | null = null;
  /** Null: gone, or not to be read. */
  private readonly titles = new Map<string, string | null>();
  private readonly reading = new Map<string, Promise<void>>();
  private lookup: Promise<void> = Promise.resolve();
  private readonly dropped = new Set<string>();

  constructor(
    private readonly ports: ThingPorts,
    /** The key of the thing the open chat belongs to. */
    private readonly own: () => string | null,
    private readonly changed: () => void,
  ) {}

  /** The tab of a plugin in front; null: another one, or none. */
  follow(tab: string | null): void {
    if (tab !== this.tab) {
      this.tab = tab;
      this.shown = null;
      this.dropped.clear();
      this.look();
      this.changed();
    }
  }

  /** Another chat was opened: what he took off the last one stands again. */
  anew(): void {
    this.dropped.clear();
  }

  /** What stands above the message field. */
  all(): readonly ThingMark[] {
    return [...new Set([this.own(), this.shown])].flatMap((key) => (key === null || this.dropped.has(key) ? [] : this.markOf(key)));
  }

  /** The thing of the open chat, whatever he took off. */
  ofChat(): readonly ThingMark[] {
    const own = this.own();
    return own === null ? [] : this.markOf(own);
  }

  isOfChat(key: string): boolean {
    return this.own() === key;
  }

  /** The key of the thing in front, while its mark stands. */
  inFront(): string | null {
    return this.all().find(({ key }) => key === this.shown)?.key ?? null;
  }

  drop(key: string): void {
    this.dropped.add(key);
    this.changed();
  }

  /** What is known by now; null: gone, or not read yet. */
  titleOf(key: string): string | null {
    return this.titles.get(key) ?? null;
  }

  /** Resolves once the titles of these things, and of what is marked, are known. */
  async ready(keys: readonly string[] = []): Promise<void> {
    await this.lookup;
    await Promise.all([...keys, this.own(), this.shown].flatMap((key) => (key === null ? [] : [this.read(key)])));
  }

  /** An ability came, went or has news of its things: everything known is read again. */
  refresh(): void {
    const known = [...this.titles.keys()];
    this.reading.clear();
    this.look();
    known.forEach((key) => void this.read(key, true));
  }

  private markOf(key: string): readonly ThingMark[] {
    void this.read(key);
    const title = this.titles.get(key) ?? null;
    const thing = thingOfKey(key);
    return title === null || thing === null ? [] : [{ key, thing, title }];
  }

  private look(): void {
    const tab = this.tab;
    const asked = tab === null ? Promise.resolve(null) : this.ports.ofTab(tab).catch(() => null);
    this.lookup = asked.then(async (thing) => {
      const key = thing === null ? null : keyOfThing(thing);
      if (key !== null) {
        await this.read(key);
      }
      if (tab === this.tab && key !== this.shown) {
        this.shown = key;
        this.changed();
      }
    });
  }

  private read(key: string, again = false): Promise<void> {
    const running = this.reading.get(key);
    const thing = thingOfKey(key);
    if (running !== undefined || thing === null || (this.titles.has(key) && !again)) {
      return running ?? Promise.resolve();
    }
    const read = this.ports
      .titleOf(thing)
      .catch(() => null)
      .then((title) => {
        if (this.reading.get(key) !== read) {
          return; // asked again meanwhile
        }
        this.reading.delete(key);
        const news = this.titles.get(key) !== title;
        this.titles.set(key, title);
        if (news) {
          this.changed();
        }
      });
    this.reading.set(key, read);
    return read;
  }
}
