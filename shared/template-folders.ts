/**
 * The folders whose notes are patterns to insert, not content: the literal
 * `templates/` and the configured templates and prompts folders. The derived
 * indexes leave them out, and so does whatever a window reads from an open
 * tab in an index's place.
 */
const ALWAYS_EXCLUDED_PREFIX = 'templates/';

/** The path prefixes to leave out; `dirs` are the configured folders, vault-relative. */
export function templateFolderPrefixes(dirs: string | readonly string[]): string[] {
  const configured = (typeof dirs === 'string' ? [dirs] : dirs)
    .map((dir) => (dir ?? '').trim().replace(/^\/+|\/+$/g, ''))
    .filter((dir) => dir !== '')
    .map((dir) => `${dir}/`);
  return Array.from(new Set([ALWAYS_EXCLUDED_PREFIX, ...configured]));
}

/** Whether a vault-relative path lies in one of these folders. */
export function inTemplateFolder(path: string, dirs: string | readonly string[]): boolean {
  return templateFolderPrefixes(dirs).some((prefix) => path.startsWith(prefix));
}
