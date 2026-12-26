/**
 * Where a note of the owner's can be filed (`ctx.vault.filing`): the folders a call may write a new note into, and what
 * stands at a place. The same rules as `vault_write` (scope, the gate on the folder, the app's own folders, links), so
 * a folder offered here is one the write then takes. Nothing is written.
 */
import type { FilingFolder, FilingPlace, FilingState } from '../plugin-api/note-filing';
import type { VaultFileEntry } from '../plugin-api/vault-types';
import { cleanPath, type ToolScope } from './scope';
import type { ToolVault } from './types';

/** What no file of Windows can have in its name, a control character, and a part that ends in a dot or a space. */
// eslint-disable-next-line no-control-regex -- they are exactly what is looked for
const BAD_PART = /[<>:"|?*\u0000-\u001f]|[. ]$/;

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

async function mayFileAt(scope: ToolScope, vaultId: string, path: string): Promise<boolean> {
  return !scope.isProtected(path, vaultId) && !scope.isReadOnly(path) && (await scope.writeRefusal(vaultId, path)) === null;
}

/** The folders of every vault in scope a new note may be written into; a vault that cannot be listed has none. */
export async function filingFolders(vault: ToolVault, scope: ToolScope): Promise<FilingFolder[]> {
  const found: FilingFolder[] = [];
  for (const { id, name } of scope.inScope) {
    const tree = await vault.listFiles(id).catch(() => null);
    const folders = tree === null ? [] : ['', ...foldersOf(tree)];
    const open = await Promise.all(folders.map((folder) => mayFileAt(scope, id, probeIn(folder))));
    found.push(...folders.filter((_, at) => open[at] === true).map((path) => ({ vaultId: id, vault: name, path })));
  }
  return found;
}

/** What stands at a place. One that cannot be looked at counts as closed. */
export async function filingState(vault: ToolVault, scope: ToolScope, place: FilingPlace): Promise<FilingState> {
  const path = cleanPath(place.path);
  const parts = path.split('/');
  if (!/[^/]\.md$/i.test(path) || parts.some((part) => part === '' || BAD_PART.test(part))) {
    return 'invalid';
  }
  if (!scope.inScope.some((one) => one.id === place.vaultId) || !(await mayFileAt(scope, place.vaultId, path))) {
    return 'closed';
  }
  return vault.entryExists(path, place.vaultId).then(
    (exists) => (exists ? 'taken' : 'free'),
    () => 'closed' as const,
  );
}
