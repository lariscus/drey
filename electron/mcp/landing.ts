/**
 * D-274: whether a change a model asked for lands inside its vault, judged where the file system really puts it —
 * the shared walk (`shared/vault-tools/write-place.ts`) over `VaultManager.realPath`, plus an `lstat` so a link
 * whose target is gone is not taken for a free name. The tools' guard (`link-guarded-vault.ts`) and the plugin
 * context's `insideOnly` writes (`template_write`) ask here.
 */
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { hasOtherNames } from '../../packages/workspace/src/deny/linked-file';
import type { VaultStatus } from '../../shared/ipc-api';
import { cleanPath, isMissing, linkOutsideReason, nearestRealPlace, pathFormReason, placeUnknownReason } from '../../shared/vault-tools';

/** What the judgement reads of the vault registry. */
export interface LandingVault {
  listVaults(): VaultStatus[];
  /** Those of every project: a request may still work in one that was left (ADR-0149). */
  listAllVaults?(): VaultStatus[];
  getActiveVaultId(): string | null;
  realPath(relativePath: string, vaultId: string): Promise<string | null>;
}

const rootOf = (vault: Pick<LandingVault, 'listVaults' | 'listAllVaults'>, vaultId: string): string | undefined =>
  (vault.listAllVaults?.() ?? vault.listVaults()).find((entry) => entry.id === vaultId)?.path;

/**
 * Whether anything — a link that leads nowhere included — stands at `relativePath` of `vaultId`. Rejects when that
 * cannot be told (a vault it does not know, a path outside it, a folder the disk does not let it read): a place
 * nobody could look at is not a free one.
 */
export async function entryExistsIn(vault: LandingVault, relativePath: string, vaultId: string): Promise<boolean> {
  const root = rootOf(vault, vaultId);
  if (root === undefined) {
    throw new Error(`no vault "${vaultId}" is registered`);
  }
  const absolute = path.resolve(root, relativePath);
  if (!absolute.startsWith(path.resolve(root) + path.sep)) {
    throw new Error(`${relativePath} is not a place inside the vault`);
  }
  return fsp.lstat(absolute).then(
    () => true,
    (error: unknown) => {
      if (isMissing(error)) {
        return false;
      }
      throw error;
    },
  );
}

/**
 * Whether the file at `relativePath` of `vaultId` has a second name on disk (a hard link, D-337) — a `stat`, so a
 * symlink is judged by its target. False for a folder, a missing file and a path outside the vault.
 */
export async function linkedIn(vault: Pick<LandingVault, 'listVaults' | 'listAllVaults'>, relativePath: string, vaultId: string): Promise<boolean> {
  const root = rootOf(vault, vaultId);
  if (root === undefined) {
    return false;
  }
  const absolute = path.resolve(root, relativePath);
  if (!absolute.startsWith(path.resolve(root) + path.sep)) {
    return false;
  }
  return fsp.stat(absolute).then(hasOtherNames, () => false);
}

/** Why a change at `relativePath` would be refused for where it lands (no `Error:` prefix); null when it lands inside. */
export async function landingRefusal(vault: LandingVault, relativePath: string, vaultId?: string): Promise<string | null> {
  const id = vaultId ?? vault.getActiveVaultId();
  const rel = cleanPath(relativePath);
  if (id === null || rel === '') {
    return null; // no vault, or the vault root: `VaultManager` refuses or resolves it itself
  }
  const form = pathFormReason(rel);
  if (form !== null) {
    return form;
  }
  const place = await nearestRealPlace(rel, (at) => vault.realPath(at, id), { present: (at) => entryExistsIn(vault, at, id) });
  if (place.kind === 'outside') {
    return linkOutsideReason(rel);
  }
  return place.kind === 'failed' ? placeUnknownReason(rel) : null;
}

/** Rejects with {@link landingRefusal}'s reason when the change would not land inside the vault. */
export async function assertLandsInside(vault: LandingVault, relativePath: string, vaultId?: string): Promise<void> {
  const refused = await landingRefusal(vault, relativePath, vaultId);
  if (refused !== null) {
    throw new Error(refused);
  }
}

/** SDK 1.173 (D-274): a plugin's write or delete with `insideOnly` — rejected where it would land outside the vault. */
export async function guardInsideOnly(vault: LandingVault, relativePath: string, opts?: { readonly insideOnly?: boolean; readonly vaultId?: string }): Promise<void> {
  if (opts?.insideOnly === true) {
    await assertLandsInside(vault, relativePath, opts.vaultId);
  }
}
