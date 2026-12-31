// i18n: catalog
/**
 * req-810: Pia's questions, under the answer that asked. Each open one is the card of every question to the owner
 * (`api.ui.createDecisionCard`, ADR-0148): her recommendation is the first row, nothing is picked in advance, and a
 * comment goes along with a pick or stands for itself. The one Send under the last card of an answer sends all he filled as his
 * next message, the composer's way: nothing goes out without his click. The cards close with his next message:
 * an answered card shows its answer (`createQuestionCard`), one he left shows the question alone. What he chose lives here for the session.
 */
import type { DecisionCardHandle, DecisionCardView, DreyPluginApi, QuestionAnswer, QuestionCardView } from '../../../shared/plugin-api/renderer';
import { answerMessage, draftOfQuestion, type ChatAnswerMeta, type ChatQuestionMeta } from '../shared/chat-question.js';
import { askFaultsOf } from '../../../shared/cards';
import { optionPictureUrl } from '../../../shared/pictures';
import { el } from './dom.js';

type CardApi = Pick<DreyPluginApi, 'i18n'> & { readonly ui: Pick<DreyPluginApi['ui'], 'createDecisionCard' | 'createQuestionCard'> };

export interface QuestionCardDeps {
  /**
   * Sends his message the way the composer does, the answers riding his turn; `false` when it did not go out. `id` is
   * the turn's cards (review of req-942: a renderer sends through the thread that drew them).
   */
  readonly send: (text: string, answers: readonly ChatAnswerMeta[], id: string) => Promise<boolean>;
  /** A turn of this chat is running: the Send rests. */
  readonly busy: (id: string) => boolean;
  readonly rerender: (id: string) => void;
}

/** Review of req-942: where one drawn Send goes — the thread that drew it, captured with its node. */
export interface QuestionSink {
  send(text: string, answers: readonly ChatAnswerMeta[]): Promise<boolean>;
  busy(): boolean;
}

export interface QuestionCards {
  /** req-942: one question's card, as its entry draws it — for the card renderer (`assistant.question`). */
  card(id: string, questions: readonly ChatQuestionMeta[], qi: number, state: CardState, answer: ChatAnswerMeta | undefined): HTMLElement;
  /** req-942: the one Send under a turn's open questions, and what its node depends on (`assistant.question-send`). */
  sendBar(id: string, questions: readonly ChatQuestionMeta[], through?: QuestionSink): HTMLElement;
  sendVersion(id: string, questions: readonly ChatQuestionMeta[]): string;
  /** Review of req-942: the card left the thread — an open one lets go of its handle and what he chose. */
  release(id: string, qi: number): void;
}

export type CardState = 'open' | 'answered' | 'closed';

/** Her question as the shared card draws it. */
export function questionView(question: ChatQuestionMeta, key: string): DecisionCardView {
  const draft = draftOfQuestion(question);
  const returns = question.form?.returns;
  const pictures = question.form?.pictures ?? [];
  const options = draft.options.map((option, at) => (pictures[at] ? { ...option, picture: optionPictureUrl(pictures[at]) } : option));
  return { ...draft, options, key, ...(returns === undefined ? {} : { incomplete: { faults: askFaultsOf(draft), returns } }) };
}

function answeredView(question: ChatQuestionMeta, { ticks, own }: ChatAnswerMeta): QuestionCardView {
  return { title: question.q, options: question.options.map((label) => ({ label })), mode: 'several', answered: { picks: [...ticks], ...(own !== undefined && own.trim() !== '' ? { own } : {}) } };
}

