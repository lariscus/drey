/**
 * An append to a bare name (`overview.md`) that is not there at the top of the vault, while files of that name lie in
 * folders: the model means one of them, and a second file beside them helps nobody. It is refused with their paths.
 * Only files `vault_list` names to the same call count; of a closed one nothing is said, and the append runs as if it
 * were not there.
 */
import { filesLike, globToRegExp } from './list';
import type { ScopedVault, ToolScope } from './scope';
import { fail, type McpToolResult, type ToolVault } from './types';

/** Most files the refusal names. */
export const NAMESAKES_MAX = 10;

/** A name as the pattern that fits it and nothing else, in any folder, upper or lower case, also when its `.md` was left out. */
function patternOf(name: string): RegExp {
  const exact = globToRegExp(name.replace(/[*?]/g, '?')).source;
  return new RegExp(name.includes('.') ? exact : exact.replace(/\$$/, '(\\.md)?$'), 'i');
}

/** The refusal of an append to `path`, which is not there; null: there is no other file of that name to mean. */
export async function appendElsewhere(vault: ToolVault, scope: ToolScope, target: ScopedVault, path: string): Promise<McpToolResult | null> {
  if (path.includes('/')) {
    return null;
  }
  const found: { readonly vault: ScopedVault; readonly path: string }[] = [];
  for (const at of scope.inScope) {
    // A vault that cannot be listed names none.
    const files = await filesLike(vault, scope, at.id, patternOf(path)).catch(() => []);
    found.push(...files.map((file) => ({ vault: at, path: file })));
  }
  if (found.length === 0) {
    return null;
  }
  const named = found.slice(0, NAMESAKES_MAX);
  named.forEach((file) => scope.disclose(file.vault.id, file.path));
  const list = named.map((file) => scope.label(file.vault, file.path, scope.inScope.length > 1)).join(', ');
  const more = found.length > named.length ? ` (+${found.length - named.length} more)` : '';
  return fail(
    `Error: there is no file "${path}" at the top of ${target.name}, so nothing was written. Files of that name: ${list}${more}. Pass the full path of the one you mean; a new file at the top is made with mode "create".`,
  );
}
