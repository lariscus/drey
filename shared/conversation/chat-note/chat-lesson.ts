/**
 * What earlier work learned, as a turn was given it (ADR-0166): the lines that stood in the prompt, on the owner's
 * turn, in the wording they had then. Pure: both sides of a plugin import it.
 */
import { cardLine } from './chat-question.js';

/** One line of the block a turn was sent with. */
export interface ChatLessonMeta {
  readonly text: string;
  /** Where it comes from, as the reader sees it (`All workspaces · You`). */
  readonly from: string;
}

/** The longest line a block carries. */
export const LESSON_CHARS_MAX = 200;
const FROM_CHARS_MAX = 200;

/** A line as the prompt and the note both carry it; null when nothing is left of it. */
export function lessonLine(lesson: ChatLessonMeta): ChatLessonMeta | null {
  const text = cardLine(lesson.text, LESSON_CHARS_MAX);
  return text === '' ? null : { text, from: cardLine(lesson.from, FROM_CHARS_MAX) };
}

/** The lines a turn's comment holds, an empty list too (from this turn on there were none); undefined when it holds no list, or a mangled one. */
export function parseLessons(raw: unknown): ChatLessonMeta[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const out: ChatLessonMeta[] = [];
  for (const item of raw as unknown[]) {
    const { text, from } = (item ?? {}) as { text?: unknown; from?: unknown };
    if (typeof text !== 'string' || text === '' || typeof from !== 'string') {
      return undefined;
    }
    out.push({ text, from });
  }
  return out;
}

const keyOf = ({ text, from }: ChatLessonMeta): string => JSON.stringify([text, from]);

/** What a turn records: the lines it was given where they are others than the ones recorded last, in whatever order; else nothing. */
export function lessonsToRecord(turns: readonly { readonly meta: { readonly lessons?: readonly ChatLessonMeta[] } }[], given: readonly ChatLessonMeta[]): { lessons?: ChatLessonMeta[] } {
  const last = [...turns].reverse().find((turn) => turn.meta.lessons !== undefined)?.meta.lessons ?? [];
  const known = new Set(last.map(keyOf));
  const same = last.length === given.length && given.every((one) => known.has(keyOf(one)));
  return same ? {} : { lessons: [...given] };
}