export function createQuestionCards(api: CardApi, deps: QuestionCardDeps): QuestionCards {
  /** The open cards, by `id|qi`: kept while open, so a redraw keeps what he chose and where the focus is. */
  const open = new Map<string, DecisionCardHandle>();
  /** What he chose on each open card, as the card reports it. */
  const chosen = new Map<string, QuestionAnswer>();
  /** The answers of a turn are on their way out. */
  const sending = new Set<string>();

  const keyOf = (id: string, qi: number): string => `${id}|${qi}`;

  /** What he answered so far, a card each; the order of the cards. */
  const answersOf = (id: string, questions: readonly ChatQuestionMeta[]): ChatAnswerMeta[] =>
    questions.flatMap((question, qi) => {
      const answer = chosen.get(keyOf(id, qi));
      return answer === undefined ? [] : [{ q: question.q, ticks: [...answer.picks], ...(answer.own !== undefined ? { own: answer.own } : {}) }];
    });

  const forget = (id: string, count: number): void => {
    for (let qi = 0; qi < count; qi += 1) {
      open.get(keyOf(id, qi))?.dispose();
      open.delete(keyOf(id, qi));
      chosen.delete(keyOf(id, qi));
    }
  };

  const send = async (id: string, questions: readonly ChatQuestionMeta[], through?: QuestionSink): Promise<void> => {
    if (sending.has(id) || (through?.busy() ?? deps.busy(id))) {
      return;
    }
    const answers = answersOf(id, questions);
    const text = answerMessage(questions, answers);
    if (text === '') {
      return;
    }
    sending.add(id);
    deps.rerender(id);
    try {
      if (await (through !== undefined ? through.send(text, answers) : deps.send(text, answers, id))) {
        forget(id, questions.length);
      }
    } finally {
      sending.delete(id);
      deps.rerender(id);
    }
  };

  const openCard = (id: string, questions: readonly ChatQuestionMeta[], qi: number): HTMLElement => {
    const key = keyOf(id, qi);
    const known = open.get(key);
    if (known !== undefined) {
      return known.element;
    }
    const handle = api.ui.createDecisionCard(questionView(questions[qi]!, key), {
      onChange: (answer) => {
        if (answer === null) {
          chosen.delete(key);
        } else {
          chosen.set(key, answer);
        }
        deps.rerender(id);
      },
      onSend: () => void send(id, questions),
    });
    handle.element.addEventListener('keydown', (event) => {
      const plain = !event.ctrlKey && !event.altKey && !event.metaKey && !(event.target instanceof HTMLTextAreaElement);
      if (plain && /^[1-9]$/.test(event.key) && handle.pick(Number(event.key))) {
        event.preventDefault();
      }
    });
    open.set(key, handle);
    return handle.element;
  };

  const card = (id: string, questions: readonly ChatQuestionMeta[], qi: number, state: CardState, answer: ChatAnswerMeta | undefined): HTMLElement => {
    const question = questions[qi]!;
    if (state === 'open') {
      return openCard(id, questions, qi);
    }
    // His next message closed the card: what was still open on it lets go.
    open.get(keyOf(id, qi))?.dispose();
    open.delete(keyOf(id, qi));
    chosen.delete(keyOf(id, qi));
    if (state === 'answered' && answer !== undefined) {
      return api.ui.createQuestionCard(answeredView(question, answer)).element;
    }
    // Closed and not answered: the question alone, quiet.
    return el('div', 'question-left', question.q);
  };

  const sendBar = (id: string, questions: readonly ChatQuestionMeta[], done: number, through?: QuestionSink): HTMLElement => {
    const node = el('div', 'question-send-bar');
    if (questions.length > 1) {
      node.appendChild(el('span', 'question-send-count', done === 0 ? api.i18n.t('assistant.question.count_none') : api.i18n.t('assistant.question.count', { done, total: questions.length })));
    }
    const label = done === 0 ? api.i18n.t('assistant.question.send_none') : api.i18n.t('assistant.question.send', { n: done });
    const button = el('button', done === 0 ? 'target-card-btn question-send' : 'target-card-btn primary question-send', label) as HTMLButtonElement;
    button.type = 'button';
    button.disabled = done === 0 || sending.has(id) || (through?.busy() ?? deps.busy(id));
    button.addEventListener('click', () => void send(id, questions, through));
    node.appendChild(button);
    return node;
  };

  return {
    release: (id, qi) => {
      open.get(keyOf(id, qi))?.dispose();
      open.delete(keyOf(id, qi));
      chosen.delete(keyOf(id, qi));
    },
    card,
    sendBar: (id, questions, through) => sendBar(id, questions, answersOf(id, questions).length, through),
    sendVersion: (id, questions) => JSON.stringify([answersOf(id, questions).length, sending.has(id), deps.busy(id)]),
  };
}
