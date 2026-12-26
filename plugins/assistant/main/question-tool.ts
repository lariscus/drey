/**
 * req-810: Pia's `question`. A question whose answers she can name stands under
 * her answer as a card the owner answers there. The call returns at once — nothing waits for his answer inside
 * the turn (a generation has no timeout to hang in, ADR-0014) — and the answers come back with his next
 * message. What code can decide is decided here, not in the prompt: one question a call, two to five answers
 * to pick, at most five questions in one answer. The text is made one line and capped: it rides the turn's
 * meta comment.
 */
import type { ToolSpec } from '../../../shared/llm';
import { cardLine, OPTIONS_MAX, OPTIONS_MIN, OPTION_CHARS_MAX, QUESTIONS_MAX, QUESTION_CHARS_MAX, type ChatQuestionMeta } from '../shared/chat-question.js';

export const QUESTION_TOOL_NAME = 'question';

export const QUESTION_SPEC: ToolSpec = {
  name: QUESTION_TOOL_NAME,
  description:
    "Ask the owner one question whose answers you can name. It shows on a card under your answer: the answers to tick and room for the owner's own. " +
    'The answers come with the next message, so ask every open question of this kind in this answer, one call each, and then end the turn: nothing waits for an answer inside it. ' +
    `At most ${QUESTIONS_MAX} cards in one answer. A question without answers to pick stays in your text.`,
  parameters: {
    type: 'object',
    properties: {
      question: { type: 'string', description: "The question, one line, in the owner's language." },
      options: {
        type: 'array',
        items: { type: 'string' },
        description: `${OPTIONS_MIN} to ${OPTIONS_MAX} short answers to pick, in the owner's language; several may be ticked.`,
      },
      recommended: { type: 'integer', description: 'The answer you recommend, as its index from 0. Leave it out when you recommend none.' },
    },
    required: ['question', 'options'],
  },
};

/** The request of one call; a string is the `Error: …` the model reads (ADR-0071) and no card is shown. */
export function questionAskOf(argsJson: string): ChatQuestionMeta | string {
  let args: { question?: unknown; options?: unknown; recommended?: unknown };
  try {
    args = (JSON.parse(argsJson === '' ? '{}' : argsJson) ?? {}) as typeof args;
  } catch {
    return 'Error: the arguments are not JSON. No card was shown.';
  }
  const q = typeof args.question === 'string' ? cardLine(args.question, QUESTION_CHARS_MAX) : '';
  if (q === '') {
    return 'Error: `question` is missing or empty. No card was shown.';
  }
  const given = Array.isArray(args.options) ? args.options : [];
  if (given.length < OPTIONS_MIN || given.length > OPTIONS_MAX) {
    return `Error: a card takes ${OPTIONS_MIN} to ${OPTIONS_MAX} answers to pick, and this call names ${given.length}. No card was shown.`;
  }
  const options: string[] = [];
  for (const item of given) {
    // A string that is not a line of text, or an empty one, would be a box with nothing to read.
    const option = typeof item === 'string' ? cardLine(item, OPTION_CHARS_MAX) : '';
    if (option === '') {
      return 'Error: every answer to pick is a short line of text; an empty one is not. No card was shown.';
    }
    if (options.some((seen) => seen.toLowerCase() === option.toLowerCase())) {
      return 'Error: two answers to pick are the same. No card was shown.';
    }
    options.push(option);
  }
  // A recommendation outside the list is a slip: the card shows none, and nothing else changes.
  const index = args.recommended;
  const recommended = typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < options.length ? index : undefined;
  return { q, options, ...(recommended !== undefined ? { recommended } : {}) };
}

/** The tool's answer to the model. */
export function questionResultText(count: number): string {
  const last = count >= QUESTIONS_MAX ? `That is the last card of this answer (${QUESTIONS_MAX}). ` : '';
  return `The question is on a card under your answer; the owner answers there and the answers come with the next message. ${last}Ask your other open questions the same way, one call each, then end the turn.`;
}
