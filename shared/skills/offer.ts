/**
 * Which skills go along with a message, as one line each (the owner's budget): at most {@link LINE_MAX} characters a
 * line and {@link LINES_MAX} in all. What does not go along is told in the list of the skills. Pure.
 */
import { TOOL_RESULT_MAX_CHARS } from '../llm/tool-loop';
import { cutLine, givenText, onOneLine } from './skill-text';

export const LINE_MAX = 200;
export const LINES_MAX = 2400;

/** The longest text a model can read of a skill: what one tool result holds. */
export const TEXT_MAX = TOOL_RESULT_MAX_CHARS;

export const isTooLong = (body: string): boolean => givenText(body).length > TEXT_MAX;

/** Why a skill in use does not go along: another one of its name does, or the lines are full. */
export type LeftOut = 'same-name' | 'no-room';

export interface Offerable {
  readonly name: string;
  readonly line: string;
}

/** The name as the list has it. A colon ends the name there, so it has none itself, and a very long one leaves room for the line. */
const listed = (name: string): string => cutLine(onOneLine(name.replace(/:/g, ' ')) || onOneLine(name), 80);

/** The skill as the model reads it in the list. */
export const offerLine = ({ name, line }: Offerable): string => cutLine(`- ${listed(name)}${line === '' ? '' : `: ${onOneLine(line)}`}`, LINE_MAX);

/** What the model calls a skill by; two of one key cannot both be offered. */
export const nameKey = (name: string): string => listed(name).toLowerCase();

/** `skills` in their order, those of the open workspace first; each with the reason why it stays behind, or none. */
export function offerOf<T extends Offerable>(skills: readonly T[]): readonly { readonly skill: T; readonly left?: LeftOut }[] {
  const names = new Set<string>();
  let used = 0;
  return skills.map((skill) => {
    if (names.has(nameKey(skill.name))) {
      return { skill, left: 'same-name' };
    }
    names.add(nameKey(skill.name));
    const length = offerLine(skill).length + 1;
    if (used + length > LINES_MAX) {
      return { skill, left: 'no-room' };
    }
    used += length;
    return { skill };
  });
}
