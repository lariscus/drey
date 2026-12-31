/**
 * req-810: Pia's `question`. A question whose answers she can name stands under her answer as the card of every question
 * to the owner (ADR-0148), checked by the same function. The call returns at once: nothing waits for his answer inside
 * the turn (a generation has no timeout to hang in, ADR-0014), and the answers come back with his next message. A
 * question with gaps goes back to her, at most twice; then the owner gets it as it is, with its gaps named.
 */
import type { ToolSpec } from '../../../shared/llm';
import { ASK_LIMITS, askFaultsOf, repairText, type AskFault } from '../../../shared/cards';
import type { OptionPicture } from '../../../shared/pictures';
import { cardLine, draftOfQuestion, QUESTIONS_MAX, type ChatQuestionMeta } from '../shared/chat-question.js';
import type { FindPicture } from './question-pictures';

export const QUESTION_TOOL_NAME = 'question';

/** How often a question goes back to her. A model that did not get it right twice does not the third time, and the owner waits. */
const RETURNS_MAX = 2;

export const QUESTION_SPEC: ToolSpec = {
  name: QUESTION_TOOL_NAME,
  description:
    'Ask the owner one question whose answers you can name. It stands on a card under your answer, and he picks one, comments or writes his own. ' +
    "Write it for somebody who has not read this chat, in the owner's language, a sentence for each part. " +
    `Ask every open question of this kind in this answer, one call each, at most ${QUESTIONS_MAX}, then end the turn: his answers come with his next message.`,
  parameters: {
    type: 'object',
    properties: {
      question: { type: 'string', description: 'The exact question in one line, ending with a question mark.' },
      title: { type: 'string', description: `The question in at most ${ASK_LIMITS.title} characters. Give it when the question is longer than that.` },
      about: { type: 'string', description: `What it is about and what hangs on it, ${ASK_LIMITS.aboutMin} to ${ASK_LIMITS.aboutMax} characters.` },
      if_nothing: { type: 'string', description: 'What happens if he does not answer.' },
      options: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', description: 'The answer, short.' },
            reason: { type: 'string', description: 'Why he would pick it.' },
            picture: { type: 'string', description: 'A picture of this answer, shown on the card beside those of the others: when he chooses by looks, such as between drafts or photos. The path of a picture file, or the whole [picture ...] line of a picture you were shown in this chat.' },
          },
          required: ['label', 'reason'],
        },
        description: `${ASK_LIMITS.optionsMin} to ${ASK_LIMITS.optionsMax} answers to pick from.`,
      },
      recommended: { type: 'integer', description: 'The answer you recommend, as its index from 0. When you are unsure, the one that is easiest to undo.' },
    },
    required: ['question', 'about', 'if_nothing', 'options', 'recommended'],
  },
};

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const lineOf = (value: unknown): string => (typeof value === 'string' ? cardLine(value, Infinity) : '');
/** Paragraphs stay; `-->` would end the comment that holds the question in the note. */
const textOf = (value: unknown): string => (typeof value === 'string' ? value.replaceAll('-->', '->').trim() : '');
const part = <K extends string>(key: K, text: string): Partial<Record<K, string>> => (text === '' ? {} : ({ [key]: text } as Record<K, string>));

