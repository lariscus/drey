/**
 * A card under a conversation message that no plugin draws: one quiet line (its icon and title), else its text.
 */
import type { ConversationCard } from '../../../../shared/plugin-api/renderer';
import { el, icon, isIconName } from './dom';

export function plainCard(card: ConversationCard): HTMLElement {
  if (card.line !== true) {
    const box = el('div', 'target-card');
    box.dataset['cardId'] = card.id;
    box.appendChild(el('p', 'target-card-text', card.text));
    return box;
  }
  const row = el('div', 'target-card-decided');
  const name = card.icon !== undefined && isIconName(card.icon) ? card.icon : 'check';
  row.dataset['icon'] = name;
  row.dataset['cardId'] = card.id;
  row.append(icon(name), el('span', 'target-card-decided-text', card.title ?? card.text));
  return row;
}
