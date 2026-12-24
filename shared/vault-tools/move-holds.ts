/**
 * What a folder holds that a tool must not take along when it moves the folder: something closed to the caller, a rule
 * this program cannot carry, the workspace file, one of the app's own files. The gate judges the folder's own name;
 * this looks below it. Links in notes closed to the caller are still rewritten: Drey does that itself, no word of the
 * note reaches the caller, and a link left behind would be broken for the owner.
 */
import { piaAccessOf, piaFolderRules } from '../../packages/workspace/src/pia-access';
import { WORKSPACE_FILE } from '../../packages/workspace/src/workspace';
import type { VaultFileEntry } from '../ipc-api';
import { decideAccess, fromPrivate, gateFolder, isClosed, type VaultAccess, type VaultRight } from './access';
import { accessRefusal, gatedPlace } from './access-refusals';
import type { ScopedVault, ToolScope } from './scope';
import type { ToolVault } from './types';
import { holdsWorkspaceFileRefusal } from './workspace-file';

export interface MoveHolds {
  /** Why the folder does not move; null when it may. */
  readonly refusal: string | null;
  /** The *Private* folders that go with it: the owner is asked, and the question names them. */
  readonly private: readonly string[];
}

const notAllOpen = (from: string): string => `Error: not everything in ${from} is open to you or can be read, so it is not moved. The user can move it in the Files panel.`;

const NOTHING: MoveHolds = { refusal: null, private: [] };

/** The entry at `path` in a listing, whatever its case. */
function entryAt(entries: readonly VaultFileEntry[], path: string): VaultFileEntry | undefined {
  for (const entry of entries) {
    const own = entry.relativePath.toLowerCase();
    if (own === path.toLowerCase()) {
      return entry;
    }
    if (path.toLowerCase().startsWith(`${own}/`)) {
      return entryAt(entry.children ?? [], path);
    }
  }
  return undefined;
}

const below = (entry: VaultFileEntry): VaultFileEntry[] => (entry.children ?? []).flatMap((child) => [child, ...below(child)]);

/** The folders of a right's rules that lie in `folder`. */
function ruledIn(right: VaultRight | undefined, folder: string): string[] {
  const under = `${folder}/`.toLowerCase();
  return right === undefined
    ? []
    : piaFolderRules(right.pia)
        .filter((rule) => rule.source.toLowerCase() === right.source.toLowerCase() && rule.folder.toLowerCase().startsWith(under))
        .map((rule) => rule.folder);
}

function privateIn(access: VaultAccess | undefined, vaultId: string, folder: string): string[] {
  const right = access?.privateRights?.[vaultId];
  if (right === undefined) {
    return [];
  }
  const inside = ruledIn(right, folder).filter((rule) => piaAccessOf(right.pia, right.source, rule) === 'local');
  // `any`: a file in the folder, so the folder itself may be the one that is named.
  return fromPrivate(access, vaultId, `${folder}/any`) ? [gateFolder({ vaults: { [vaultId]: right } }, vaultId, `${folder}/any`), ...inside] : inside;
}

export interface MoveHoldsCall {
  readonly vault: ToolVault;
  readonly scope: ToolScope;
}

/** What moving `from` would take along; nothing when it is a file. */
export async function moveHolds(call: MoveHoldsCall, vault: ScopedVault, from: string): Promise<MoveHolds> {
  const { access } = call.scope;
  const refused = (refusal: string): MoveHolds => ({ refusal, private: [] });
  const entry = entryAt(await call.vault.listFiles(vault.id), from);
  if (entry?.type === 'file') {
    return NOTHING;
  }
  const marked = access?.unmovable?.[vault.id]?.find((folder) => `${folder.toLowerCase()}/`.startsWith(`${from.toLowerCase()}/`));
  if (marked !== undefined) {
    return refused(`Error: ${gatedPlace(vault.name, marked)} is on one of the workspace's access lists, and only the user moves such a folder. Nothing was moved.`);
  }
  const closed = ruledIn(access?.vaults[vault.id], from).find((folder) => isClosed(decideAccess(access, vault.id, `${folder}/any`)));
  if (closed !== undefined) {
    const reason = accessRefusal(decideAccess(access, vault.id, `${closed}/any`) ?? 'none', gatedPlace(vault.name, closed)) ?? '';
    return refused(`${reason} ${from} holds it, so it is not moved.`);
  }
  const inside = entry === undefined ? [] : below(entry);
  // One answer for both, so it does not tell a closed file from a folder the disk refuses.
  const staysPut = (child: VaultFileEntry): boolean => child.unreadable === true || (child.type === 'file' && call.scope.staysPut(child.relativePath, vault.id));
  if (entry?.unreadable === true || inside.some(staysPut)) {
    return refused(notAllOpen(from));
  }
  const folders = [from, ...inside.filter((child) => child.type === 'directory').map((child) => child.relativePath)];
  const homes = await Promise.all(folders.map((folder) => call.vault.entryExists(`${folder}/${WORKSPACE_FILE}`, vault.id).catch(() => null)));
  if (homes.includes(null)) {
    return refused(notAllOpen(from));
  }
  if (homes.includes(true)) {
    return refused(holdsWorkspaceFileRefusal(from));
  }
  return { refusal: null, private: [...new Set(privateIn(access, vault.id, from))] };
}
