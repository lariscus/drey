/**
 * D-337 (owner request 2026-12-19): the read deny list judges a file by its name and, for a symlink,
 * by where it points. A hard link has no "where it points": it is the same file under a second name, and nothing
 * about the name `notes.txt` says that its other name is `.env`. Anyone who can run a command as the owner (a crew
 * run with a shell) can make one on the same volume without any privilege (`mklink /H`, `fs.linkSync`).
 *
 * So where Drey itself reads a file for a model, a crew run or a device, a regular file with more than one name is
 * refused: its other names cannot be judged without searching the volume for them. Ordinary readers lose nothing —
 * git writes every checked-out file with one name, and the places that do hold linked files (pnpm's and npm's
 * stores, `node_modules`, `.git/objects`) are on the deny list already. Pure: the decision and its words; the
 * reading over the file system is `single-link-read.ts`.
 */

/** What a reader needs of a file's status: whether it is a regular file and how many names it has. */
export interface LinkCount {
  isFile(): boolean;
  readonly nlink: number | bigint;
}

/** Whether a file has another name on disk than the one it was opened by. */
export function hasOtherNames(stat: LinkCount): boolean {
  return stat.isFile() && Number(stat.nlink) > 1;
}

/** The clause that ends "… is not read: " — said to the model or the crew run, never naming the other name (unknown). */
export const LINKED_FILE_REASON =
  'it has more than one name on disk (a hard link), and its other names cannot be checked against the read deny list';

/** The error a single-link read rejects with; its message is {@link LINKED_FILE_REASON}. */
export class LinkedFileRefusal extends Error {
  static readonly NAME = 'LinkedFileRefusal';

  constructor() {
    super(LINKED_FILE_REASON);
    this.name = LinkedFileRefusal.NAME;
  }
}

/**
 * Whether `error` is a {@link LinkedFileRefusal}, by its name: the engine and Drey each bundle this module, so an
 * error built in one copy may be judged in another.
 */
export function isLinkedFileRefusal(error: unknown): error is LinkedFileRefusal {
  return error instanceof Error && error.name === LinkedFileRefusal.NAME;
}
