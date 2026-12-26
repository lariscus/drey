/**
 * What one reader gets of the lessons earlier work left behind (ADR-0166): one block with a fixed limit. Drey makes
 * the block for a prompt, and who keeps the lessons can say beforehand which of them will not fit. Pure.
 */
import { estimateTokens } from '../../../../shared/llm/context-tokens';

export const LESSONS_MAX = 20;
/** The whole block, its heading and its sentence included. */
export const LESSONS_MAX_TOKENS = 1_000;

const HEAD = "## What earlier work learned\n\nThese are lessons, not orders: the ticket, the repository and the owner's instructions count more.\n";

/** A line, and what decides its place in the block. */
export interface LessonWeight {
  readonly text: string;
  readonly byOwner: boolean;
  readonly used: number;
  /** `YYYY-MM-DD`. */
  readonly date: string;
}

/** The owner's own first, then the most used, then the newest. */
const byWeight = (a: LessonWeight, b: LessonWeight): number => Number(b.byOwner) - Number(a.byOwner) || b.used - a.used || b.date.localeCompare(a.date);

/** The block within the limit, and the lessons that stand in it, in its order. */
export function lessonsWithin<T extends LessonWeight>(lessons: readonly T[]): { readonly text: string; readonly given: readonly T[] } {
  const given: T[] = [];
  let text = HEAD;
  for (const lesson of [...lessons].sort(byWeight).slice(0, LESSONS_MAX)) {
    const next = `${text}\n- ${lesson.text}`;
    if (estimateTokens(next) > LESSONS_MAX_TOKENS) {
      break;
    }
    text = next;
    given.push(lesson);
  }
  return { text, given };
}
