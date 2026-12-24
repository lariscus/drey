/**
 * A proposal card under a conversation message (SDK 1.41, extended in 1.55
 * and 1.56): the body, the buttons and the quiet note every card has, plus
 * the optional title with its status dot, the 2 x 2 figure grid, the list of
 * lines, the chips and the meta line a richer card brings (board 10u's
 * Mission Control cards).
 * A card with none of the 1.55 fields is drawn exactly as before. The
 * Assistant only draws it; what the card says is the target's.
 */
import type { ConversationCard, ConversationCardLine, ConversationCardRow, ConversationCardTrackedBlock, ConversationCardTrackedPart } from '../../../../shared/plugin-api/renderer';
import { el, icon, isIconName } from './dom';

/** What a card's buttons need of the target controller. */
export interface CardActions {
  busy(): boolean;
  act(cardId: string, actionId: string, text?: string): Promise<void>;
  /** A view's open, also while the target works (D-153); a card that opens uses it when given (req-850). */
  openLine?(id: string): Promise<void>;
}

/** True when the card carries a 1.55 field: it then wears the larger board look. */
export function isRichCard(card: ConversationCard): boolean {
  return card.title !== undefined || card.kicker !== undefined || card.who !== undefined || card.details !== undefined || card.rows !== undefined || card.chips !== undefined || card.meta !== undefined || card.lines !== undefined || card.tracked !== undefined || card.trackedBlocks !== undefined;
}

function dotNode(tone: 'attention' | 'negative'): HTMLElement {
  const dot = el('span', 'target-card-dot');
  dot.dataset['tone'] = tone;
  dot.setAttribute('aria-hidden', 'true');
  return dot;
}

function rowNode(row: ConversationCardRow): HTMLElement {
  const line = el('div', 'target-card-row');
  if (row.dot !== undefined) {
    line.appendChild(dotNode(row.dot));
  }
  line.appendChild(el('span', 'target-card-row-text', row.text));
  return line;
}

/** SDK 1.107 (req-653): the tracked-change preview — one row per changed line, inserted runs underlined, deleted runs struck. */
function trackedNode(rows: readonly (readonly ConversationCardTrackedPart[])[]): HTMLElement {
  const box = el('div', 'target-card-tracked');
  for (const parts of rows) {
    box.appendChild(partsInto(el('div', 'target-card-tracked-row'), parts));
  }
  return box;
}

function partsInto(line: HTMLElement, parts: readonly ConversationCardTrackedPart[]): HTMLElement {
  for (const part of parts) {
    line.appendChild(part.change === undefined ? document.createTextNode(part.text) : el(part.change, `target-card-${part.change}`, part.text));
  }
  return line;
}

/**
 * SDK 1.146 (req-850, board req-850 frames 2 and 3): the changed blocks — a quiet gap line between two, each block's
 * heading, its changed lines as runs and its context in the quiet ink. The box scrolls once it is half the panel high.
 */
function trackedBlocksNode(blocks: readonly ConversationCardTrackedBlock[]): HTMLElement {
  const box = el('div', 'target-card-tracked target-card-blocks');
  for (const block of blocks) {
    if (block.gap !== undefined && block.gap !== '') {
      box.appendChild(el('div', 'target-card-gap', block.gap));
    }
    if (block.heading !== undefined && block.heading !== '') {
      box.appendChild(el('div', 'target-card-section', block.heading));
    }
    for (const row of block.rows) {
      box.appendChild(partsInto(el('div', row.context === true ? 'target-card-tracked-row target-card-context' : 'target-card-tracked-row'), row.parts));
    }
  }
  return box;
}

/** SDK 1.146 (req-850): a button that shows another card of the thread — scrolled to and focused, nothing decided. */
function reveal(from: HTMLElement, cardId: string): void {
  const root = from.closest('.target-thread') ?? from.ownerDocument;
  const card = [...root.querySelectorAll<HTMLElement>('[data-card-id]')].find((node) => node.dataset['cardId'] === cardId);
  if (card !== undefined) {
    card.scrollIntoView({ block: 'center' });
    if (!card.hasAttribute('tabindex')) {
      card.tabIndex = -1;
    }
    card.focus({ preventScroll: true });
  }
}

