/**
 * IPC contract, the owner's skills (ADR-0181): the files of the prompts folders, and the copy of each that his press
 * put into use (`shared/ipc-api.ts` is the barrel). The press is here and nowhere else: neither a tool nor the plugin
 * SDK has one.
 */
import type { SkillPlace, SkillUsers, SkillView } from '../plugin-api/skills';
import type { SkillFile, SkillFileLeft, SkillKind } from '../skills';

export type { SkillLeftOut, SkillPlace, SkillUsers, SkillView } from '../plugin-api/skills';

/** A file as its tab shows it: the version in use with its text, to compare with. */
export interface SkillInTab extends SkillPlace {
  readonly kind: SkillKind;
  /** The text files beside `SKILL.md` as they are now. */
  readonly files: readonly SkillFile[];
  /** The files there that the press does not take along. */
  readonly left: readonly SkillFileLeft[];
  readonly version: { readonly text: string; readonly files: readonly SkillFile[]; readonly pressedAt: number } | null;
  readonly foreign: readonly string[];
}

/** What he looked at when he pressed: the text, and the files that belong to the skill. */
export interface SkillSeen {
  readonly text: string;
  readonly files: readonly SkillFile[];
}

export type SkillPressOutcome =
  | { readonly kind: 'done' }
  /** The file does not say what he looked at: nothing was put into use. */
  | { readonly kind: 'changed' }
  /** The file is not there, or its folder cannot be reached. */
  | { readonly kind: 'gone' }
  /** More text than a model can read of a skill. */
  | { readonly kind: 'too-long' };

export interface SkillsIpc {
  listSkills(): Promise<readonly SkillView[]>;
  /** Null: the file is none of the prompts folders in reach. */
  skillInTab(at: SkillPlace): Promise<SkillInTab | null>;
  /** The owner's press. */
  useSkillVersion(at: SkillPlace, seen: SkillSeen): Promise<SkillPressOutcome>;
  /** Who besides Pia has a skill, by the name of its folder; null: no plugin that is running says so. */
  skillUsers(): Promise<SkillUsers | null>;
  setSkillByItself(at: SkillPlace, byItself: boolean): Promise<void>;
  /** Subscribes to what is kept about the skills; a changed file is told by `onVaultChanged`. Returns the unsubscribe. */
  onSkillsChanged(listener: () => void): () => void;
}
