/**
 * req-899 (SDK 1.157): a target's card that asks the owner — the worker's question in
 * a ticket's chat — drawn as the one question card (`api.ui.createQuestionCard`) with its own Send. His answer goes to
 * the target as `act(card.id, 'answer', json)`; the card turns into its answered form once the target's thread says it
 * took the answer, and stays open with what he chose when it did not.
 */
import type { ConversationCard, ConversationThread, DreyPluginApi, QuestionCardHandle, QuestionCardView, TranscriptEntry } from '../../../../shared/plugin-api/renderer';
import type { CardActions } from './target-card';

type QuestionApi = { readonly ui: Pick<DreyPluginApi['ui'], 'createQuestionCard'> };

/** What a question card needs of the target controller: its buttons, and the thread to read the answer back. */
export interface QuestionTargets extends CardActions {
  thread(): ConversationThread | null;
}

export interface TargetQuestions {
  /** The transcript entry of a card that carries `question`. */
  entry(key: string, card: ConversationCard & { readonly question: QuestionCardView }): TranscriptEntry;
}

/** The card with this id in the thread shows an answer. */
function answeredIn(thread: ConversationThread | null, cardId: string): boolean {
  return (thread?.messages ?? []).some((message) => (message.cards ?? []).some((card) => card.id === cardId && card.question?.answered !== undefined));
}

export function createTargetQuestions(api: QuestionApi, targets: QuestionTargets): TargetQuestions {
  /** The drawn cards by entry key: an open card is kept, so a redraw keeps what he chose and where the focus is. */
  const drawn = new Map<string, { version: string; open: boolean; handle: QuestionCardHandle }>();

  const create = (card: ConversationCard & { readonly question: QuestionCardView }): QuestionCardHandle =>
    api.ui.createQuestionCard(card.question, {
      onSend: async (answer) => {
        if (targets.busy()) {
          return false;
        }
        await targets.act(card.id, 'answer', JSON.stringify(answer));
        return answeredIn(targets.thread(), card.id);
      },
    });

  return {
    entry: (key, card) => {
      const version = JSON.stringify([card.id, card.question]);
      return {
        kind: 'custom',
        key,
        version,
        render: () => {
          const known = drawn.get(key);
          const open = card.question.answered === undefined;
          if (known !== undefined && known.version === version) {
            return known.handle.element;
          }
          if (known !== undefined && known.open && open) {
            // The same open question, worded anew: the card keeps what he chose.
            known.handle.update(card.question);
            drawn.set(key, { version, open, handle: known.handle });
            return known.handle.element;
          }
          known?.handle.dispose();
          const handle = create(card);
          drawn.set(key, { version, open, handle });
          return handle.element;
        },
      };
    },
  };
}
