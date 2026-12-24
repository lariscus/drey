/**
 * Which attachments may go along when a tool moves a note (ADR-0059): the ones the call could have moved by itself,
 * without a question. The caller named only the note, and a link is all it takes to name any file of the vault; so
 * what is closed to the caller at either end, or would be asked, stays where it is and the note's link follows it.
 */
import type { TravelTest } from '../link-rewrite/rewriter';
import { deniedPath } from '../read-deny';
import type { ClosedToTools } from './closed';
import { ToolScope } from './scope';
import type { ToolVault, VaultCallOptions } from './types';
import { landingOf } from './write-place';

/** A key, a credential, a tool's folder. A picture or a PDF is only not read as text, so it may go along. */
const isSecret = (path: string): boolean => {
  const denied = deniedPath(path);
  return denied !== null && denied.reason !== 'binary';
};

export function travelTest(vault: ToolVault, options: VaultCallOptions, closed?: ClosedToTools): TravelTest {
  const caller = { ...options, ...options.attachments };
  // The deny list is judged here, without its binary files.
  const scope = new ToolScope(vault, { ...caller, denyList: false }, closed);
  const secret = async (path: string, vaultId: string): Promise<boolean> =>
    caller.denyList === true && (isSecret(path) || isSecret(await landingOf(vault, vaultId, path)));
  return async ({ from, to, fromVaultId, toVaultId }) => {
    const ends = [[from, fromVaultId], [to, toVaultId]] as const;
    if (ends.some(([path, vaultId]) => scope.isDenied(path, vaultId) || scope.isProtected(path, vaultId) || scope.isReadOnly(path))) {
      return false;
    }
    const refusal =
      (await scope.readRefusal(fromVaultId, from, false)) ??
      (await scope.writeRefusal(fromVaultId, from)) ??
      (await scope.writeRefusal(toVaultId, to));
    // A file whose landing cannot be told (a hard link) is asked, so it stays before its landing is judged.
    if (refusal !== null || (await scope.moveAsks(fromVaultId, from, to, toVaultId))) {
      return false;
    }
    return !(await secret(from, fromVaultId)) && !(await secret(to, toVaultId));
  };
}
