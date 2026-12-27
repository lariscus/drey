/**
 * The releases of the owner's own tabs (ADR-0193). One is made in one place only: from his press on a card that was
 * issued here and is answered once. It lies in memory, so none outlives Drey.
 */
import { randomUUID } from 'node:crypto';
import { isHisNumber, networkNow } from './near-computers';
import type { TabRelease, TabReleaseAsk, WebTabAnswer, WebTabNeed } from '../../shared/plugin-api/web-tabs';

/** For which conversation, tab and origin. `app`: an app of his own. `everyTab`: every tab at this origin, on this computer only. */
export interface ReleaseFor {
  readonly chat: string;
  readonly tab: string;
  readonly site: string;
  readonly app: boolean;
  readonly everyTab: boolean;
}

export class TabReleases {
  private readonly held = new Set<TabRelease>();
  /** Those for a number of his network, with the networks this computer was in. */
  private readonly numbers = new Map<TabRelease, string>();
  private readonly open = new Map<string, { readonly network: boolean; readonly answer: (answer: WebTabAnswer) => void }>();

  /** `network`: which networks this computer is in now. */
  constructor(private readonly network: () => string = networkNow) {}

  find({ chat, tab, site }: Pick<ReleaseFor, 'chat' | 'tab' | 'site'>): TabRelease | undefined {
    this.leaveOtherNetwork();
    return [...this.held].find((one) => one.chat === chat && one.site === site && (one.tab === null || one.tab === tab));
  }

  /** Shows the card and waits for his answer. Rejects when `signal` ends the answer in the chat. */
  async ask(release: TabReleaseAsk, waits: (need: WebTabNeed | null) => void, signal: AbortSignal): Promise<WebTabAnswer> {
    signal.throwIfAborted();
    const id = randomUUID();
    let stop = (): void => undefined;
    try {
      return await new Promise<WebTabAnswer>((resolve, reject) => {
        stop = () => reject(signal.reason as Error);
        signal.addEventListener('abort', stop, { once: true });
        this.open.set(id, { network: release.network === true, answer: resolve });
        waits({ id, kind: 'release', release });
      });
    } finally {
      signal.removeEventListener('abort', stop);
      this.open.delete(id);
      waits(null);
    }
  }

  /** False: no card waits under this id, also after the first press. */
  answer(needId: string, answer: WebTabAnswer): boolean {
    const open = this.open.get(needId);
    this.open.delete(needId);
    // The tick is on the card of an address in his network alone.
    open?.answer(answer === 'own-app' && !open.network ? 'skip' : answer);
    return open !== undefined;
  }

  /** The tab, or its site, is closed to the Assistant by now. */
  close(tab: string, site: string | null): void {
    [...this.held].filter((one) => one.tab === tab || one.site === site).forEach((one) => one.end());
  }

  /** The computer woke up, perhaps elsewhere: behind a number of his network another computer can stand now. */
  networkOver(): void {
    this.numbers.forEach((_network, one) => one.end());
  }

  private leaveOtherNetwork(): void {
    const now = this.numbers.size === 0 ? '' : this.network();
    [...this.numbers].filter(([, network]) => network !== now).forEach(([one]) => one.end());
  }

  /** The chat, or the folder of chats, at `place` is no more, or he stopped its answer. */
  chatOver(place: string): void {
    [...this.held].filter(({ chat }) => chat === place || chat.startsWith(`${place}/`)).forEach((one) => one.end());
  }

  /** After his yes. What another conversation held of the same tab ends. */
  give({ chat, tab, site, app, everyTab }: ReleaseFor): TabRelease {
    for (const one of [...this.held]) {
      if (one.tab === tab || (one.site === site && (everyTab || one.tab === null))) {
        one.end();
      }
    }
    const over = new AbortController();
    const release = Object.freeze({
      chat,
      site,
      app,
      tab: everyTab ? null : tab,
      over: over.signal,
      end: () => {
        this.held.delete(release);
        this.numbers.delete(release);
        over.abort();
      },
    }) as unknown as TabRelease;
    this.held.add(release);
    if (isHisNumber(new URL(site))) {
      this.numbers.set(release, this.network());
    }
    return release;
  }
}
