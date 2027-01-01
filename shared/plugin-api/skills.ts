/**
 * The owner's skills (SDK 1.250, ADR-0181): texts he keeps in the prompts folders, each saying once how a kind of
 * request is to be answered. A model gets the copy he put into use, never the file. Putting one into use, or taking it
 * out, is his press in the window: there is no member for it, here or anywhere else.
 */

export interface SkillPlace {
  readonly vaultId: string;
  /** Vault-relative. */
  readonly path: string;
}

/** Why the line of a skill in use does not go along with a message: another one has its name, the list is full and only its name goes along, or its folder is closed to the connection. */
export type SkillLeftOut = 'same-name' | 'no-room' | 'private' | 'closed';

/** One file of a prompts folder, or one skill of a package he agreed to, as the list shows it. */
export interface SkillView extends SkillPlace {
  /** `skill`: a folder with `SKILL.md`. `prompt`: any other Markdown file of the prompts folder. */
  readonly kind: 'skill' | 'prompt';
  /** Of the version in use; of the file while none is. */
  readonly name: string;
  readonly line: string;
  /** The text a model gets: of the version in use; of the file while none is, and of a prompt file always. */
  readonly body: string;
  /** `changed`: a version is in use, and the file says something else by now. */
  readonly state: 'draft' | 'in-use' | 'changed';
  /** When the version in use was put into use; absent on a draft. */
  readonly pressedAt?: number;
  /** The model may take it by itself, once a version is in use. */
  readonly byItself: boolean;
  /** The sources of text from others that went into the draft, or the marked folder it lies in. */
  readonly foreign: readonly string[];
  /** It lies in a *Private* folder. */
  readonly private: boolean;
  /** It does not go along with a message, and why; absent: it does, or it would not anyway. */
  readonly left?: SkillLeftOut;
  /** The skill's file has more text than a model can read of one: it can neither be tried nor be put into use. */
  readonly tooLong?: true;
  /** SDK 1.268: what it came with: a plugin folder he agreed to (ADR-0204), a source on GitHub, or a plugin that brings it, and then `draft` means that he did not agree to its text yet, and no model gets it. Absent: it is his own, a file of a vault. */
  readonly from?: string;
}

/** Who the text is for. */
export interface SkillReader {
  /** Whether the connection that gets the text may read *Private* folders. */
  readonly mayReadPrivate: boolean;
}

/** A skill as it is handed to a model. */
export interface GivenSkill {
  readonly vaultId: string;
  readonly path: string;
  readonly name: string;
  readonly text: string;
  /** The file's text of now, tried before it is in use; absent: the version in use. */
  readonly draft?: true;
  /** It lies in a *Private* folder: a conversation that gets the text is private from then on. */
  readonly private: boolean;
  /** Text from others went into it, or its folder holds such text (ADR-0152). */
  readonly foreign: readonly string[];
}

/**
 * Why an agent does not get a skill. `missing`: no such file here. `draft`: it was never put into use on this computer.
 * `elsewhere`: it belongs to another project. `private`, `closed`: the folder it lies in, as it is marked now.
 * `unknown`: that cannot be told now.
 */
export type SkillWithheld = 'missing' | 'draft' | 'elsewhere' | 'private' | 'closed' | 'unknown';

/** SDK 1.299 (ADR-0235): a skill as the owner sees it where he gives it to an agent. */
export interface AgentSkillView {
  /** The name of its folder: what a plugin keeps to name the skill by. */
  readonly folder: string;
  /** The project whose prompts folder it lies in, or the notes folder; absent: it is none of his own files. */
  readonly workspace?: { readonly id: string; readonly name: string };
  /** What it came with: a source on GitHub, a plugin folder he agreed to, or a plugin that brings it. */
  readonly from?: string;
  /** Of the version in use, of the file while there is none; the folder's name while `withheld` is another reason than `draft`. */
  readonly name: string;
  /** What it is for; '' where the name is the folder's. */
  readonly line: string;
  /** No agent gets it, and why; absent: an agent it is given to does. */
  readonly withheld?: SkillWithheld;
}

/** What an agent gets: the version in use with its files, or the reason why it gets nothing. */
export type AgentSkill =
  | { readonly given: true; readonly folder: string; readonly name: string; readonly line: string; readonly text: string; readonly files: readonly { readonly path: string; readonly text: string }[]; /** Where it comes from, to compare alone: another one means that another skill has the name by now. */ readonly source: string }
  | { readonly given: false; readonly withheld: SkillWithheld; /** In words, where there is more to say. */ readonly detail?: string };

/**
 * SDK 1.299 (ADR-0235): the skills for an agent, in Drey (`ctx.skills`) and in Drey Service
 * (`ServicePartContext.skills`) alike. An agent gets the version in use and never the file; *Private* is closed to it.
 * Each call looks at the copies and at the marks as they are now, so keep nothing.
 */
export interface AgentSkills {
  /** The skills of every project and of the notes folder, and those that are not his own files and have a name of their own. Rejects while the projects are not known. */
  forAgents(): Promise<readonly AgentSkillView[]>;
  /** One skill by its folder's name, for an agent that works in `workspace` (null: in none): that project's own, else that of the notes folder; where he has none of this name in any project, one a running plugin brings, else one of a package he agreed to. Never rejects. */
  forAgent(folder: string, workspace: string | null): Promise<AgentSkill>;
}

/** The names of those who have a skill, by the name of its folder. */
export type SkillUsers = Readonly<Record<string, readonly string[]>>;

/** The skills for a model that talks with him. */
export interface ModelSkills {
  /** Where a new skill goes: the prompts folder of the notes folder, else of the open project; null: no folder is open. */
  home(): { readonly vaultId: string; readonly dir: string } | null;
  /**
   * The skills in use that a model may take by itself, a line for each with its name and what it is used for: at most
   * 200 characters a line and 2,400 in all. Those there is no room for stand in one more line, by their names alone. A
   * skill whose folder is closed to the reader is not among them.
   */
  offered(reader: SkillReader): Promise<readonly string[]>;
  /** The version in use of a skill {@link offered} names, by that name; null: there is none of it. */
  read(name: string, reader: SkillReader): Promise<GivenSkill | null>;
  /** The skill the owner put on his message himself: its version in use, or with `draft` the text its file has now. Null: it is not there, closed to the reader, or longer than a model can read. */
  pick(at: { readonly vaultId: string; readonly path: string }, reader: SkillReader & { readonly draft?: boolean }): Promise<GivenSkill | null>;
  /** Whether a skill or prompt file lies at this place and is open to the reader, whatever its text. */
  has(at: { readonly vaultId: string; readonly path: string }, reader: SkillReader): Promise<boolean>;
  /** A model wrote a draft in a conversation that had read text from others: the line above the draft names the sources. */
  noteForeign(at: { readonly vaultId: string; readonly path: string }, sources: readonly string[]): Promise<void>;
}

/** `ctx.skills`. */
export interface PluginSkills extends ModelSkills, AgentSkills {
  /**
   * SDK 1.299: says who has a skill besides Pia. Drey's list of skills shows them in the column *Agents*, which is there
   * only while a plugin says so. Asked each time the list is read; null: it cannot be told now. It goes with the plugin.
   */
  registerUsers(users: () => Promise<SkillUsers | null>): () => void;
}
