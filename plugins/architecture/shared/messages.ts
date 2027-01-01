import type { ChangedPage, CheckedChange } from '../../../shared/architecture-change';
import type { FunctionPicture } from './functions/function-picture';
import type { SystemPicture } from './functions/system-picture';
import type { Picture } from './picture';

/** What the two sides of the plugin say to each other. */

/** A repository of the open workspace. */
export interface Project {
  readonly root: string;
  readonly name: string;
  /** The open folders its files lie in, the longest path first; `path` is from the root of the repository, empty for all of it. */
  readonly folders: readonly { readonly vaultId: string; readonly path: string }[];
}

/** Why there are no facts; the window has a sentence for each. */
export type Unread = 'no_code' | 'too_large' | 'too_long' | 'git' | 'stopped' | 'failed' | 'no_commit' | 'busy';

export interface ReadCommit {
  readonly commit: string;
  /** When it was read, ISO 8601. */
  readonly at: string;
  /** What took part and could not be read in full. */
  readonly gaps: readonly string[];
  /** The languages in which nobody looks for callbacks. */
  readonly notSought: readonly string[];
  /** Code and choice files that lie in the folder in another state than this commit has them; null = git did not say. */
  readonly edited: readonly string[] | null;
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

/** What the picture is to be about: the whole project, a function by the file of its choice, a component by its id, or the function a planned change touches most, else the components it names. */
export type Wanted = { readonly kind: 'system' } | { readonly kind: 'function'; readonly id: string } | { readonly kind: 'component'; readonly id: string } | { readonly kind: 'change'; readonly text: string };

/** A planned change that is shown with a picture. */
export interface ChangeOn {
  /** The change after it was compared with the code and the pages. */
  readonly checked: CheckedChange;
  /** The components of the picture it does not touch; null = the code was not read. Empty for a picture that does not show the change. */
  readonly notAffected: readonly string[] | null;
  /** So many components of the code the picture has; null for one that does not show the change. */
  readonly inPicture: number | null;
  /** So many files besides those in `checked` have to do with the components that change. */
  readonly otherUsers: number;
  /** The other functions whose interfaces it changes. */
  readonly alsoServes: readonly { readonly id: string; readonly name: string }[];
  /** What it names and the picture does not show. */
  readonly elsewhere: readonly string[];
  /** Where those stand who use what changes, `<file>::<name>` to line. */
  readonly lines: Readonly<Record<string, number>>;
}

/** Every picture says which change is shown with it. */
interface WithChange {
  readonly change: ChangeOn | null;
}

/** What is looked for in the pages. */
export interface Sought {
  /** The names a place is found by, the closest first; none = the first place that changes. */
  readonly names: readonly string[];
  /** The components among them: a page has to name one. */
  readonly about: readonly string[];
}

export interface PlaceRequest extends Sought {
  readonly root: string;
  /** The text of the change on screen. */
  readonly change: string;
  /** The page the reader chose among those that name it. */
  readonly page: string | null;
}

export interface Place {
  /** Why the page the reader looks at could not be compared: then there is no `page`, as its text of today would pass for the planned one. */
  readonly notCompared: { readonly path: string; readonly why: readonly string[] } | null;
  /** The project has pages at all. */
  readonly hasPages: boolean;
  /** Those that speak of it: first the ones that change, then the one that says most. */
  readonly pages: readonly { readonly path: string; readonly title: string }[];
  readonly page: ChangedPage | null;
}

/** Some components with what lies next to them. */
export interface ComponentLook extends WithChange {
  readonly kind: 'components';
  readonly picture: Picture;
  /** The name of the component or of the change. */
  readonly title: string;
}

/** What a function does, with the components that take part in it. */
export interface FunctionLook extends WithChange {
  readonly kind: 'function';
  readonly picture: FunctionPicture;
}

/** The whole project with its large parts. */
export interface SystemLook extends WithChange {
  readonly kind: 'system';
  readonly picture: SystemPicture;
}

export type Look = ComponentLook | FunctionLook | SystemLook;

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
  /** The architecture pages the project has, the outermost first. */
  readonly pages: readonly { readonly path: string; readonly title: string }[];
  /** Git did not give all of it: it is asked again the next time. */
  readonly isUnknown?: true;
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
