/** The in-process card book (req-541): ids count up and are never reused. */
import type { ConsentCard } from '../core/consent-gate';
import type { CardBook } from './card-book';

export class InProcessCardBook implements CardBook {
  private readonly cards = new Map<string, ConsentCard>();
  private next = 1;

  mint(): Promise<string> {
    const id = `c-${this.next}`;
    this.next += 1;
    return Promise.resolve(id);
  }

  get(id: string): Promise<ConsentCard | null> {
    return Promise.resolve(this.cards.get(id) ?? null);
  }

  put(card: ConsentCard): Promise<void> {
    this.cards.set(card.id, card);
    return Promise.resolve();
  }

  all(): Promise<readonly ConsentCard[]> {
    return Promise.resolve([...this.cards.values()]);
  }
}
