/**
 * req-810: Pia's question cards. A question whose answers she can name rides the
 * meta comment of her turn (`ChatTurnMeta.questions`), and the transcript draws a card under her answer in the form of
 * every question to the owner (ADR-0148): `form` holds what stands around the question, the answers and the owner's own. What he sent from the cards rides the meta comment of his turn
 * (`answers`), and his message is composed from both (`answerMessage`), so the model reads each answer under
 * its question. Pure: both sides of the plugin import it, and the note's format is tested here.
 */

import type { DecisionDraft, DecisionOption } from '../../cards';
import { optionPicturesOf, type OptionPicture } from '../../pictures';

/** What the card says around the question; a part she left out is absent. */
export interface ChatQuestionForm {
  /** The question in few words, where the question itself is too long for a title. */
  readonly title?: string;
  readonly about?: string;
  readonly ifNothing?: string;
  /** Why somebody would pick each answer, in the order of `options`; '' where she gave none. */
  readonly reasons: readonly string[];
  /** The picture of each answer, in the order of `options`; absent: none has one. */
  readonly pictures?: readonly (OptionPicture | null)[];
  /** The card was shown with gaps, after it went back to her this many times. */
  readonly returns?: number;
}

/** One question as the meta comment of her turn holds it: the question, the answers to pick, the one she recommends. */
export interface ChatQuestionMeta {
  readonly q: string;
  readonly options: readonly string[];
  /** The answer she recommends (its index); absent when she recommends none. */
  readonly recommended?: number;
  /** Absent on a question of an older chat, which has only its answers. */
  readonly form?: ChatQuestionForm;
}

/** What he answered from one card, as the meta comment of his turn holds it. */
export interface ChatAnswerMeta {
  readonly q: string;
  readonly ticks: readonly number[];
  readonly own?: string;
}

/** Questions in one answer; a questionnaire is not wanted, only what changes the work. */
export const QUESTIONS_MAX = 5;
/** Answers to pick on a card without the form. */
const OPTIONS_MIN = 2;
const OPTIONS_MAX = 5;

/** One line, as a title or an option is shown: breaks become spaces; `-->` would end the meta comment. */
export function cardLine(raw: string, max: number): string {
  return raw.replaceAll('-->', '->').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

type QuestionDraft = Pick<DecisionDraft, 'about' | 'ifNothing' | 'question' | 'recommended'> & { readonly title: string; readonly options: readonly DecisionOption[] };

/** The question as the shared check and the shared card read it: without a title of its own it is its title. */
export function draftOfQuestion({ q, options, recommended, form }: ChatQuestionMeta): QuestionDraft {
  return {
    title: form?.title ?? q,
    ...(form?.about === undefined ? {} : { about: form.about }),
    ...(form?.ifNothing === undefined ? {} : { ifNothing: form.ifNothing }),
    question: q,
    options: options.map((label, at) => ({ label, reason: form?.reasons[at] ?? '' })),
    ...(recommended === undefined ? {} : { recommended }),
  };
}

const isText = (value: unknown): boolean => value === undefined || typeof value === 'string';

/** Undefined: there is none; null: it is mangled. */
function parseForm(raw: unknown): ChatQuestionForm | null | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!isRecord(raw)) {
    return null;
  }
  const { title, about, ifNothing, reasons, returns } = raw;
  const sound = [title, about, ifNothing].every(isText) && Array.isArray(reasons) && reasons.every((reason) => typeof reason === 'string') && (returns === undefined || Number.isInteger(returns));
  const pictures = optionPicturesOf(raw['pictures']);
  return sound ? ({ title, about, ifNothing, reasons, ...(pictures === undefined ? {} : { pictures }), returns } as ChatQuestionForm) : null;
}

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
    const form = parseForm(item['form']);
    const options = item['options'];
    if (form === null || !Array.isArray(options) || (form === undefined && (options.length < OPTIONS_MIN || options.length > OPTIONS_MAX)) || !options.every((option) => typeof option === 'string' && option !== '')) {
      return undefined;
    }
    const recommended = item['recommended'];
    if (recommended !== undefined && (typeof recommended !== 'number' || !Number.isInteger(recommended) || recommended < 0 || recommended >= options.length)) {
      return undefined;
    }
    out.push({ q: item['q'], options: [...options], ...(recommended !== undefined ? { recommended } : {}), ...(form !== undefined ? { form } : {}) });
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