/** What she wrote, as the chat keeps it, and what she named as each answer's picture; a string is the `Error: …` she reads (ADR-0071). */
function questionOf(argsJson: string): { readonly question: ChatQuestionMeta; readonly pictures: readonly string[] } | string {
  let args: unknown;
  try {
    args = JSON.parse(argsJson === '' ? '{}' : argsJson);
  } catch {
    return 'Error: the arguments are not JSON. No card was shown.';
  }
  const given = isFields(args) ? args : {};
  const title = lineOf(given['title']);
  const q = lineOf(given['question']) || title;
  if (q === '') {
    return 'Error: `question` is missing or empty. No card was shown.';
  }
  const options = (Array.isArray(given['options']) ? given['options'] : [])
    .map((option: unknown) => (isFields(option) ? { label: lineOf(option['label']), reason: lineOf(option['reason']), picture: lineOf(option['picture']) } : { label: lineOf(option), reason: '', picture: '' }))
    .filter(({ label }) => label !== '');
  const at = given['recommended'];
  const question: ChatQuestionMeta = {
    q,
    options: options.map(({ label }) => label),
    ...(typeof at === 'number' && Number.isInteger(at) && at >= 0 && at < options.length ? { recommended: at } : {}),
    form: { ...part('title', title === q ? '' : title), ...part('about', textOf(given['about'])), ...part('ifNothing', textOf(given['if_nothing'])), reasons: options.map(({ reason }) => reason) },
  };
  return { question, pictures: options.map(({ picture }) => picture) };
}

const faultsOf = (question: ChatQuestionMeta): AskFault[] => askFaultsOf(draftOfQuestion(question));

/** Whether `next` is `before` once more: the same question, or its answers under a question she had to put otherwise. */
function isAgain(before: ChatQuestionMeta, next: ChatQuestionMeta): boolean {
  const reworded = faultsOf(before).some(({ code }) => code.startsWith('question_') || code.startsWith('title_'));
  return before.q === next.q || (reworded && before.options.length > 0 && before.options.join('\n') === next.options.join('\n'));
}

/** The questions of one turn: those on a card, and those that went back to her. */
export class AskedQuestions {
  private readonly rows: { question: ChatQuestionMeta; returns: number; back: boolean }[] = [];

  constructor(private readonly find: FindPicture) {}

  /** One call; what comes back is the tool's answer to her. */
  async ask(argsJson: string): Promise<string> {
    const asked = questionOf(argsJson);
    const question = typeof asked === 'string' ? asked : await this.pictured(asked);
    if (typeof question === 'string') {
      return question;
    }
    const known = this.rows.find((row) => isAgain(row.question, question));
    if (known === undefined && this.rows.length >= QUESTIONS_MAX) {
      return `Error: this answer already holds ${QUESTIONS_MAX} questions; ask the rest when the owner has answered. No card was shown.`;
    }
    const row = known ?? { question, returns: 0, back: false };
    if (known === undefined) {
      this.rows.push(row);
    }
    row.question = question;
    const faults = faultsOf(question);
    row.back = faults.length > 0 && row.returns < RETURNS_MAX;
    if (row.back) {
      row.returns += 1;
      return `Error: the question has gaps, and no card was shown.\n${faults.map((fault) => `- ${repairText(fault)}`).join('\n')}\nCall \`question\` again with the whole question.`;
    }
    return 'The question is on a card under your answer, and his answer comes with his next message. Ask your other open questions the same way, one call each, then end the turn.';
  }

  /** The question with the picture of each answer; one that cannot be shown goes back, for she can leave it out. */
  private async pictured({ question, pictures: named }: { readonly question: ChatQuestionMeta; readonly pictures: readonly string[] }): Promise<ChatQuestionMeta | string> {
    if (named.every((text) => text === '')) {
      return question;
    }
    const pictures: (OptionPicture | null)[] = [];
    for (const [at, text] of named.entries()) {
      const found = text === '' ? null : await this.find(text);
      if (typeof found === 'string') {
        return `Error: the picture of "${question.options[at]!}" cannot be shown: ${found}. No card was shown. Call \`question\` again with another picture or without one.`;
      }
      pictures.push(found);
    }
    return { ...question, form: { ...question.form!, pictures } };
  }

  /** What the turn's meta holds. One she did not complete is asked too: the owner sees it with its gaps. */
  meta(): { questions?: ChatQuestionMeta[] } {
    const questions = this.rows.map(({ question, returns }) => (faultsOf(question).length === 0 ? question : { ...question, form: { ...question.form!, returns } }));
    return questions.length === 0 ? {} : { questions };
  }
}
