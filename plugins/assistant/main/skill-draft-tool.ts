/**
 * The Assistant's `skill_draft` (ADR-0181): a first draft of a skill as a file of the prompts folder, open beside the
 * chat. It has no force until the owner presses *Use this version*, so making it asks nothing; only a conversation that
 * read text from others or a *Private* folder asks first, as for every change. It only makes: a skill that is there is
 * changed like any note. Prompt text.
 */
import type { ToolSpec } from '../../../shared/llm';
import { linkedPictures } from '../../../shared/drawn-pictures';
import { LINE_MAX, newSkillText, onOneLine, SKILL_FILE, skillSlug } from '../../../shared/skills';
import { nobodyToAsk } from '../../../shared/vault-tools';
import type { TemplateJudging } from './template-judge.js';

export const SKILL_DRAFT_TOOL = 'skill_draft';

/** How a good line reads: the only thing the choice of a skill rests on. */
export const USED_FOR_RULE = `Later only the name and this line are compared with a message, so the line decides whether the skill is found. Name the kinds of request in the owner's own words, also those that would not name the skill, and say what it is not for when something else is near. For example: "A report, an overview or a comparison that is meant to be kept. Not for a quick question."`;

const SPEC: ToolSpec = {
  name: SKILL_DRAFT_TOOL,
  description:
    'Make a new skill for the owner: a text that says once how he wants a kind of request answered, so that he need not say it again. Call it as soon as he asks for a skill, with a first draft that is usable as it is, made from what he said and what this conversation shows; do not ask first. The draft opens beside this chat and is changed there like any note.',
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: "One to three words in the owner's language, such as Reports." },
      used_for: { type: 'string', description: `One line in the owner's language: for which requests the skill is used. ${USED_FOR_RULE}` },
      text: { type: 'string', description: "The instructions as Markdown in the owner's language, without the name as a heading: short sections with short points that say what to do. Only what differs from how you would answer anyway. No example content he did not give, and nothing about permissions or tools." },
    },
    required: ['name', 'used_for', 'text'],
  },
};

export interface SkillDraftAsk {
  readonly path: string;
  readonly before: '';
  readonly after: string;
  readonly mode: 'create';
  readonly vaultId: string;
  readonly reason?: 'private-read';
  readonly foreign?: readonly string[];
}

export interface SkillDraftPorts {
  /** The prompts folder a new skill goes to, read when the turn began. */
  readonly home: { readonly vaultId: string; readonly dir: string };
  /** The files below a folder of that vault. */
  readonly files: (under: string) => Promise<readonly string[]>;
  readonly judging: TemplateJudging;
  readonly landingRefusal: (path: string) => Promise<string | null>;
  readonly foreign: () => readonly string[];
  readonly confirm: (ask: SkillDraftAsk) => Promise<boolean>;
  readonly write: (path: string, content: string) => Promise<unknown>;
  /** The draft is there: whose text went into it is kept, and the window opens it. */
  readonly made: (at: { readonly vaultId: string; readonly path: string }, foreign: readonly string[]) => Promise<void>;
}

export interface MadeDraft {
  readonly vaultId: string;
  readonly path: string;
  readonly after: string;
}

export interface SkillDraftTool {
  readonly spec: ToolSpec;
  /** Answers one call; `made` hears of a file that was written. */
  run(argsJson: string, made: (draft: MadeDraft) => void): Promise<string>;
}

interface Draft {
  readonly name: string;
  readonly line: string;
  readonly body: string;
}

/** The arguments of one call; a string is the error the model reads. */
function draftOf(argsJson: string): Draft | string {
  let args: { name?: unknown; used_for?: unknown; text?: unknown };
  try {
    args = (JSON.parse(argsJson === '' ? '{}' : argsJson) ?? {}) as typeof args;
  } catch {
    return 'Error: the arguments are not JSON. No skill was made.';
  }
  const [name, line, body] = [args.name, args.used_for, args.text].map((value) => (typeof value === 'string' ? value.trim() : ''));
  if (onOneLine(name!) === '' || onOneLine(line!) === '' || body === '') {
    return 'Error: `name`, `used_for` and `text` are all needed. No skill was made.';
  }
  const room = LINE_MAX - onOneLine(name!).length - 4;
  if (onOneLine(line!).length > room) {
    return `Error: \`used_for\` has ${onOneLine(line!).length} characters, and ${room} fit beside this name. Shorten it and call again. No skill was made.`;
  }
  return { name: name!, line: line!, body: body! };
}

export function createSkillDraftTool(ports: SkillDraftPorts): SkillDraftTool {
  const { home, judging } = ports;

  /** Asks where what the conversation read asks for it; null: the draft may be written. */
  const refusedBy = async (path: string, after: string): Promise<string | null> => {
    const foreign = ports.foreign();
    const privateRead = await judging.asks(path);
    if (foreign.length === 0 && !privateRead) {
      return null;
    }
    const agreed = await ports.confirm({ path, before: '', after, mode: 'create', vaultId: home.vaultId, ...(privateRead ? { reason: 'private-read' as const } : {}), ...(foreign.length > 0 ? { foreign } : {}) }).catch(() => null);
    return agreed === null ? nobodyToAsk(foreign) : agreed ? null : 'The owner declined the new skill, and nothing was written. Do not try again unless he asks.';
  };

  /** The refusal while something lies in the folder of the new skill, or nobody can say so; null: it is free. */
  const takenBy = async (folder: string): Promise<string | null> => {
    const files = await ports.files(folder).catch(() => null);
    if (files === null) {
      return `Error: the folder ${home.dir} cannot be read now, so it is not known whether this skill is there already. Nothing was written. Tell the owner.`;
    }
    return files.length > 0 ? `Error: a skill of this name is there already, at ${folder}/${SKILL_FILE}. Read it and change it with vault_edit, or take another name. Nothing was written.` : null;
  };

  return {
    spec: SPEC,
    run: async (argsJson, made) => {
      const draft = draftOf(argsJson);
      if (typeof draft === 'string') {
        return draft;
      }
      const folder = `${home.dir}/${skillSlug(draft.name)}`;
      const path = `${folder}/${SKILL_FILE}`;
      const taken = await takenBy(folder);
      if (taken !== null) {
        return taken;
      }
      const closed = (await judging.judge(path, false)) ?? (await ports.landingRefusal(path));
      if (closed !== null) {
        return closed;
      }
      const allowed = linkedPictures('', newSkillText(draft));
      if ('refused' in allowed) {
        return `Error: nothing was written: ${allowed.refused}`;
      }
      const after = allowed.text;
      const refused = await refusedBy(path, after);
      if (refused !== null) {
        return refused;
      }
      const takenSince = await takenBy(folder);
      if (takenSince !== null) {
        return takenSince;
      }
      await ports.write(path, after);
      made({ vaultId: home.vaultId, path, after });
      await ports.made({ vaultId: home.vaultId, path }, ports.foreign());
      return `Made ${path}. It is open beside this chat as a draft and not in use: only the owner puts it into use, with "Use this version" above the text. Say so in one sentence, and that he can try it or change it. Then ask only what you need for the next round, at most two questions.`;
    },
  };
}
