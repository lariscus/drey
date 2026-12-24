/**
 * The platform half of putting files on the system clipboard (req-765):
 * one small port, one implementation per platform. A platform without
 * one gets {@link UNSUPPORTED_FILE_LIST_CLIPBOARD} and the Files panel's
 * copy stays in the app.
 */
export interface FileListClipboard {
  /** False on a platform without an implementation. */
  readonly supported: boolean;
  /** Replaces the clipboard with these absolute paths, marked as a copy. Rejects when the OS refuses. */
  writeFileList(absolutePaths: readonly string[]): Promise<void>;
}

/** The stand-in for a platform without a file-list clipboard: writes nothing. */
export const UNSUPPORTED_FILE_LIST_CLIPBOARD: FileListClipboard = {
  supported: false,
  writeFileList: () => Promise.resolve(),
};
