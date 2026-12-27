/** The zip of a plugin package: how large it may be, and which of its paths may be written. */

/** A plugin package is a convenience bundle, not a vendor image: bounded. */
export const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
export const MAX_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024;

/**
 * Names that Windows takes for something else: a stream of another file (`:`), the same file (a dot or a space at the
 * end), a device. No program that packs a plugin writes one.
 */
// eslint-disable-next-line no-control-regex
const OTHER_ON_WINDOWS = /[:\u0000-\u001f]|[. ]$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;

/**
 * Archive-entry classification, stricter than `isSafeEntryPath` (which
 * governs manifest *references*): separators may be `/` or `\` (the
 * PowerShell interop wart), but a path must be plain and relative — no
 * absolute/drive forms, no `..`, no malformed `//`/`.` segments. Hidden
 * files and Finder's `__MACOSX` tree are junk, not grounds to refuse — a
 * plugin package has no legitimate use for either. So are the Node
 * module-type markers older builds and tutorial revisions dropped next to
 * the code (`package.json` at the root, in `main/`): a surviving
 * `{"type":"module"}` at the root would make the CommonJS main/shared
 * output parse as ESM and the plugin fail to load. The package format has
 * no use for a `package.json` (the manifest is `plugin.json`) — deeper
 * ones (bundled third-party content) are left untouched. Together with
 * the `plugin.json`-at-root rule this keeps every write inside the plugin
 * folder.
 */
export function classifyArchivePath(name: string): 'ok' | 'junk' | 'unsafe' {
  if (name === '' || name.startsWith('/') || /^[a-zA-Z]:/.test(name)) {
    return 'unsafe';
  }
  const segments = name.split(/[\\/]/);
  if (segments.some((s) => s === '' || s === '.' || s === '..' || OTHER_ON_WINDOWS.test(s))) {
    return 'unsafe';
  }
  if (segments[0] === '__MACOSX' || segments.some((s) => s.startsWith('.'))) {
    return 'junk';
  }
  const last = segments[segments.length - 1]!;
  const typeMarker =
    (segments.length === 1 && last === 'package.json') ||
    (segments.length === 2 && segments[0] === 'main' && last === 'package.json');
  if (typeMarker) {
    return 'junk';
  }
  return 'ok';
}
