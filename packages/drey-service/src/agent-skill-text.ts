/** What both kinds of skills for an agent share: how a refusal, a name and a line are put. */
import type { AgentSkill, AgentSkillView, SkillWithheld } from '../../../shared/plugin-api/skills';
import { givenText, onOneLine, parseSkill } from '../../../shared/skills';

export type ReadFile = (file: string) => Promise<string>;
export type Withheld = Extract<AgentSkill, { given: false }>;
export type Found = { readonly skill: AgentSkill; readonly view: AgentSkillView };

export const withheld = (why: SkillWithheld, detail?: string): Withheld => ({ given: false, withheld: why, ...(detail === undefined ? {} : { detail }) });
export const said = (error: unknown): string => (error instanceof Error ? error.message : String(error));
export const isGone = (error: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');

/** Name and line as the list of the skills has them, without the signs no view shows. */
export function headOf(at: string, text: string): { readonly name: string; readonly line: string } {
  const { name, line } = parseSkill(at, text);
  return { name: onOneLine(givenText(name)), line: onOneLine(givenText(line)) };
}
