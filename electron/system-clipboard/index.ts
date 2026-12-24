/** The system clipboard's file list (req-765): the platform port, its implementations, the copier. */
export type { FileListClipboard } from './file-list-clipboard';
export { UNSUPPORTED_FILE_LIST_CLIPBOARD } from './file-list-clipboard';
export { createFileListClipboard } from './create-file-list-clipboard';
export { SystemClipboardCopier } from './system-clipboard-copier';
export type { CopyableEntryResolver } from './system-clipboard-copier';
