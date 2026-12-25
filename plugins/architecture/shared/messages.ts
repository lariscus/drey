import type { Picture } from './picture';

/** What the two sides of the plugin say to each other. */

/** A repository of the open workspace. */
export interface Project {
  readonly root: string;
  readonly name: string;
}

/** Why there are no facts; the window has a sentence for each. */
export type Unread = 'no_code' | 'too_large' | 'too_long' | 'git' | 'stopped' | 'failed' | 'no_commit' | 'busy';

export interface ReadCommit {
  readonly commit: string;
  /** When it was read, ISO 8601. */
  readonly at: string;
  /** What took part and could not be read in full. */
  readonly gaps: readonly string[];
}

export interface ProjectState {
  /** The commit that is checked out; null = none. */
  readonly head: string | null;
  readonly hasCode: boolean;
  /** The files of the commit there are to read. */
  readonly files: number;
  /** The facts that are there: of `head`, or of the last commit that was read. */
  readonly read: ReadCommit | null;
  /** How long the last reading took, in milliseconds; null = there was none. */
  readonly took: number | null;
}

/** What the picture is to be about: a component by its id, or the text of a planned change. */
export type Wanted = { readonly kind: 'component'; readonly id: string } | { readonly kind: 'change'; readonly text: string };

export interface Look {
  readonly picture: Picture;
  /** The name of the component or of the change. */
  readonly title: string;
}

/** One function of a project that somebody wrote a picture for. */
export interface FunctionRow {
  /** The file of the choice. */
  readonly id: string;
  readonly name: string;
  readonly sentence: string;
  /** So many of its steps were not found in the code, and so many only in part. */
  readonly open: number;
  readonly partly: number;
  /** Why there is no picture; empty = there is one. */
  readonly wrong: readonly string[];
}

export interface FunctionGroup {
  readonly file: string;
  readonly name: string;
  readonly rows: readonly FunctionRow[];
  /** What stands in the file and fits nothing. */
  readonly wrong: readonly string[];
}

/** Everything a project says of its functions in the commit that was read. */
export interface Functions {
  /** The name of the whole; null when nobody wrote one. */
  readonly system: string | null;
  readonly groups: readonly FunctionGroup[];
  readonly wrong: readonly string[];
}

export interface FoundComponent {
  readonly id: string;
  readonly name: string;
  readonly file: string;
}

/** What nobody could find out about who calls a component. */
export interface Doubts {
  /** Calls of a member with the name of one of its own whose owner is not known. */
  readonly calls: number;
  /** It has an HTML template, which is not read. */
  readonly template: boolean;
}

/** Whether a change that came from outside can be shown: its project, or why not. */
export type Taken =
  | { readonly project: Project }
  | { readonly refused: 'no_text' | 'form' | 'other_project' | 'no_repository'; readonly faults?: readonly Fault[] };

/** Where a text does not keep the form of a planned change, and how. */
export interface Fault {
  readonly line: number;
  readonly says: string;
}

export type ReadingResult = { readonly read: true } | { readonly read: false; readonly why: Unread };
