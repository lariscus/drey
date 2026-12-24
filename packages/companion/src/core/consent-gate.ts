/**
 * The consent gate, one of the four core parts (ADR-0108, ADR-0118): a proposal becomes a
 * card, and only a card the owner confirmed runs. A module adds kinds; it never runs anything itself.
 */

/** A proposal kind a module registers: how its card reads, and what a confirm runs. */
export interface ConsentKind<P> {
  /** One line the card shows (the host words it; the core only carries it). */
  summary(payload: P): string;
  /** Checked at the proposal: a refusal draws no card. Absent = every payload is acceptable. */
  refuse?(payload: P): string | null;
  /** Runs the confirmed card. Never called before the owner's confirm. */
  run(payload: P): Promise<ConsentRunResult>;
}

export type ConsentRunResult = { readonly ok: true; readonly detail?: string } | { readonly ok: false; readonly error: string };

export type CardState = 'pending' | 'confirmed' | 'dismissed';

/** A card. Ids are `c-<n>`, never reused. */
export interface ConsentCard {
  readonly id: string;
  readonly kind: string;
  readonly payload: unknown;
  readonly summary: string;
  readonly state: CardState;
  /** The confirmed run's result; absent while pending or dismissed. */
  readonly result?: ConsentRunResult;
}

export type ProposeOutcome = { readonly ok: true; readonly card: ConsentCard } | { readonly ok: false; readonly error: string };

export type DecideOutcome = { readonly ok: true; readonly card: ConsentCard } | { readonly ok: false; readonly error: string };

export interface ConsentGate {
  propose(kind: string, payload: unknown): Promise<ProposeOutcome>;
  /** Runs the card's kind once; a card that is not pending is refused. */
  confirm(id: string): Promise<DecideOutcome>;
  /** Closes the card without running anything. */
  dismiss(id: string): Promise<DecideOutcome>;
  pending(): Promise<readonly ConsentCard[]>;
}
