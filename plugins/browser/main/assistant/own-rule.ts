/**
 * What the Assistant does in a tab the owner released without asking him again (ADR-0193). This is the only place that
 * says so: everything it does not name shows its card. On a foreign site nobody can tell a harmless press from one that
 * sends, so only links are opened there. An app of his own on this computer is his to break.
 */
import { sendOf, type UsePlan } from './form-rule.js';
import { addressActs, labelActs } from './link-words.js';

export interface Released {
  readonly site: string;
  readonly app: boolean;
  /** The conversation read a tab of another site, and could carry something of it here. */
  readonly mixed: boolean;
}

export interface PageAsked {
  readonly address: string;
  /** What the links of the page that lead there say, the one that was named first; none: the model made it up. */
  readonly labels: readonly string[];
}

/** An address the model made up can say something, so it is one of the typed things. */
export function opensUnasked({ address, labels: [named = '', ...others] }: PageAsked, { app, mixed }: Released): boolean {
  if (app) {
    return !mixed;
  }
  // A link without words says nothing of what it does.
  return !mixed && named !== '' && ![named, ...others].some(labelActs) && !addressActs(address);
}

export function goesUnasked(plan: UsePlan, { site, app, mixed }: Released): boolean {
  const hasFile = plan.besides.some(({ items }) => items.some(({ kind }) => kind === 'file'));
  // After another tab was read a press is asked about like a text: a page can draw a keyboard.
  return app && !hasFile && sendOf(plan, site).to === undefined && !mixed;
}
