/**
 * The owner's skills (SDK 1.250, ADR-0181): texts he keeps in the prompts folders, each saying once how a kind of
 * request is to be answered. A model gets the copy he put into use, never the file. Putting one into use, or taking it
 * out, is his press in the window: there is no member for it, here or anywhere else.
 */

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
   * 200 characters a line and 2,400 in all. A skill whose folder is closed to the reader is not among them.
   */
  offered(reader: SkillReader): Promise<readonly string[]>;
  /** The version in use of a skill {@link offered} names, by that name; null: there is none of it. */
  read(name: string, reader: SkillReader): Promise<GivenSkill | null>;
  /** The skill the owner put on his message himself: its version in use, or with `draft` the text its file has now. Null: it is not there, or closed to the reader. */
  pick(at: { readonly vaultId: string; readonly path: string }, reader: SkillReader & { readonly draft?: boolean }): Promise<GivenSkill | null>;
  /** A model wrote a draft in a conversation that had read text from others: the line above the draft names the sources. */
  noteForeign(at: { readonly vaultId: string; readonly path: string }, sources: readonly string[]): Promise<void>;
}