/** A card's button: its label and tone; it decides through `act`, or shows another card (`reveal`). */
function actionButton(targets: CardActions, card: ConversationCard, action: NonNullable<ConversationCard['actions']>[number]): HTMLButtonElement {
  const button = el('button', 'target-card-btn' + (action.tone === 'primary' ? ' primary' : action.tone === 'link' ? ' link' : ''), action.label) as HTMLButtonElement;
  button.type = 'button';
  if (action.reveal !== undefined) {
    button.addEventListener('click', () => reveal(button, action.reveal!));
    return button;
  }
  button.disabled = targets.busy();
  button.addEventListener('click', () => void targets.act(card.id, action.id));
  return button;
}

/** SDK 1.146 (req-850): a card whose body opens — a click outside its buttons, links and fields, or Enter on it. */
function openable(box: HTMLElement, targets: CardActions, card: ConversationCard): void {
  if (card.open === undefined || card.open === '') {
    return;
  }
  box.classList.add('target-card-opens');
  box.tabIndex = 0;
  box.title = card.open;
  box.setAttribute('role', 'button');
  // Review of req-943: a line card is named by what it says, then what a click does (a comments line: the note and the count).
  box.setAttribute('aria-label', card.line === true && card.title !== undefined ? `${card.title} · ${card.open}` : card.open);
  const open = (): void => void (targets.openLine !== undefined ? targets.openLine(card.id) : targets.act(card.id, 'open'));
  box.addEventListener('click', (event) => {
    // i18n-ignore: a selector
    if (!(event.target instanceof Element) || event.target.closest('button, a, input, textarea, summary, select') === null) {
      open();
    }
  });
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target === box) {
      event.preventDefault();
      open();
    }
  });
}

/** A line decided by itself (SDK 1.94): text and its quieter line, then icon-only buttons. */
function lineNode(targets: CardActions, cardId: string, line: ConversationCardLine): HTMLElement {
  const row = el('div', 'target-card-line');
  const words = el('div', 'target-card-line-text');
  words.appendChild(el('span', 'target-card-line-main', line.text));
  if (line.sub !== undefined && line.sub !== '') {
    words.appendChild(el('span', 'target-card-line-sub', line.sub));
  }
  row.appendChild(words);
  for (const action of line.actions) {
    const button = el('button', 'icon-btn target-card-line-btn') as HTMLButtonElement;
    button.type = 'button';
    button.title = action.label;
    button.setAttribute('aria-label', action.label);
    button.disabled = targets.busy();
    button.appendChild(icon(action.icon));
    button.addEventListener('click', () => void targets.act(cardId, action.id, line.id));
    row.appendChild(button);
  }
  return row;
}

/** SDK 1.109 (req-670): the folded facts — a native disclosure, closed until the owner opens it. */
function detailsNode(details: NonNullable<ConversationCard['details']>): HTMLElement {
  const fold = el('details', 'target-card-details');
  fold.appendChild(el('summary', 'target-card-details-toggle', details.label));
  const list = el('div', 'target-card-rows');
  list.append(...details.rows.map(rowNode));
  fold.appendChild(list);
  return fold;
}

/** SDK 1.143 (req-848): a decided card as one quiet line — its icon, then its title. */
function decidedLine(targets: CardActions, card: ConversationCard): HTMLElement {
  const row = el('div', 'target-card-decided');
  const name = card.icon !== undefined && isIconName(card.icon) ? card.icon : 'check';
  row.dataset['icon'] = name;
  row.dataset['cardId'] = card.id;
  row.append(icon(name), el('span', 'target-card-decided-text', card.title ?? card.text));
  // req-850: a replaced card's line keeps its link — *Show the new card*.
  for (const action of (card.actions ?? []).filter((one) => one.tone === 'link')) {
    row.appendChild(actionButton(targets, card, action));
  }
  openable(row, targets, card);
  return row;
}

