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

/** One file of a prompts folder, or one skill of a plugin folder he agreed to, as the list shows it. */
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
  /** SDK 1.268: the plugin whose folder it comes from (ADR-0204); absent: it is his own, a file of a vault. */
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

export interface PluginSkills {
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
