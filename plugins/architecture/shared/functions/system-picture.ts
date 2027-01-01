import type { Place } from './function-picture';

/** The picture of a whole project: its large parts, how large each is, and what goes between them. Plain data. */
export interface SystemPicture {
  readonly name: string;
  /** From the root of the project; null when the commit has none there. */
  readonly page: string | null;
  readonly parts: readonly Part[];
  readonly links: readonly SystemLink[];
  /** Folders of the code that lie in no part, the largest first. */
  readonly rest: readonly { readonly folder: string; readonly files: number }[];
}

export interface Part {
  readonly name: string;
  readonly does: string;
  readonly column: number;
  readonly row: number;
  readonly folders: readonly string[];
  readonly page: string | null;
  readonly files: number;
  readonly lines: number;
  /** The files most others import something from. */
  readonly most: readonly Taking[];
  /** The functions whose picture has components from here. */
  readonly functions: readonly { readonly id: string; readonly name: string; readonly blocks: readonly string[] }[];
}

/** A file or a channel that takes part in something. */
export interface Taking {
  readonly name: string;
  readonly at: Place;
  /** Of a file: how many files stand on the other side. */
  readonly count: number;
}

export interface SystemLink {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** `imports`: so many files import something. `asks`, `tells`: so many channels. `sdk`: so many files use the plugin interface. */
  readonly kind: 'imports' | 'asks' | 'tells' | 'sdk';
  readonly count: number;
  /** The first ones of them. */
  readonly taking: readonly Taking[];
  /** Listed only, not drawn. */
  readonly isQuiet: boolean;
}

/** So many files and channels are named; the count beside them says how many there are. */
export const NAMED = { files: 12, channels: 400 };

/** A folder with `*` for one name, as a test of a path. Each star is one more thing to try at every letter: `readSystem` lets only one into a name. */
const folderPattern = (folder: string): string => (folder === '.' ? '[^/]+$' : `${folder.split(/\*+/).map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+')}/`);
/** `.` stands for the files that lie at the top of the project itself: the main package of a Go project does. */
export const inFolders = (folders: readonly string[]): RegExp => new RegExp(`^(?:${folders.map(folderPattern).join('|')})`);
