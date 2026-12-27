/**
 * IPC contract, the owner's skills (ADR-0181): the files of the prompts folders, and the copy of each that his press
 * put into use (`shared/ipc-api.ts` is the barrel). The press is here and nowhere else: neither a tool nor the plugin
 * SDK has one.
 */
import type { LeftOut, SkillKind } from '../skills';

export interface SkillPlace {
  readonly vaultId: string;
  /** Vault-relative. */
  readonly path: string;
}

/** Why a skill in use does not go along with a message: {@link LeftOut}, or its folder is closed to the connection. */
export type SkillLeftOut = LeftOut | 'private' | 'closed';

/** One file of a prompts folder as the list shows it. */
export interface SkillView extends SkillPlace {
  readonly kind: SkillKind;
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
}

/** A file as its tab shows it: the version in use with its text, to compare with. */
export interface SkillInTab extends SkillPlace {
  readonly kind: SkillKind;
  readonly version: { readonly text: string; readonly pressedAt: number } | null;
  readonly foreign: readonly string[];
}

export type SkillPressOutcome =
  | { readonly kind: 'done' }
  /** The file does not say what he looked at: nothing was put into use. */
  | { readonly kind: 'changed' }
  /** The file is not there, or its folder cannot be reached. */
  | { readonly kind: 'gone' };

export interface SkillsIpc {
  listSkills(): Promise<readonly SkillView[]>;
  /** Null: the file is none of the prompts folders in reach. */
  skillInTab(at: SkillPlace): Promise<SkillInTab | null>;
  /** The owner's press: `seen` is the text he looked at. */
  useSkillVersion(at: SkillPlace, seen: string): Promise<SkillPressOutcome>;
  setSkillByItself(at: SkillPlace, byItself: boolean): Promise<void>;
  /** Subscribes to what is kept about the skills; a changed file is told by `onVaultChanged`. Returns the unsubscribe. */
  onSkillsChanged(listener: () => void): () => void;
}
