/**
 * The consent gate over registered kinds (req-541, ADR-0108): a proposal of an unknown kind or a refused
 * payload draws no card; a card runs only on confirm, once; dismiss runs nothing. A run that throws is a
 * failed result on the card, never an exception out of the gate.
 */
import type { ConsentCard, ConsentGate, ConsentKind, DecideOutcome, ProposeOutcome } from '../core/consent-gate';
import type { CardBook } from './card-book';

export class KindConsentGate implements ConsentGate {
  private readonly kinds = new Map<string, ConsentKind<unknown>>();
  /**
   * Cards being decided. The id is reserved before the first await, so two decisions in the same tick (a
   * double click, the desk and the phone) cannot both pass the pending check: the second is refused.
   */
  private readonly deciding = new Set<string>();

  constructor(private readonly book: CardBook) {}

  /** A module adds a kind; a second registration of the same name is a programming error. */
  register<P>(name: string, kind: ConsentKind<P>): void {
    if (this.kinds.has(name)) throw new Error(`Consent kind "${name}" is already registered.`);
    this.kinds.set(name, kind as ConsentKind<unknown>);
  }

  async propose(kind: string, payload: unknown): Promise<ProposeOutcome> {
    const handler = this.kinds.get(kind);
    if (handler === undefined) return { ok: false, error: `Unknown proposal kind "${kind}".` };
    const refusal = handler.refuse?.(payload) ?? null;
    if (refusal !== null) return { ok: false, error: refusal };
    const card: ConsentCard = { id: await this.book.mint(), kind, payload, summary: handler.summary(payload), state: 'pending' };
    await this.book.put(card);
    return { ok: true, card };
  }

  confirm(id: string): Promise<DecideOutcome> {
    return this.decide(id, async (card) => {
      const handler = this.kinds.get(card.kind);
      if (handler === undefined) return { ok: false, error: `Unknown proposal kind "${card.kind}".` };
      const result = await handler.run(card.payload).catch((error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : String(error) }));
      const decided: ConsentCard = { ...card, state: 'confirmed', result };
      await this.book.put(decided);
      return { ok: true, card: decided };
    });
  }

  dismiss(id: string): Promise<DecideOutcome> {
    return this.decide(id, async (card) => {
      const decided: ConsentCard = { ...card, state: 'dismissed' };
      await this.book.put(decided);
      return { ok: true, card: decided };
    });
  }

  async pending(): Promise<readonly ConsentCard[]> {
    return (await this.book.all()).filter((card) => card.state === 'pending');
  }

  /** Reserves the card synchronously, decides it once it reads as pending, and releases it on every path. */
  private async decide(id: string, decision: (card: ConsentCard) => Promise<DecideOutcome>): Promise<DecideOutcome> {
    if (this.deciding.has(id)) return { ok: false, error: `Card ${id} is already decided.` };
    this.deciding.add(id);
    try {
      const card = await this.book.get(id);
      if (card === null) return { ok: false, error: `No card ${id}.` };
      if (card.state !== 'pending') return { ok: false, error: `Card ${id} is already decided.` };
      return await decision(card);
    } finally {
      this.deciding.delete(id);
    }
  }
}
