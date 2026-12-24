/**
 * The standing memory card's rules (owner 2026-11-25), pure over the state: at most one
 * open card; a new line joins it; a confirmed or rejected line leaves it; the last line leaving closes it;
 * midnight moves it, lines unchanged.
 */
import type { CardLine, MemoryCard, ProposedLine } from '../core/memory-store';
import type { CompanionState } from './companion-state';

/** A lesson is one line of at most this many characters (the persona memory's bound). */
export const LESSON_MAX = 300;

/** The lesson flattened to one line; null when empty or too long. */
export function lessonOf(text: string): string | null {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length === 0 || flat.length > LESSON_MAX ? null : flat;
}

export function withProposal(state: CompanionState, line: ProposedLine, day: string, at: string): CompanionState {
  const lesson = lessonOf(line.text);
  if (lesson === null) throw new Error(`A memory line is one line of 1 to ${LESSON_MAX} characters.`);
  const added: CardLine = { ...line, text: lesson, id: `l-${state.nextLine}`, at };
  const card: MemoryCard = state.card === null ? { day, lines: [added] } : { day: state.card.day, lines: [...state.card.lines, added] };
  return { ...state, card, nextLine: state.nextLine + 1 };
}

/** The card's lines split by `ids`, and the state with the picked lines taken off. */
export function withoutLines(state: CompanionState, ids: readonly string[]): { readonly state: CompanionState; readonly taken: readonly CardLine[] } {
  if (state.card === null) return { state, taken: [] };
  const wanted = new Set(ids);
  const taken = state.card.lines.filter((line) => wanted.has(line.id));
  const left = state.card.lines.filter((line) => !wanted.has(line.id));
  return { state: { ...state, card: left.length === 0 ? null : { day: state.card.day, lines: left } }, taken };
}

export function carriedTo(state: CompanionState, day: string): CompanionState {
  return state.card === null || state.card.day === day ? state : { ...state, card: { ...state.card, day } };
}
