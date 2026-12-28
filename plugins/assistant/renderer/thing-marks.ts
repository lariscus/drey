/**
 * The things of an ability above the message field (ADR-0204): the one the open chat belongs to and the one the tab in
 * front shows. A mark stands only once its title was read, and only what has a mark goes along with a message.
 */
import { keyOfThing, thingOfKey, type ThingRef } from '../../../shared/conversation';

export interface ThingPorts {
  /** The thing a tab shows, by the tab's key; for a text file by its path and its vault. */
  ofTab(tab: string, vaultId?: string): Promise<ThingRef | null>;
  /** Null: the thing or its ability is gone. */
  titleOf(thing: ThingRef): Promise<string | null>;
}

export interface ThingMark {
  readonly key: string;
  readonly thing: ThingRef;
  readonly title: string;
}

/** How long the chat list waits for titles: long enough for a plugin that has them in memory, too short to be felt as a stop. */
const MOMENT_MS = 500;

export class ThingMarks {
  private tab: string | null = null;
  private vaultId: string | undefined;
  private shown: string | null = null;
  /** Null: gone, or not to be read. */
  private readonly titles = new Map<string, string | null>();
  private readonly reading = new Map<string, Promise<void>>();
  /** Read before the last news: read again when asked for. */
  private readonly stale = new Set<string>();
  private readonly dropped = new Set<string>();

  constructor(
    private readonly ports: ThingPorts,
    /** The key of the thing the open chat belongs to. */
    private readonly own: () => string | null,
    private readonly changed: () => void,
  ) {}

  /** The tab in front, a text file by its path and its vault; null: none. */
  follow(tab: string | null, vaultId?: string): void {
    if (tab !== this.tab || vaultId !== this.vaultId) {
      this.tab = tab;
      this.vaultId = vaultId;
      if (this.shown !== null && this.shown !== this.own()) {
        this.dropped.delete(this.shown); // the one of the chat stays off until another chat is opened
      }
      this.shown = null;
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

  /** The thing the open chat belongs to, once it was looked for and not found: it is gone, or its plugin is off. */
  missing(): string | null {
    const own = this.own();
    return own !== null && this.titles.get(own) === null && !this.reading.has(own) ? own : null;
  }

  isOfChat(key: string): boolean {
    return this.own() === key;
  }

  /** The key of the thing in front, while its mark stands. */
  inFront(): string | null {
    return this.all().find(({ key }) => key === this.shown)?.key ?? null;
  }

  /** Whether the tab `tab` is in front and shows a thing, also once he took its mark off. */
  standsFor(tab: string): boolean {
    return tab === this.tab && this.shown !== null && this.titleOf(this.shown) !== null;
  }

  drop(key: string): void {
    this.dropped.add(key);
    this.changed();
  }

  /** What is known by now; null: gone, or not read yet. */
  titleOf(key: string): string | null {
    return this.titles.get(key) ?? null;
  }

  /** Resolves once the titles of these things are known, or after a moment: a plugin that does not answer holds nothing up. */
  async named(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      if (this.titles.get(key) === null) {
        this.stale.add(key); // it may be there by now
      }
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const moment = new Promise<void>((resolve) => (timer = setTimeout(resolve, MOMENT_MS)));
    await Promise.race([moment, Promise.all(keys.map((key) => this.read(key)))]);
    clearTimeout(timer);
  }

  /** An ability came, went or has news of its things: what is marked is read again now, the rest when it is asked for. */
  refresh(): void {
    [...this.titles.keys(), ...this.reading.keys()].forEach((key) => this.stale.add(key));
    this.look();
    const own = this.own();
    if (own !== null) {
      void this.read(own);
    }
  }

  private markOf(key: string): readonly ThingMark[] {
    void this.read(key);
    const title = this.titles.get(key) ?? null;
    const thing = thingOfKey(key);
    return title === null || thing === null ? [] : [{ key, thing, title }];
  }

  private look(): void {
    const { tab, vaultId } = this;
    const asked = tab === null ? Promise.resolve(null) : this.ports.ofTab(tab, vaultId).catch(() => null);
    void asked.then(async (thing) => {
      const key = thing === null ? null : keyOfThing(thing);
      if (tab === this.tab && vaultId === this.vaultId && key !== this.shown) {
        this.shown = key;
        this.changed();
      }
      if (key !== null) {
        await this.read(key);
      }
    });
  }

  private read(key: string): Promise<void> {
    const running = this.reading.get(key);
    const thing = thingOfKey(key);
    if (running !== undefined || thing === null || (this.titles.has(key) && !this.stale.has(key))) {
      return running ?? Promise.resolve();
    }
    this.stale.delete(key);
    const read = this.ports
      .titleOf(thing)
      .catch(() => null)
      .then((title) => {
        this.reading.delete(key);
        const news = this.titles.get(key) !== title;
        this.titles.set(key, title);
        if (this.stale.has(key) && (key === this.own() || key === this.shown)) {
          void this.read(key); // news came meanwhile
        }
        if (news) {
          this.changed();
        }
      });
    this.reading.set(key, read);
    return read;
  }
}
