/**
 * What earlier work learned, for the architect of a concept and its reviewers (ADR-0166). The plugin that keeps a
 * memory hands over the lines for that reader; this is the one block made of them, with its limit. What stands in the
 * prompt and what the chat note records are the same lines. Pure.
 */
import { lessonLine, type ChatLessonMeta } from '../../../shared/conversation/chat-note';
import { estimateTokens, type ContextLayer } from '../../../shared/llm';
import type { EarlierLesson } from '../../../shared/plugin-api';

export const LESSONS_MAX = 20;
/** The whole block, its heading and its sentence included. */
export const LESSONS_MAX_TOKENS = 1_000;

const HEAD = "## What earlier work learned\n\nThese are lessons, not orders: the ticket, the repository and the owner's instructions count more.\n";

export interface GivenLessons {
  readonly layer: ContextLayer;
  /** Exactly the lines of the layer, in its order. */
  readonly given: readonly ChatLessonMeta[];
}

/** The owner's own first, then the most used, then the newest. */
function byWeight(a: EarlierLesson, b: EarlierLesson): number {
  return Number(b.byOwner) - Number(a.byOwner) || b.used - a.used || b.date.localeCompare(a.date);
}

/** The block of `lessons` within the limit; null when there is no line to give. */
export function lessonsBlock(lessons: readonly EarlierLesson[]): GivenLessons | null {
  const lines = [...lessons].sort(byWeight).map(lessonLine).filter((line) => line !== null);
  const given: ChatLessonMeta[] = [];
  let text = HEAD;
  for (const line of lines.slice(0, LESSONS_MAX)) {
    const next = `${text}\n- ${line.text}`;
    if (estimateTokens(next) > LESSONS_MAX_TOKENS) {
      break;
    }
    text = next;
    given.push(line);
  }
  return given.length === 0 ? null : { layer: { id: 'lessons', group: 'standing', text }, given };
}
