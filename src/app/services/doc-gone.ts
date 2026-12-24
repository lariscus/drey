import type { VaultService } from '../vault';
import type { OpenDoc } from './open-doc';

/**
 * Whether the failed read of a tab's file means that the file is gone. A round that names no file (`named` false) proves
 * nothing by itself: the file may be held by another program, or its drive be away. Outside the vaults nothing tells
 * whether the folder is there, so only a round that names the file counts.
 */
export async function isGone(
  doc: Pick<OpenDoc, 'external' | 'vaultId'>,
  error: unknown,
  { named, vault }: { readonly named: boolean; readonly vault: Pick<VaultService, 'isReachable'> },
): Promise<boolean> {
  if (doc.external === true) {
    return named;
  }
  return (named || /\bENOENT\b/.test(String(error))) && (await vault.isReachable(doc.vaultId));
}
