/** Whether the chat on screen rests, works or waits for the user (SDK 1.254, `ScreenTalk.state`). */
import type { ConversationCard, ConversationThread, ScreenState } from '../../../../shared/plugin-api/renderer';
import type { TargetController } from './targets';

/**
 * The card waits for his answer. What a renderer draws is not to be seen here: it asks unless the card says that it does
 * not. A decided one has no buttons, or is one line; a link and *Show the new card* decide nothing.
 */
const asks = (card: ConversationCard): boolean => card.asks ?? (card.render !== undefined || waits(card));

const waits = (card: ConversationCard): boolean =>
  (card.question !== undefined && card.question.answered === undefined) ||
  card.reply !== undefined ||
  (card.choices ?? []).length > 0 ||
  (card.lines ?? []).some(({ actions }) => actions.length > 0) ||
  (card.line !== true && (card.actions ?? []).some((action) => action.reveal === undefined && action.tone !== 'link'));

/** A card he went past with another message is left behind: only those after his last words count. */
function cardOpen(thread: ConversationThread | null): boolean {
  const messages = [...(thread?.messages ?? [])].reverse();
  const his = messages.findIndex(({ role }) => role === 'user');
  return (his < 0 ? messages : messages.slice(0, his)).some(({ cards }) => (cards ?? []).some(asks));
}

/** Every dialog that holds the keyboard counts as an approval: which of them approves something is not told apart. */
export const screenState = (targets: Pick<TargetController, 'thread' | 'busy'>, open: { readonly dialog: boolean; readonly menu: boolean }): ScreenState =>
  open.dialog ? 'approval' : cardOpen(targets.thread()) ? 'question' : open.menu ? 'choosing' : targets.busy() ? 'working' : 'idle';
