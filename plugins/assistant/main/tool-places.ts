/** Where a file of a tool entry (`tool-files.ts`) lies, by the rules of its call (`ToolScope.locate`). */
import { cleanPath } from '../../../shared/vault-tools';
import { attachmentPath, isAbsoluteNotePath } from '../../../shared/conversation';
import type { JudgedPlace, ReplayJudging, StoredAttachment } from './replay-access.js';
import type { ToolFile } from './tool-files.js';

type Vaults = NonNullable<ReplayJudging['vaults']>;

/**
 * The places to judge for one file: none for one that lies outside every vault, every vault for one a tool named that
 * knows none. `path: ''` without `of: 'folder'`: nobody can say where it lies.
 */
export function placesOf(file: ToolFile, attached: readonly StoredAttachment[], opts: ReplayJudging): readonly JudgedPlace[] {
  const { vaults = [], activeVaultId } = opts;
  const of = file.of === undefined ? {} : { of: file.of };
  if (file.daily === true) {
    const home = vaults.find(({ dailyDir }) => dailyDir !== undefined);
    return [home === undefined ? { path: '', vaultId: activeVaultId, ...of } : { path: home.dailyDir!, vaultId: home.id, ...of }];
  }
  if (file.template === true) {
    return [{ path: opts.templateAt?.(file.path) ?? '', vaultId: vaultNamed(file.vault, vaults) ?? activeVaultId, ...of }];
  }
  if (isAbsoluteNotePath(file.path)) {
    return onDisk(file.path, vaults).map((place) => ({ ...place, ...of }));
  }
  if (file.of === 'guess') {
    // What cannot be the path of a file was none.
    const path = attachmentPath(cleanPath(file.path));
    return path === null ? [] : (vaults.length === 0 ? [activeVaultId].filter((id) => id !== null) : vaults.map(({ id }) => id)).map((vaultId) => ({ path, vaultId, ...of }));
  }
  return [{ ...placeOf(file, attached, opts), ...of }];
}

/**
 * The vault the entry names or the path is labelled with, else the vault of the attachment of that path, else the one in
 * front.
 */
function placeOf(file: ToolFile, attached: readonly StoredAttachment[], { activeVaultId, vaults = [] }: ReplayJudging): JudgedPlace {
  const whole = cleanPath(file.path);
  const named = vaultNamed(file.vault, vaults);
  // A label may name a vault of another project, which is not among these; a single letter is a drive.
  const label = /^([^/:]{2,}):/.exec(whole)?.[1];
  const path = label === undefined ? whole : cleanPath(whole.slice(label.length + 1));
  return { path, vaultId: named ?? label ?? attached.find((one) => one.path === path)?.vaultId ?? activeVaultId };
}

/** The id of a vault an entry names by its id or its name (a repository's in any case); a name nobody has stays, and closes. */
function vaultNamed(named: string | undefined, vaults: Vaults): string | undefined {
  const same = (name: string | undefined): boolean => name?.toLowerCase() === named?.toLowerCase();
  return named === undefined ? undefined : (vaults.find(({ id, name }) => id === named || name === named) ?? vaults.find(({ name }) => same(name)))?.id ?? named;
}

/** Where a path of the disk lies in the vaults, whose folders may lie in each other. */
function onDisk(path: string, vaults: Vaults): readonly JudgedPlace[] {
  const slashes = (one: string): string => one.replace(/\\/g, '/').replace(/\/+$/, '');
  return vaults.flatMap(({ id, path: root }) =>
    root !== undefined && slashes(path).toLowerCase().startsWith(`${slashes(root).toLowerCase()}/`) ? [{ path: slashes(path).slice(slashes(root).length + 1), vaultId: id }] : [],
  );
}
