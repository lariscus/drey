/** The files that act later instead of being read, for every rule that keeps a page from writing one. */
import { templateFolderPrefixes } from '../template-folders';
import { cleanPath } from './scope';
import type { ToolVault, VaultToolDeps } from './types';
import { landingOf } from './write-place';

/** The files that a program reads as orders wherever they lie. */
const ORDERS = new Set(['agents.md', 'claude.md', 'claude.local.md', 'skill.md']);

/** The folders of templates and prompts, as Settings name them. */
export function patternFolders({ getConfig }: Pick<VaultToolDeps, 'getConfig'>): readonly string[] {
  const { templates } = getConfig();
  return templates === undefined ? [] : [templates.dir, templates.promptsDir];
}

/** By name: in a hidden folder (`.drey`, `.claude`, `.git`), among the templates and prompts (`dirs`), or an instruction file of an agent. Compared as Windows does, without regard to case. */
function byName(path: string, dirs: readonly string[]): boolean {
  const at = path.toLowerCase();
  return at.split('/').some((part) => part.startsWith('.')) || ORDERS.has(at.slice(at.lastIndexOf('/') + 1)) || templateFolderPrefixes(dirs.map(cleanPath)).some((prefix) => at.startsWith(prefix.toLowerCase()));
}

/**
 * Whether a file at `path` acts later, by its name or by where a link leads. A page the model read could have written it,
 * and nobody reads it again before it acts. A landing nobody can tell, as of a hard link, counts as one.
 */
export async function actsLater(vault: ToolVault, vaultId: string, path: string, dirs: readonly string[]): Promise<boolean> {
  const landing = await landingOf(vault, vaultId, path).catch(() => null);
  return landing === null || byName(path, dirs) || byName(landing, dirs);
}
