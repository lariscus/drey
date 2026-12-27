import { MODEL_ACTION, type ModelRunningTurn, type ModelTurn } from '../../../../shared/conversation';
import type { ConversationCard, ConversationMessageAction, ModelConversationSpec, ModelTurnCards } from '../../../../shared/plugin-api/renderer';

export type CardsHook = NonNullable<ModelConversationSpec['cards']>;
export type LiveCardsHook = NonNullable<ModelConversationSpec['liveCards']>;
export type DrawnCards = Required<ModelTurnCards>;

const NO_CARDS: DrawnCards = { before: [], steps: {}, written: [], under: [], actions: [] };

/** A card the base can place: with an id of its turn, so no turn's card takes the place of another's. */
function isCardOf(id: string, value: unknown): value is ConversationCard {
  const card = value as Partial<ConversationCard> | null | undefined;
  return typeof card?.id === 'string' && card.id.startsWith(`${id}.`);
}

/** A button with a name and words; the base's own ids stay the base's. */
function isAction(value: unknown): value is ConversationMessageAction {
  const action = value as Partial<ConversationMessageAction> | null | undefined;
  return typeof action?.id === 'string' && typeof action.label === 'string' && !Object.values<string>(MODEL_ACTION).includes(action.id);
}

/** The responder's cards of a turn. Its fault costs the turn its cards, never its answer. */
export function cardsOf(hook: CardsHook | undefined, turn: ModelTurn): DrawnCards {
  if (hook === undefined) {
    return NO_CARDS;
  }
  try {
    const made: unknown = hook(turn);
    if (made instanceof Promise) {
      made.catch(() => undefined); // not waited for: the warning says it
      throw new Error('it returned a promise; the cards are drawn at once'); // i18n-ignore: a fault of the plugin, for the log
    }
    const { before, steps, written, under, actions } = (made ?? {}) as ModelTurnCards;
    const listed = (cards: unknown): readonly ConversationCard[] => (Array.isArray(cards) ? cards.filter((card) => isCardOf(turn.id, card)) : []);
    const placed = Object.entries(steps ?? {}).filter(([, card]) => isCardOf(turn.id, card));
    return { before: listed(before), steps: Object.fromEntries(placed), written: listed(written), under: listed(under), actions: Array.isArray(actions) ? actions.filter(isAction) : [] };
  } catch (error) {
    console.warn(`the cards of "${turn.id}" failed; it is drawn without them:`, error);
    return NO_CARDS;
  }
}

/** The responder's cards of the running turn; without them where it fails. */
export function liveCardsOf(hook: LiveCardsHook | undefined, turn: ModelRunningTurn): readonly ConversationCard[] {
  try {
    const made: unknown = hook?.(turn);
    return Array.isArray(made) ? made.filter((card) => isCardOf(turn.id, card)) : [];
  } catch (error) {
    console.warn(`the live cards of "${turn.id}" failed; it is drawn without them:`, error);
    return [];
  }
}
