/**
 * What earlier work learned, for the architect of a concept and its reviewers (ADR-0166). The plugin that keeps a
 * memory hands over the lines for that reader; this is the one block made of them, within its limit
 * (`lessonsWithin`). What stands in the prompt and what the chat note records are the same lines. Pure.
 */
import { lessonsWithin } from '../../../packages/workspace/src/memory/memory-lessons';
import { lessonLine, type ChatLessonMeta } from '../../../shared/conversation/chat-note';
import type { ContextLayer } from '../../../shared/llm';
import type { EarlierLesson } from '../../../shared/plugin-api';

export interface GivenLessons {
  readonly layer: ContextLayer;
  /** Exactly the lines of the layer, in its order. */
  readonly given: readonly ChatLessonMeta[];
  /** The folders with text from others these lines lie in (ADR-0152). */
  readonly foreign: readonly string[];
}

/** The block of `lessons` within the limit; null when there is no line to give. */
export function lessonsBlock(lessons: readonly EarlierLesson[]): GivenLessons | null {
  const lines = lessons.flatMap((lesson) => {
    const line = lessonLine(lesson);
    return line === null ? [] : [{ ...lesson, ...line }];
  });
  const { text, given } = lessonsWithin(lines);
  if (given.length === 0) {
    return null;
  }
  const foreign = [...new Set(given.flatMap((line) => line.foreign ?? []))];
  return { layer: { id: 'lessons', group: 'standing', text }, given: given.map((line) => ({ text: line.text, from: line.from })), foreign };
}
