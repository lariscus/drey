import { pathToFileURL } from 'node:url';
import type { FileListClipboard } from './file-list-clipboard';

/** The formats of one clipboard item, by MIME type — Electron's `ClipboardItem` input. */
export type ClipboardFormats = Readonly<Record<string, string | Blob>>;

/** Writes one item to the system clipboard atomically (Electron's `clipboard.write`). */
export interface ClipboardItemSink {
  write(formats: ClipboardFormats): Promise<void>;
}

/** The MIME type Chromium writes as the shell's file list (`CF_HDROP`, `FileNameW`, `FileName`). */
export const URI_LIST_TYPE = 'text/uri-list';

/**
 * The shell's registered `Preferred DropEffect` format, written raw: a
 * 32-bit `DROPEFFECT_COPY` (1) tells Explorer the paste copies.
 */
export const PREFERRED_DROP_EFFECT_TYPE = 'electron application/osclipboard;format="Preferred DropEffect"';

const DROPEFFECT_COPY = 1;

/**
 * Windows (req-765). Electron's clipboard has no file-list call, but its
 * `clipboard.write` hands a `text/uri-list` entry to Chromium's file-name
 * writer, which on Windows puts the real `CF_HDROP` on the clipboard — a
 * `DROPFILES` structure Explorer pastes — together with `FileNameW` and
 * `FileName`. Writing a `DROPFILES` buffer under the name "CF_HDROP"
 * ourselves does not work: Electron registers that as a private format
 * of that name, which Explorer ignores. Measured on Windows 11 with
 * Electron 44 (changelog, milestone 666).
 */
export class WindowsFileListClipboard implements FileListClipboard {
  readonly supported = true;

  constructor(private readonly sink: ClipboardItemSink) {}

  writeFileList(absolutePaths: readonly string[]): Promise<void> {
    return this.sink.write(windowsFileListFormats(absolutePaths));
  }
}

/** The clipboard item for a file list on Windows: the URI list and the copy effect. */
export function windowsFileListFormats(absolutePaths: readonly string[]): ClipboardFormats {
  const effect = new Uint8Array(4);
  new DataView(effect.buffer).setUint32(0, DROPEFFECT_COPY, true);
  return {
    [URI_LIST_TYPE]: absolutePaths.map((p) => pathToFileURL(p, { windows: true }).href).join('\r\n'),
    [PREFERRED_DROP_EFFECT_TYPE]: new Blob([effect]),
  };
}
