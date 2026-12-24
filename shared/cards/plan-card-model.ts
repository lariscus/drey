/**
 * req-896: the one plan card's model. Every place that draws a plan's parts --
 * the chat's proposal card, the ticket page's *Parts*, Mission Control and the phone -- draws it from this view and
 * these rules (owner, 2026-12-12): one card from proposal to done.
 *
 * - proposed: the parts with their profile · class chip, ×, ✓ and *Accept all* at the foot;
 * - running: per part a state dot and the sentence of what happens now;
 * - done: every part merged (or dropped);
 * - a click on a part's title opens its reasoning (the plan's `reason:`, its facts, what it waits for);
 * - the chip names the profile and the class (`Build · standard`), never a persona's name.
 *
 * Pure data and pure functions: the DOM is `libs/cards/`, plugins reach it as `api.ui.createPlanCard` (its callbacks, which name DOM elements, are `PlanCardCallbacks` in `shared/plugin-api/`). The host maps
 * its own plan (the tickets engine's parts answer) onto this view; the words of what happens now are the host's.
 */

/** Where one part stands: still proposed, waiting, running, waiting for the owner, merged, or dropped. */
export type PlanPartState = 'proposed' | 'waiting' | 'running' | 'needs-you' | 'done' | 'dropped';

/** The card's three stages. */
export type PlanStage = 'proposed' | 'running' | 'done';

/** One labelled fact of a part's plan, under its reasoning (`Builds`, `Changes`, `Checks`). */
export interface PlanPartFact {
  readonly label: string;
  readonly value: string;
  /** Paths and commands: drawn in the code face. */
  readonly mono?: boolean;
}

/** One part of the plan. */
export interface PlanCardPart {
  /** Stable across updates (the part's index in the plan); the callbacks name the part by it. */
  readonly key: string;
  readonly title: string;
  readonly state: PlanPartState;
  /** The dot pulses: the part runs right now. */
  readonly live?: boolean;
  /** What happens now (`Running · 4 min`, `Waits for your answer: several windows`); absent = the card's own line. */
  readonly now?: string;
  /** The chip: the profile's name and the class (`Build`, `standard`). */
  readonly profile?: string;
  readonly cls?: string;
  /** The chip opens the host's pick (`callbacks.onChip`). */
  readonly chipPick?: boolean;
  /** The titles of what the part waits for (other parts, open questions), in the plan's order. */
  readonly after?: readonly string[];
  /** The plan's prose for the part, opened by a click on its title. */
  readonly reason?: string;
  readonly facts?: readonly PlanPartFact[];
  /** A quiet word beside the title (`Revised`, `Your way`). */
  readonly mark?: string;
  /** The messages talked about the part; a count beside the title when there are any. */
  readonly comments?: number;
  /** The host's talk about the part is open under it. */
  readonly talking?: boolean;
  /** A proposed part may be removed (× is off on the last one). */
  readonly removable?: boolean;
  /** The ticket the reasoning's *Open the ticket* opens; absent = the part is no ticket yet. */
  readonly ticket?: string;
}

/** What a plan card shows. */
export interface PlanCardView {
  /** The order's id (`T-30`), right in the head; `callbacks.onOpen(id)` opens it. */
  readonly id: string;
  /** The order's name for the card's accessible label (`nuts.md`); not drawn. */
  readonly name?: string;
  /** In the plan's order; the card draws the accepted ones above the proposed ones. */
  readonly parts: readonly PlanCardPart[];
  /** The Accept runs in the host: one resting *Accepting…* in place of the foot's buttons, every action off. */
  readonly accepting?: boolean;
  /** *Discard* stands at the foot while nothing is accepted. */
  readonly discardable?: boolean;
}

/** The card's stage: proposed while any part is, done once every part is merged or dropped, else running. */
export function planStageOf(view: PlanCardView): PlanStage {
  if (view.parts.some((part) => part.state === 'proposed')) {
    return 'proposed';
  }
  return view.parts.length > 0 && view.parts.every((part) => part.state === 'done' || part.state === 'dropped') ? 'done' : 'running';
}

/** The head's counts. `accepted` is every part past its proposal. */
export interface PlanCounts {
  readonly n: number;
  readonly proposed: number;
  readonly accepted: number;
  readonly running: number;
  readonly needs: number;
  readonly done: number;
}

export function planCountsOf(view: PlanCardView): PlanCounts {
  const count = (state: PlanPartState): number => view.parts.filter((part) => part.state === state).length;
  const proposed = count('proposed');
  return { n: view.parts.length, proposed, accepted: view.parts.length - proposed, running: count('running'), needs: count('needs-you'), done: count('done') };
}

/** The head's sentence as a catalog key and its values (`3 parts proposed`, `3 parts · 1 running · 1 needs you`). */
export interface PlanHead {
  readonly key: 'cards.plan.head.proposed' | 'cards.plan.head.partial' | 'cards.plan.head.status' | 'cards.plan.head.done';
  readonly params: Readonly<Record<string, number>>;
}

export function planHeadOf(view: PlanCardView): PlanHead {
  const c = planCountsOf(view);
  const stage = planStageOf(view);
  if (stage === 'proposed') {
    return c.accepted === 0
      ? { key: 'cards.plan.head.proposed', params: { n: c.n } }
      : { key: 'cards.plan.head.partial', params: { n: c.n, accepted: c.accepted, running: c.running, open: c.proposed } };
  }
  return stage === 'done' ? { key: 'cards.plan.head.done', params: { n: c.n } } : { key: 'cards.plan.head.status', params: { n: c.n, running: c.running, needs: c.needs } };
}

/** The parts in drawing order: the accepted ones first, then the proposed ones, each in the plan's order. */
export function orderedParts(view: PlanCardView): PlanCardPart[] {
  return [...view.parts.filter((part) => part.state !== 'proposed'), ...view.parts.filter((part) => part.state === 'proposed')];
}

/** The chip's words: `Build · standard`; '' = no chip. */
export function chipOf(part: PlanCardPart): string {
  return [part.profile ?? '', part.cls ?? ''].map((word) => word.trim()).filter((word) => word !== '').join(' · ');
}

/** A part has reasoning to open: its prose, its facts or what it waits for. */
export function hasReasoning(part: PlanCardPart): boolean {
  return (part.reason ?? '').trim() !== '' || (part.facts?.length ?? 0) > 0 || (part.after?.length ?? 0) > 0;
}

/**
 * The line of what happens now: the host's sentence, else for a waiting part what it waits for (`after`, as the
 * catalog's `Waits for …`); null = no line (a proposed part says nothing until the host does).
 */
export function nowOf(part: PlanCardPart): { readonly text: string } | { readonly waitsFor: string } | null {
  const now = part.now?.trim() ?? '';
  if (now !== '') {
    return { text: now };
  }
  return part.state === 'waiting' && (part.after?.length ?? 0) > 0 ? { waitsFor: part.after!.join(', ') } : null;
}
