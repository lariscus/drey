/**
 * What a plugin puts beside a folder's name on its row in the Files panel (SDK 1.224): one item, like the branch of a
 * repository. The base draws it and hands a click on; it knows nothing about what it is. No item, nothing is drawn.
 */
export interface FilesRootItem {
  /** An icon of the host's set, like `git-branch`. */
  readonly icon: string;
  readonly text: string;
  /** Stands after the text and is never cut off, like `↑2 ↓1`. */
  readonly detail?: string;
  /** The tooltip, also the item's accessible name. */
  readonly title: string;
  /** A click: open a menu under `anchor`. A second click while it stands calls this again, so close it then. */
  open(anchor: HTMLElement): void;
}

/** A repository on this device, as the branch titles are asked for: the folder in Files and the repository's root. */
export interface RepositoryRef {
  readonly vaultId: string;
  /** Absolute path of the repository's root, which may lie above the folder. */
  readonly root: string;
}

/** What branches of `repo` are about, by the name of the local branch, like the title of a ticket. Answers at once from what is known. */
export type BranchTitleSource = (repo: RepositoryRef) => Readonly<Record<string, string>>;
