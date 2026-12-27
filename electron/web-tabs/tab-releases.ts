/**
 * The releases of the owner's own tabs (ADR-0193). One is made in one place only: from his press on a card that was
 * issued here and is answered once. It lies in memory, so none outlives Drey.
 */
import { randomUUID } from 'node:crypto';
import type { TabRelease, TabReleaseAsk, WebTabAnswer, WebTabNeed } from '../../shared/plugin-api/web-tabs';

/** For which conversation, tab and origin. `app`: an app of his own, so every tab at this origin. */
export interface ReleaseFor {
  readonly chat: string;
  readonly tab: string;
  readonly site: string;
  readonly app: boolean;
}

export class TabReleases {
  private readonly held = new Set<TabRelease>();
  private readonly open = new Map<string, (answer: WebTabAnswer) => void>();

  find({ chat, tab, site }: Pick<ReleaseFor, 'chat' | 'tab' | 'site'>): TabRelease | undefined {
    return [...this.held].find((one) => one.chat === chat && one.site === site && (one.tab === null || one.tab === tab));
  }

  /** Shows the card and waits. Rejects when `signal` ends the answer in the chat. */
  async ask(release: TabReleaseAsk, waits: (need: WebTabNeed | null) => void, signal: AbortSignal): Promise<boolean> {
    signal.throwIfAborted();
    const id = randomUUID();
    let stop = (): void => undefined;
    try {
      const answer = await new Promise<WebTabAnswer>((resolve, reject) => {
        stop = () => reject(signal.reason as Error);
        signal.addEventListener('abort', stop, { once: true });
        this.open.set(id, resolve);
        waits({ id, kind: 'release', release });
      });
      return answer === 'continue';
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
    open?.(answer);
    return open !== undefined;
  }

  /** The tab, or its site, is closed to the Assistant by now. */
  close(tab: string, site: string | null): void {
    [...this.held].filter((one) => one.tab === tab || one.site === site).forEach((one) => one.end());
  }

  /** The chat, or the folder of chats, at `place` is no more, or he stopped its answer. */
  chatOver(place: string): void {
    [...this.held].filter(({ chat }) => chat === place || chat.startsWith(`${place}/`)).forEach((one) => one.end());
  }

  /** After his yes. What another conversation held of the same tab ends. */
  give({ chat, tab, site, app }: ReleaseFor): TabRelease {
    for (const one of [...this.held]) {
      if (one.tab === tab || (one.site === site && (app || one.tab === null))) {
        one.end();
      }
    }
    const over = new AbortController();
    const release = Object.freeze({
      chat,
      site,
      tab: app ? null : tab,
      over: over.signal,
      end: () => {
        this.held.delete(release);
        over.abort();
      },
    }) as unknown as TabRelease;
    this.held.add(release);
    return release;
  }
}
