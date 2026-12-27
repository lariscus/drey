/**
 * What the Assistant does in a tab the owner released without asking him again (ADR-0193). This is the only place that
 * says so: everything it does not name shows its card. On a foreign site nobody can tell a harmless press from one that
 * sends, so only links are opened there. An app of his own on this computer is his to break.
 */
import { sendOf, type UsePlan } from './form-rule.js';
import { namesAction } from './search-words.js';

export interface Released {
  readonly site: string;
  readonly app: boolean;
  /** The conversation read a tab of another site, and could carry something of it here. */
  readonly mixed: boolean;
}

export interface PageAsked {
  readonly address: string;
  /** The words of the link, where the page has one that leads there. */
  readonly label: string | null;
}

const readable = (address: string): string => {
  const { pathname, search, hash } = new URL(address);
  try {
    return decodeURIComponent(`${pathname}${search}${hash}`);
  } catch {
    return `${pathname}${search}${hash}`;
  }
};

/** An address the model made up can say something, so it is one of the typed things. */
export function opensUnasked({ address, label }: PageAsked, { app, mixed }: Released): boolean {
  if (app) {
    return !mixed;
  }
  return !mixed && label !== null && ![label, readable(address)].some(namesAction);
}

export function goesUnasked(plan: UsePlan, { site, app, mixed }: Released): boolean {
  const hasFile = plan.besides.some(({ items }) => items.some(({ kind }) => kind === 'file'));
  return app && !hasFile && sendOf(plan, site).to === undefined && !(mixed && plan.fill.length > 0);
}
