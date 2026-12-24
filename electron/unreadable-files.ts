import { ToldOnce } from './told-once';

/** A stored file that existed but could not be used. */
export interface UnreadableFile {
  /** The file that could not be read. */
  readonly filePath: string;
  /** Where its content was kept, or `null` when there is no copy (yet). */
  readonly backupPath: string | null;
  /**
   * True when the file could not be read at all (held by another program, no rights): it may be whole, so it
   * stays where it is and is copied before anything is written over it.
   */
  readonly leftInPlace: boolean;
  readonly reason: string;
}

/** The stored files that could not be used in this run. A store adds what it meets. */
export class UnreadableFiles extends ToldOnce<UnreadableFile> {
  constructor() {
    super(({ filePath, backupPath }) => `${filePath}\0${backupPath ?? ''}`);
  }
}

export const unreadableFiles = new UnreadableFiles();

/** The list of workspaces when it cannot be read. Told by itself: no defaults stand in for it, every folder is closed to models. */
export const unreadWorkspaceList = new UnreadableFiles();
