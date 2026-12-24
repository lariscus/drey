import { clipboard, ClipboardItem } from 'electron';
import { FileListClipboard, UNSUPPORTED_FILE_LIST_CLIPBOARD } from './file-list-clipboard';
import { WindowsFileListClipboard } from './windows-file-list-clipboard';

/** The file-list clipboard of this platform (req-765); another platform is one more branch here. */
export function createFileListClipboard(platform: NodeJS.Platform = process.platform): FileListClipboard {
  if (platform === 'win32') {
    return new WindowsFileListClipboard({
      write: (formats) => clipboard.write([new ClipboardItem({ ...formats })]),
    });
  }
  return UNSUPPORTED_FILE_LIST_CLIPBOARD;
}