export function proposalNode(targets: CardActions, card: ConversationCard): HTMLElement {
  if (card.line === true) {
    return decidedLine(targets, card);
  }
  const rich = isRichCard(card);
  const box = el('div', 'target-card' + (card.bare === true ? ' target-card-bare' : rich ? ' target-card-rich' : ''));
  box.dataset['cardId'] = card.id;
  if (card.kicker !== undefined && card.kicker !== '') {
    box.appendChild(el('span', 'target-card-kicker', card.kicker));
  }
  if (card.title !== undefined) {
    const head = el('div', 'target-card-title');
    if (card.dot !== undefined) {
      head.appendChild(dotNode(card.dot));
    }
    if (card.icon !== undefined && isIconName(card.icon)) {
      head.appendChild(icon(card.icon));
    }
    head.appendChild(el('b', undefined, card.title));
    box.appendChild(head);
  }
  if (card.text !== '' || (!rich && card.bare !== true)) {
    box.appendChild(el('p', 'target-card-text', card.text));
  }
  // req-850 (board req-850): the why comes first under the title, the chip naming the kind of change under it.
  if (card.tag !== undefined && card.tag !== '') {
    box.appendChild(el('span', 'target-card-tag', card.tag));
  }
  if (card.who !== undefined && card.who !== '') {
    box.appendChild(el('p', 'target-card-who', card.who));
  }
  if ((card.trackedBlocks ?? []).length > 0) {
    box.appendChild(trackedBlocksNode(card.trackedBlocks ?? []));
  } else if ((card.tracked ?? []).length > 0) {
    box.appendChild(trackedNode(card.tracked ?? []));
  }
  if ((card.rows ?? []).length > 0) {
    const list = el('div', 'target-card-rows');
    list.append(...(card.rows ?? []).map(rowNode));
    box.appendChild(list);
  }
  if (card.details !== undefined && card.details.rows.length > 0) {
    box.appendChild(detailsNode(card.details));
  }
  if ((card.lines ?? []).length > 0) {
    const list = el('div', 'target-card-lines');
    list.append(...(card.lines ?? []).map((line) => lineNode(targets, card.id, line)));
    box.appendChild(list);
  }
  if ((card.chips ?? []).length > 0) {
    const chips = el('div', 'target-card-chips');
    chips.append(...(card.chips ?? []).map((text) => el('span', 'target-card-chip', text)));
    box.appendChild(chips);
  }
  if (card.note !== undefined) {
    box.appendChild(el('p', 'target-card-note', card.note));
  }
  if (card.diff !== undefined && card.diff !== '') {
    box.appendChild(el('pre', 'target-card-diff', card.diff));
  }
  if ((card.actions ?? []).length > 0) {
    const row = el('div', 'target-card-actions');
    for (const action of card.actions ?? []) {
      row.appendChild(actionButton(targets, card, action));
    }
    box.appendChild(row);
  }
  if (card.reply !== undefined) {
    box.appendChild(replyNode(targets, card.id, card.reply));
  }
  if (card.meta !== undefined) {
    box.appendChild(el('p', 'target-card-meta', card.meta));
  }
  openable(box, targets, card);
  return box;
}

/** The answer written on a card (SDK 1.65): a field and a button; Enter sends too. The text goes to the card, not the composer. */
function replyNode(targets: CardActions, cardId: string, reply: { readonly field: string; readonly send: string }): HTMLElement {
  const row = el('div', 'target-card-reply');
  const input = el('input', 'target-card-field') as HTMLInputElement;
  input.type = 'text';
  input.setAttribute('aria-label', reply.field);
  input.disabled = targets.busy();
  const button = el('button', 'target-card-btn primary', reply.send) as HTMLButtonElement;
  button.type = 'button';
  const sync = (): void => {
    button.disabled = targets.busy() || input.value.trim() === '';
  };
  const send = (): void => {
    const text = input.value.trim();
    if (text !== '' && !targets.busy()) {
      void targets.act(cardId, 'reply', text);
    }
  };
  input.addEventListener('input', sync);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      send();
    }
  });
  button.addEventListener('click', send);
  sync();
  row.append(input, button);
  return row;
}
