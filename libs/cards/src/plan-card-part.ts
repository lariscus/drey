// i18n: catalog
/**
 * req-896: one part of the plan card -- the state dot, the title (a click opens its reasoning), the quiet mark, the
 * talk's count, the profile · class chip, on a proposed part talk / ✓ / ×, then the line of what happens now and,
 * when open, the reasoning. The card (`plan-card.ts`) owns the state; this file only draws.
 */
import type { I18n } from '../../../shared/i18n';
import { chipOf, hasReasoning, nowOf, type PlanCardPart, type PlanPartState } from '../../../shared/cards';
import type { PlanCardCallbacks } from '../../../shared/plugin-api/renderer';

export interface PartNodeInput {
  readonly t: I18n['t'];
  readonly icon?: (name: string) => Element;
  readonly part: PlanCardPart;
  /** The ids the part's elements take (`pc-3-p2`). */
  readonly id: string;
  readonly open: boolean;
  /** An action runs or the Accept runs: every action rests. */
  readonly busy: boolean;
  readonly callbacks: PlanCardCallbacks;
  readonly toggle: () => void;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

/** The dot's words for the screen reader, by state. */
const STATE_KEY = {
  proposed: 'cards.plan.state.proposed',
  waiting: 'cards.plan.state.waiting',
  running: 'cards.plan.state.running',
  'needs-you': 'cards.plan.state.needs_you',
  done: 'cards.plan.state.done',
  dropped: 'cards.plan.state.dropped',
} as const satisfies Record<PlanPartState, string>;

const DOT: Record<PlanCardPart['state'], string> = { proposed: 'wait', waiting: 'wait', running: 'run', 'needs-you': 'need', done: 'done', dropped: 'off' };

function actButton(input: PartNodeInput, glyph: { readonly icon: string; readonly text: string }, label: string, cls: string, run: () => void, off = false): HTMLButtonElement {
  const button = el('button', `pc-act ${cls}`);
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.disabled = off || input.busy;
  button.append(input.icon?.(glyph.icon) ?? document.createTextNode(glyph.text));
  button.addEventListener('click', run);
  return button;
}

/** The title: a button that opens the reasoning (or the ticket, when there is none); plain text with nothing to open. */
function titleNode(input: PartNodeInput): HTMLElement {
  const { part, t, callbacks } = input;
  const reasoning = hasReasoning(part);
  if (!reasoning && (part.ticket === undefined || callbacks.onOpen === undefined)) {
    const plain = el('span', 'pc-part-title', part.title);
    plain.id = `${input.id}-title`;
    return plain;
  }
  const button = el('button', 'pc-part-title', part.title);
  button.type = 'button';
  button.id = `${input.id}-title`;
  if (reasoning) {
    button.setAttribute('aria-expanded', String(input.open));
    button.setAttribute('aria-controls', `${input.id}-why`);
    button.title = t(input.open ? 'cards.plan.reason.hide' : 'cards.plan.reason.show');
    button.addEventListener('click', input.toggle);
  } else {
    const ticket = part.ticket!;
    const open = callbacks.onOpen!;
    button.title = t('cards.plan.open', { ticket });
    button.addEventListener('click', () => open(ticket));
  }
  return button;
}

function chipNode(input: PartNodeInput): HTMLElement | null {
  const { part, t, callbacks } = input;
  const text = chipOf(part);
  if (text === '') {
    return null;
  }
  const pick = callbacks.onChip;
  if (part.chipPick === true && pick !== undefined) {
    const chip = el('button', 'pc-chip is-pick', text);
    chip.type = 'button';
    chip.title = t('cards.plan.chip_pick', { title: part.title });
    chip.setAttribute('aria-label', `${text} · ${chip.title}`);
    chip.setAttribute('aria-haspopup', 'menu');
    chip.disabled = input.busy;
    chip.append(el('span', 'pc-caret', '▾'));
    chip.addEventListener('click', () => pick(part.key, chip));
    return chip;
  }
  return el('span', 'pc-chip', text);
}

function sideNode(input: PartNodeInput): HTMLElement {
  const { part, t, callbacks } = input;
  const side = el('span', 'pc-side');
  if (part.mark !== undefined && part.mark !== '') {
    side.append(el('span', 'pc-mark', part.mark));
  }
  const count = part.comments ?? 0;
  const talk = callbacks.onTalk;
  if (count > 0 && talk !== undefined) {
    const bubble = el('button', 'pc-count');
    bubble.type = 'button';
    bubble.title = t('cards.plan.comments', { n: count, title: part.title });
    bubble.setAttribute('aria-label', bubble.title);
    bubble.setAttribute('aria-expanded', String(part.talking === true));
    bubble.append(input.icon?.('message-square') ?? document.createTextNode(''), el('span', '', String(count)));
    bubble.addEventListener('click', () => talk(part.key));
    side.append(bubble);
  }
  const chip = chipNode(input);
  if (chip !== null) {
    side.append(chip);
  }
  if (part.state === 'proposed') {
    if (talk !== undefined) {
      side.append(actButton(input, { icon: 'message-square', text: '…' }, t('cards.plan.talk', { title: part.title }), 'pc-talk', () => talk(part.key)));
    }
    const accept = callbacks.onAccept;
    if (accept !== undefined) {
      side.append(actButton(input, { icon: 'check', text: '✓' }, t('cards.plan.accept_one', { title: part.title }), 'pc-accept', () => accept(part.key)));
    }
    const remove = callbacks.onRemove;
    if (remove !== undefined) {
      const removable = part.removable !== false;
      side.append(actButton(input, { icon: 'x', text: '×' }, removable ? t('cards.plan.remove', { title: part.title }) : t('cards.plan.remove_last'), 'pc-remove', () => remove(part.key), !removable));
    }
  }
  return side;
}

function reasoningNode(input: PartNodeInput): HTMLElement {
  const { part, t, callbacks } = input;
  const why = el('div', 'pc-why');
  why.id = `${input.id}-why`;
  why.setAttribute('role', 'region');
  why.setAttribute('aria-labelledby', `${input.id}-title`);
  const reason = part.reason?.trim() ?? '';
  if (reason !== '') {
    why.append(el('p', 'pc-reason', reason));
  }
  const facts = [...((part.after?.length ?? 0) > 0 ? [{ label: t('cards.plan.after'), value: part.after!.join(' · '), mono: false }] : []), ...(part.facts ?? [])];
  if (facts.length > 0) {
    const grid = el('div', 'pc-facts');
    for (const fact of facts) {
      grid.append(el('span', 'pc-fact-key', fact.label), el('span', fact.mono === true ? 'pc-fact-value is-mono' : 'pc-fact-value', fact.value));
    }
    why.append(grid);
  }
  const links: HTMLButtonElement[] = [];
  const link = (text: string, run: () => void): void => {
    const button = el('button', 'pc-link', text);
    button.type = 'button';
    button.addEventListener('click', run);
    links.push(button);
  };
  const talk = callbacks.onTalk;
  if (part.state === 'proposed' && talk !== undefined) {
    link(t('cards.plan.talk_link'), () => talk(part.key));
  }
  const open = callbacks.onOpen;
  const ticket = part.ticket;
  if (ticket !== undefined && open !== undefined) {
    link(t('cards.plan.open_ticket'), () => open(ticket));
  }
  if (links.length > 0) {
    const row = el('div', 'pc-links');
    row.append(...links);
    why.append(row);
  }
  return why;
}

/** The part's element (the host's element under it is the card's to add). */
export function partNode(input: PartNodeInput): HTMLElement {
  const { part } = input;
  const node = el('div', `pc-part is-${part.state}${input.open ? ' is-open' : ''}${part.talking === true ? ' is-talking' : ''}`);
  node.setAttribute('role', 'listitem');
  node.dataset['key'] = part.key;
  const dot = el('span', `pc-dot is-${DOT[part.state]}${part.live === true ? ' is-live' : ''}`);
  dot.setAttribute('role', 'img');
  dot.setAttribute('aria-label', input.t(STATE_KEY[part.state]));
  node.append(dot, titleNode(input), sideNode(input));
  const now = nowOf(part);
  if (now !== null) {
    node.append(el('div', 'pc-now', 'text' in now ? now.text : input.t('cards.plan.waits_for', { titles: now.waitsFor })));
  }
  if (input.open && hasReasoning(part)) {
    node.append(reasoningNode(input));
  }
  return node;
}
