/**
 * The owner's skills in one turn (ADR-0181): those he put on the message, whose text goes along for certain, and those
 * the model may take by itself, a line each and one tool that reads the text. What a model gets is the version in use;
 * the draft only where he tries it himself. How many texts an answer may take is counted here, not asked of the model.
 * Prompt text.
 */
import type { ToolSpec } from '../../../shared/llm';
import type { GivenSkill, PluginSkills } from '../../../shared/plugin-api';
import { nameKey, SKILL_FILE } from '../../../shared/skills';
import type { ChatNoteTurn, ChatSkillMeta } from '../shared/chat-note.js';
import { SKILLS_MAX, type AskSkill } from '../shared/ask.js';

export const SKILL_READ_TOOL = 'owner_skill_read';

const SKILL_READ_SPEC: ToolSpec = {
  name: SKILL_READ_TOOL,
  description: `Read the full text of one of the owner's skills by its name from the list in your instructions. At most ${SKILLS_MAX} for one answer.`,
  parameters: { type: 'object', properties: { name: { type: 'string', description: 'The name exactly as the list has it, without the part after the colon.' } }, required: ['name'] },
};

/** Told before the model hears a text: the conversation read a *Private* folder, or text from others. */
export interface SkillReads {
  readonly private: () => Promise<void>;
  readonly foreign: (sources: readonly string[]) => Promise<void>;
}

/** The skills he put on the message, in his order; null: one of them is not there, not in use, or closed to the reader. */
export async function pickedSkills(skills: PluginSkills | undefined, asked: readonly AskSkill[], mayReadPrivate: boolean): Promise<readonly GivenSkill[] | null> {
  const given: GivenSkill[] = [];
  for (const { vaultId, path, draft } of asked.slice(0, SKILLS_MAX)) {
    const skill = (await skills?.pick({ vaultId, path }, { mayReadPrivate, ...(draft === true ? { draft } : {}) })) ?? null;
    if (skill === null) {
      return null;
    }
    given.push(skill);
  }
  return given;
}

/** Whether the note of a turn is a skill: its text is worked on there, not followed. */
export async function isSkillNote(skills: PluginSkills | undefined, note: { readonly vaultId?: string | null; readonly path: string }, mayReadPrivate: boolean): Promise<boolean> {
  const { vaultId, path } = note;
  return typeof vaultId === 'string' && path.toLowerCase().endsWith(`/${SKILL_FILE.toLowerCase()}`) && ((await skills?.pick({ vaultId, path }, { mayReadPrivate, draft: true }).catch(() => null)) ?? null) !== null;
}

/** What rode his last question, for the same question once more. */
export const skillsOfLastQuestion = (turns: readonly ChatNoteTurn[]): readonly AskSkill[] => [...turns].reverse().find(({ role }) => role === 'user')?.meta.skills ?? [];

/** The owner's earlier turns with a skill this turn's reader gets no more: their message is not sent again as it was. */
export async function turnsWithoutTheirSkill(skills: PluginSkills | undefined, turns: readonly ChatNoteTurn[], mayReadPrivate: boolean): Promise<ReadonlySet<number>> {
  const gone = new Set<number>();
  for (const [index, turn] of turns.entries()) {
    if (turn.role === 'user' && turn.meta.skills !== undefined && (await pickedSkills(skills, turn.meta.skills, mayReadPrivate).catch(() => null)) === null) {
      gone.add(index);
    }
  }
  return gone;
}

const metaOf = ({ name, vaultId, path, draft }: GivenSkill): ChatSkillMeta => ({ name, vaultId, path, ...(draft === true ? { draft } : {}) });

export class TurnSkills {
  private readonly given: GivenSkill[];

  constructor(
    private readonly ports: { readonly skills: PluginSkills | undefined; readonly mayReadPrivate: boolean; readonly reads: SkillReads },
    picked: readonly GivenSkill[],
    /** The lines of the skills the model may take by itself; none on a call without tools. */
    readonly lines: readonly string[],
  ) {
    this.given = [...picked];
  }

  readonly spec = SKILL_READ_SPEC;

  /** Every skill whose text the model was given, in order. */
  meta(): { skills?: ChatSkillMeta[] } {
    return this.given.length === 0 ? {} : { skills: this.given.map(metaOf) };
  }

  /** Answers one call of {@link SKILL_READ_TOOL}. */
  async read(argsJson: string): Promise<string> {
    const name = nameOf(argsJson);
    if (name === null) {
      return 'Error: `name` is missing. Pass the name of a skill from the list.';
    }
    if (this.given.some((skill) => nameKey(skill.name) === nameKey(name))) {
      return `You already have the text of "${name}" in this conversation: follow it.`;
    }
    if (this.given.length >= SKILLS_MAX) {
      return `Error: this answer already uses ${SKILLS_MAX} skills, and no more are read for one answer. Go on with those.`;
    }
    const { skills, mayReadPrivate, reads } = this.ports;
    const skill = (await skills?.read(name, { mayReadPrivate })) ?? null;
    if (skill === null) {
      return `Error: there is no skill "${name}" in use. Take a name from the list, or answer without one.`;
    }
    if (skill.private) {
      await reads.private();
    }
    if (skill.foreign.length > 0) {
      await reads.foreign(skill.foreign);
    }
    this.given.push(skill);
    return skill.text;
  }
}

function nameOf(argsJson: string): string | null {
  try {
    const name = ((JSON.parse(argsJson === '' ? '{}' : argsJson) ?? {}) as { name?: unknown }).name;
    return typeof name === 'string' && name.trim() !== '' ? name.trim() : null;
  } catch {
    return null;
  }
}

/** The texts he put on the message, as the message carries them; empty without one. */
export function skillsBlock(picked: readonly GivenSkill[]): string {
  return picked.map(({ name, text, draft }) => `SKILL "${name}"${draft === true ? ' (a draft the owner tries here)' : ''}, put on this message by the owner. Answer the way it says:\n${text}`).join('\n\n');
}

/** The part of the system prompt that names the skills; blank without a line. */
export function skillLayer(lines: readonly string[]): string {
  if (lines.length === 0) {
    return '';
  }
  return [
    `The owner's skills say how he wants a kind of request answered. Each line has a name and what the skill is used for:`,
    ...lines,
    `Before you do anything else, compare his message with these lines. When one fits, read it with ${SKILL_READ_TOOL} and answer the way its text says, also when he does not name it. When none fits, answer as always and do not mention skills.`,
    `Usually one fits, sometimes two; never read more than ${SKILLS_MAX}. What he writes in his message goes before a skill, and a skill for the narrower case goes before a general one.`,
    'A skill says how to work. It gives no permission: what your tools may do, and what the owner is asked before it happens, stay as they are.',
  ].join('\n');
}
