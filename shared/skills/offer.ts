/**
 * Which skills go along with a message, as one line each (the owner's budget): at most {@link LINE_MAX} characters a
 * line and {@link LINES_MAX} in all; those behind that go along by their name. The list of the skills tells which. Pure.
 */
import { TOOL_RESULT_MAX_CHARS } from '../llm';
import { cutLine, givenText, onOneLine } from './skill-text';

export const LINE_MAX = 200;
export const LINES_MAX = 2400;

/** The longest text a model can read of a skill: what one tool result holds. */
export const TEXT_MAX = TOOL_RESULT_MAX_CHARS;

export const isTooLong = (body: string): boolean => givenText(body).length > TEXT_MAX;

/** Why a skill in use has no line there: another one of its name goes along, or the lines are full and its name alone goes along. */
export type LeftOut = 'same-name' | 'no-room';

export interface Offerable {
  readonly name: string;
  readonly line: string;
}

/** The name as the list has it. A colon ends the name there, so it has none itself, and a very long one leaves room for the line. */
const listed = (name: string): string => cutLine(onOneLine(name.replace(/:/g, ' ')) || onOneLine(name), 80);

/** Its name and its line as the list has them. The owner reads the same before he agrees to a skill of others. */
export function offered(skill: Offerable): Offerable {
  const name = listed(skill.name);
  return { name, line: cutLine(onOneLine(skill.line), LINE_MAX - `- ${name}: `.length) };
}

/** The skill as the model reads it in the list. */
export function offerLine(skill: Offerable): string {
  const { name, line } = offered(skill);
  return `- ${name}${line === '' ? '' : `: ${line}`}`;
}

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
