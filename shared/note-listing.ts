/**
 * Which files of a vault its note listing holds, told from the path alone:
 * `.md` files, without those in a folder whose name starts with a dot (drafts,
 * tool folders) and without the vault's own machine folders, whose names start
 * with `_` at the root. The derived indexes read the listing; what a window
 * reads from an open tab in an index's place follows the same rule, so a file
 * is not treated differently because its tab has unsaved text.
 */
export function isListedNote(path: string): boolean {
  const segments = path.split('/');
  return path.toLowerCase().endsWith('.md') && !segments[0].startsWith('_') && !segments.some((segment) => segment.startsWith('.'));
}
