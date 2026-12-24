/**
 * req-810: Pia's question cards. A question whose answers she can name rides the
 * meta comment of her turn (`ChatTurnMeta.questions`), and the transcript draws a card under her answer: the
 * answers to tick and room for the owner's own. What he sent from the cards rides the meta comment of his turn
 * (`answers`), and his message is composed from both (`answerMessage`), so the model reads each answer under
 * its question. Pure: both sides of the plugin import it, and the note's format is tested here.
 */

/** One question as the meta comment of her turn holds it: the question, the answers to pick, the one she recommends. */
export interface ChatQuestionMeta {
  readonly q: string;
  readonly options: readonly string[];
  /** The answer she recommends (its index); absent when she recommends none. */
  readonly recommended?: number;
}

/** What he answered from one card, as the meta comment of his turn holds it. */
export interface ChatAnswerMeta {
  readonly q: string;
  readonly ticks: readonly number[];
  readonly own?: string;
}

/** Questions in one answer; a questionnaire is not wanted, only what changes the work. */
export const QUESTIONS_MAX = 5;
/** Answers to pick on one card. */
export const OPTIONS_MIN = 2;
export const OPTIONS_MAX = 5;
export const QUESTION_CHARS_MAX = 300;
export const OPTION_CHARS_MAX = 120;

/** One line, as a title or an option is shown: breaks become spaces; `-->` would end the meta comment. */
export function cardLine(raw: string, max: number): string {
  return raw.replaceAll('-->', '->').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The questions a meta comment holds; undefined when it holds none, or a mangled list. */
export function parseQuestions(raw: unknown): ChatQuestionMeta[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) {
    return undefined;
  }
  const out: ChatQuestionMeta[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item['q'] !== 'string' || item['q'] === '') {
      return undefined;
    }
    const options = item['options'];
    if (!Array.isArray(options) || options.length < OPTIONS_MIN || options.length > OPTIONS_MAX || !options.every((option) => typeof option === 'string' && option !== '')) {
      return undefined;
    }
    const recommended = item['recommended'];
    if (recommended !== undefined && (typeof recommended !== 'number' || !Number.isInteger(recommended) || recommended < 0 || recommended >= options.length)) {
      return undefined;
    }
    out.push({ q: item['q'], options: [...options], ...(recommended !== undefined ? { recommended } : {}) });
  }
  return out;
}

/** The answers a turn's meta comment holds; undefined when it holds none, or a mangled list. */
export function parseAnswers(raw: unknown): ChatAnswerMeta[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) {
    return undefined;
  }
  const out: ChatAnswerMeta[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item['q'] !== 'string' || item['q'] === '') {
      return undefined;
    }
    const ticks = item['ticks'];
    if (!Array.isArray(ticks) || !ticks.every((tick) => typeof tick === 'number' && Number.isInteger(tick) && tick >= 0)) {
      return undefined;
    }
    const own = item['own'];
    if (own !== undefined && typeof own !== 'string') {
      return undefined;
    }
    out.push({ q: item['q'], ticks: [...new Set(ticks as number[])].sort((a, b) => a - b), ...(typeof own === 'string' && own.trim() !== '' ? { own } : {}) });
  }
  return out;
}

/** What he answered from the cards: the options he ticked and what he typed; both may be empty (nothing to send). */
export interface QuestionAnswer {
  readonly ticks: readonly number[];
  readonly own?: string;
}

/** The answer of one card as his message shows it: the question as a quote, the ticked answers and his own text under it. */
export function answerText(question: ChatQuestionMeta, answer: QuestionAnswer): string {
  const own = answer.own ?? '';
  const lines = [
    ...answer.ticks.map((tick) => question.options[tick]).filter((option): option is string => option !== undefined),
    ...(own.trim() === '' ? [] : [own.trim()]),
  ];
  return `> ${question.q}\n${lines.join('\n')}`;
}

/** His message: every card he answered, separated by a blank line; '' when he answered none. */
export function answerMessage(questions: readonly ChatQuestionMeta[], answers: readonly ChatAnswerMeta[]): string {
  return answers
    .map((answer) => answerText(questions.find((question) => question.q === answer.q) ?? { q: answer.q, options: [] }, answer))
    .join('\n\n');
}

/**
 * What the model is told with his next message (req-810): which of the questions it asked last time he answered
 * from the cards and which he did not, so it asks the open ones again and the answered ones never.
 */
export function questionsBlock(questions: readonly ChatQuestionMeta[], answers: readonly ChatAnswerMeta[]): string {
  const answered = questions.filter((question) => answers.some((answer) => answer.q === question.q));
  const open = questions.filter((question) => !answers.some((answer) => answer.q === question.q));
  const list = (items: readonly ChatQuestionMeta[]): string => (items.length === 0 ? 'none' : items.map((question) => question.q).join(' / '));
  return `QUESTIONS YOU ASKED LAST TIME (cards under your last answer; the message above holds the answers).\nAnswered: ${list(answered)}\nNot answered: ${list(open)}`;
}
