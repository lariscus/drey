/**
 * Files the OS may hand to Drey (Explorer "Open with" / a default-program
 * association, ADR-0054). Shared by main (argv filtering, the read gate) and
 * the renderer (the tab's Markdown-ness); `electron-builder.yml`'s
 * `fileAssociations` lists the same extensions -- keep the two in step.
 */
export const EXTERNAL_OPEN_EXTENSIONS: readonly string[] = ['md', 'markdown', 'mdx', 'txt'];

/** Whether `filePath` ends in an extension Drey registers for (case-insensitive). */
export function isExternalOpenPath(filePath: string): boolean {
  const dot = filePath.lastIndexOf('.');
  if (dot < 0) {
    return false;
  }
  return EXTERNAL_OPEN_EXTENSIONS.includes(filePath.slice(dot + 1).toLowerCase());
}

/**
 * Tab-key prefix of an external (out-of-vault) document. Same `://`
 * convention as the plugin doc kinds (`browser://<n>`), so the key space
 * stays collision-free against `vaultId::path` and bare scratch names.
 */
export const EXTERNAL_KEY_PREFIX = 'external://';

/**
 * The history's id for files outside every vault (req-725): one index of
 * their paths, beside the vaults' own under `<userData>/history/`.
 */
export const OUTSIDE_VAULTS_HISTORY_ID = 'outside-vaults';

/** The tab key of the external document at absolute path `absolutePath`. */
export function externalDocKey(absolutePath: string): string {
  return EXTERNAL_KEY_PREFIX + absolutePath.replace(/\\/g, '/');
}

/**
 * SDK 1.179 (req-999): a file a plugin's document route claims is read whatever its
 * extension -- a ticket's changed source file -- but only as text and only this large. An OS launch keeps
 * {@link EXTERNAL_OPEN_EXTENSIONS}; the 50 MB cap of those stays theirs.
 */
export const MAX_CLAIMED_TEXT_BYTES = 5 * 1024 * 1024;

/**
 * Why a claimed file is not shown: `not-text` (a NUL byte without a UTF-16 byte order mark), `encoding` (no valid
 * UTF-8 and no UTF-16 mark: cp1252 and the like), `too-large`, `denied` (the read deny list or a workspace's Never
 * read list, judged by the caller).
 */
export type ClaimedTextRefusal = 'not-text' | 'encoding' | 'too-large' | 'denied';

const fatal = (label: string, bytes: Uint8Array): string | null => {
  try {
    return new TextDecoder(label, { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
};

/**
 * A claimed file's bytes (the whole file) as text, or why not: UTF-16 with its byte order mark (older Visual Studio
 * files), else UTF-8 without a NUL byte; at most {@link MAX_CLAIMED_TEXT_BYTES}. Main's read gate and a plugin that
 * offers the open ask the same. A byte order mark is not part of the text.
 */
export function decodeClaimedText(
  bytes: Uint8Array,
  maxBytes: number = MAX_CLAIMED_TEXT_BYTES,
): { readonly text: string } | { readonly refused: ClaimedTextRefusal } {
  if (bytes.byteLength > maxBytes) {
    return { refused: 'too-large' };
  }
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
  if (utf16 !== null) {
    const text = fatal(utf16, bytes);
    return text === null || text.includes('\0') ? { refused: 'not-text' } : { text };
  }
  if (bytes.includes(0)) {
    return { refused: 'not-text' };
  }
  const text = fatal('utf-8', bytes);
  return text === null ? { refused: 'encoding' } : { text };
}
