/**
 * Where a note of the owner's can be filed (`ctx.vault.filing`): the folders a call may write a new note into, and what
 * stands at a place. The same rules as `vault_write` (scope, the gate on the folder, the app's own folders, links), so
 * a folder offered here is one the write then takes. Nothing is written.
 */
import type { FilingFolder, FilingPlace, FilingState } from '../plugin-api/note-filing';
import type { VaultFileEntry } from '../plugin-api/vault-types';
import { templateFolderPrefixes } from '../template-folders';
import { cleanPath, type ToolScope } from './scope';
import type { ToolVault, VaultToolDeps } from './types';
import { landingOf } from './write-place';

/** What no file of Windows can have in its name, a control character, and a part that ends in a dot or a space. */
// eslint-disable-next-line no-control-regex -- they are exactly what is looked for
const BAD_PART = /[<>:"|?*\u0000-\u001f]|[. ]$/;

/** The files that a program reads as orders wherever they lie. */
const ORDERS = new Set(['agents.md', 'claude.md', 'claude.local.md', 'skill.md']);

/**
 * Whether a file at `path` acts later instead of being read: in a hidden folder (`.drey`, `.claude`, `.git`), among the
 * templates and prompts (`dirs`, as Settings name them), or an instruction file of an agent. A page the model read could
 * have written it, and the card does not show the text. Compared as Windows does, without regard to case.
 */
function actsLater(path: string, dirs: readonly string[]): boolean {
  const at = path.toLowerCase();
  return at.split('/').some((part) => part.startsWith('.')) || ORDERS.has(at.slice(at.lastIndexOf('/') + 1)) || templateFolderPrefixes(dirs.map(cleanPath)).some((prefix) => at.startsWith(prefix.toLowerCase()));
}

/** What the rules for a place are read from. */
export interface FilingContext {
  readonly vault: ToolVault;
  readonly scope: ToolScope;
  /** The configured folders of templates and prompts. */
  readonly patterns: readonly string[];
}

/** Whether the note's open tab holds typing he has not saved: a text added there would be in the tab alone. */
export async function filingUnsaved(deps: Pick<VaultToolDeps, 'openDocs'>, place: FilingPlace): Promise<boolean> {
  const path = cleanPath(place.path).toLowerCase();
  if ((await deps.openDocs?.peek(place.vaultId, cleanPath(place.path)))?.dirty === true) {
    return true;
  }
  // The name he typed may differ from the tab's by case alone.
  return ((await deps.openDocs?.dirty()) ?? []).some((doc) => doc.vaultId === place.vaultId && cleanPath(doc.path).toLowerCase() === path);
}

/** Every folder of a tree but those no note belongs in: hidden ones and those git ignores with all they hold. */
function foldersOf(entries: readonly VaultFileEntry[]): string[] {
  return entries.flatMap((entry) => {
    if (entry.type !== 'directory' || entry.ignored === true || entry.unreadable === true || entry.name.startsWith('.')) {
      return [];
    }
    return [entry.relativePath.replace(/\\/g, '/'), ...foldersOf(entry.children ?? [])];
  });
}

/** A name in the folder, for the rules that judge a file. */
const probeIn = (folder: string): string => (folder === '' ? 'note.md' : `${folder}/note.md`);

async function mayFileAt({ vault, scope, patterns }: FilingContext, vaultId: string, path: string): Promise<boolean> {
  // Null: a hard link, whose other names cannot be told.
  const landing = await landingOf(vault, vaultId, path).catch(() => null);
  if (landing === null || actsLater(path, patterns) || actsLater(landing, patterns)) {
    return false;
  }
  return !scope.isProtected(path, vaultId) && !scope.isReadOnly(path) && (await scope.writeRefusal(vaultId, path)) === null;
}

/** The folders of every vault in scope a new note may be written into; a vault that cannot be listed has none. */
export async function filingFolders(ctx: FilingContext): Promise<FilingFolder[]> {
  const { vault, scope } = ctx;
  const found: FilingFolder[] = [];
  for (const { id, name } of scope.inScope) {
    const tree = await vault.listFiles(id).catch(() => null);
    const folders = tree === null ? [] : ['', ...foldersOf(tree)];
    const open = await Promise.all(folders.map((folder) => mayFileAt(ctx, id, probeIn(folder))));
    found.push(...folders.filter((_, at) => open[at] === true).map((path) => ({ vaultId: id, vault: name, path })));
  }
  return found;
}

/** What stands at a place. One that cannot be looked at counts as closed. */
export async function filingState(ctx: FilingContext, place: FilingPlace): Promise<FilingState> {
  const { vault, scope } = ctx;
  const path = cleanPath(place.path);
  const parts = path.split('/');
  if (!/[^/]\.md$/i.test(path) || parts.some((part) => part === '' || BAD_PART.test(part))) {
    return 'invalid';
  }
  if (!scope.inScope.some((one) => one.id === place.vaultId) || !(await mayFileAt(ctx, place.vaultId, path))) {
    return 'closed';
  }
  return vault.entryExists(path, place.vaultId).then(
    (exists) => (exists ? 'taken' : 'free'),
    () => 'closed' as const,
  );
}
