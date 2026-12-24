/**
 * A path in the form the deny patterns read (req-676, D-303): lower-cased segments, either separator, no
 * empty or `.` parts — and each segment as Windows opens it: an alternate data stream (`.env::$DATA`,
 * `notes.md:x`) names its file, and trailing dots and spaces fall away (`.env `, `id_rsa.`). `..` stays as it
 * is, so a caller that refuses traversal still sees it.
 */

/** One segment as the file system opens it on Windows: no `:stream` suffix, no trailing dots or spaces. */
export function windowsName(segment: string): string {
  if (segment === '..') {
    return segment;
  }
  const colon = segment.indexOf(':');
  return (colon < 0 ? segment : segment.slice(0, colon)).replace(/[. ]+$/, '');
}

/** The path's segments, lower-cased, each as {@link windowsName} reads it; empty and `.` parts left out. */
export function denySegments(path: string): string[] {
  return path
    .toLowerCase()
    .replace(/\\/g, '/')
    .split('/')
    .map(windowsName)
    .filter((part) => part !== '' && part !== '.');
}
